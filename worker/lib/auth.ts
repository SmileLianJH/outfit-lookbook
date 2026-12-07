import type { Context } from "hono";
import { hashPassword, randomToken, sha256Hex } from "./security";
import type { AuthenticatedAdmin, WorkerEnv } from "./types";

export const SESSION_COOKIE_NAME = "lb_admin_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const RATE_LIMIT_MAX_ATTEMPTS = 10;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

type AdminUserRow = {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  role: string;
  disabled: number;
};

type SessionLookupRow = {
  session_id: string;
  expires_at: string;
  last_seen_at: string;
  user_id: string;
  email: string;
  display_name: string;
  role: string;
  disabled: number;
};

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    result[key] = decodeURIComponent(val);
  }
  return result;
}

export function buildSessionCookie(
  token: string,
  requestUrl: string,
  maxAgeSeconds = SESSION_TTL_SECONDS,
): string {
  const isHttps = new URL(requestUrl).protocol === "https:";
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(requestUrl: string): string {
  return buildSessionCookie("", requestUrl, 0);
}

export async function ensureBootstrapAdmin(env: WorkerEnv): Promise<void> {
  const email = env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.ADMIN_PASSWORD;
  if (!email || !password) return;

  const existingCount = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM admin_users",
  ).first<{ count: number }>();

  if ((existingCount?.count ?? 0) === 0) {
    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    await env.DB.prepare(
      `INSERT INTO admin_users (id, email, display_name, password_hash, role)
       VALUES (?, ?, ?, ?, 'admin')`,
    )
      .bind(id, email, email.split("@")[0] ?? "Admin", passwordHash)
      .run();
    return;
  }

  if (env.ADMIN_FORCE_RESET === "true") {
    const passwordHash = await hashPassword(password);
    await env.DB.prepare(
      `UPDATE admin_users SET password_hash = ?, disabled = 0, updated_at = datetime('now')
       WHERE lower(email) = ?`,
    )
      .bind(passwordHash, email)
      .run();
  }
}

export async function checkLoginRateLimit(
  db: D1Database,
  key: string,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const row = await db
    .prepare("SELECT attempts, reset_at FROM auth_rate_limits WHERE key = ?")
    .bind(key)
    .first<{ attempts: number; reset_at: string }>();
  if (!row) return { allowed: true, retryAfterSeconds: 0 };

  const resetMs = Date.parse(row.reset_at);
  if (Number.isNaN(resetMs) || resetMs <= Date.now()) {
    await db.prepare("DELETE FROM auth_rate_limits WHERE key = ?").bind(key).run();
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (row.attempts >= RATE_LIMIT_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((resetMs - Date.now()) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordFailedLogin(db: D1Database, key: string): Promise<void> {
  const nowIso = new Date().toISOString();
  const resetAt = new Date(Date.now() + RATE_LIMIT_WINDOW_MS).toISOString();
  await db
    .prepare(
      `INSERT INTO auth_rate_limits (key, attempts, reset_at)
       VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET
         attempts = CASE WHEN reset_at <= ? THEN 1 ELSE attempts + 1 END,
         reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END`,
    )
    .bind(key, resetAt, nowIso, nowIso)
    .run();
}

export async function clearLoginRateLimit(db: D1Database, key: string): Promise<void> {
  await db.prepare("DELETE FROM auth_rate_limits WHERE key = ?").bind(key).run();
}

export async function createSession(
  db: D1Database,
  userId: string,
  request: Request,
): Promise<{ sessionId: string; token: string; cookieHeader: string }> {
  const sessionId = crypto.randomUUID();
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  const userAgent = (request.headers.get("User-Agent") ?? "").slice(0, 240);
  const ipHint = (request.headers.get("CF-Connecting-IP") ?? "").slice(0, 64);

  await db
    .prepare(
      `INSERT INTO admin_sessions (id, user_id, token_hash, user_agent, ip_hint, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(sessionId, userId, tokenHash, userAgent, ipHint, expiresAt)
    .run();

  return {
    sessionId,
    token,
    cookieHeader: buildSessionCookie(token, request.url),
  };
}

export async function authenticateRequest(
  request: Request,
  env: WorkerEnv,
): Promise<AuthenticatedAdmin | null> {
  const cookies = parseCookies(request.headers.get("Cookie"));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT
       s.id AS session_id,
       s.expires_at,
       s.last_seen_at,
       u.id AS user_id,
       u.email,
       u.display_name,
       u.role,
       u.disabled
     FROM admin_sessions s
     JOIN admin_users u ON u.id = s.user_id
     WHERE s.token_hash = ?
     LIMIT 1`,
  )
    .bind(tokenHash)
    .first<SessionLookupRow>();

  if (!row || row.disabled !== 0) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    await env.DB.prepare("DELETE FROM admin_sessions WHERE id = ?")
      .bind(row.session_id)
      .run();
    return null;
  }

  // Sliding refresh if last_seen_at is older than 12 hours
  const lastSeenMs = Date.parse(row.last_seen_at);
  if (Number.isNaN(lastSeenMs) || Date.now() - lastSeenMs > 12 * 60 * 60 * 1000) {
    const nextExpiry = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
    await env.DB.prepare(
      "UPDATE admin_sessions SET last_seen_at = datetime('now'), expires_at = ? WHERE id = ?",
    )
      .bind(nextExpiry, row.session_id)
      .run();
  }

  return {
    id: row.user_id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    sessionId: row.session_id,
  };
}

export function verifyRequestOrigin(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const expectedOrigin = new URL(request.url).origin;
  const origin = request.headers.get("Origin");
  if (origin) return origin === expectedOrigin;
  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      return new URL(referer).origin === expectedOrigin;
    } catch {
      return false;
    }
  }
  return true;
}

export async function requireAdmin(
  c: Context<{ Bindings: WorkerEnv }>,
): Promise<AuthenticatedAdmin | Response> {
  if (!verifyRequestOrigin(c.req.raw)) {
    return c.json({ error: "来源校验失败" }, 403);
  }
  const admin = await authenticateRequest(c.req.raw, c.env);
  if (!admin) {
    return c.json({ error: "未登录或登录已失效" }, 401);
  }
  return admin;
}

export type { AdminUserRow };
