import { Hono } from "hono";
import { z } from "zod";
import {
  authenticateRequest,
  checkLoginRateLimit,
  clearLoginRateLimit,
  clearSessionCookie,
  createSession,
  ensureBootstrapAdmin,
  parseCookies,
  recordFailedLogin,
  requireAdmin,
  SESSION_COOKIE_NAME,
  verifyRequestOrigin,
} from "../lib/auth";
import { hashPassword, sha256Hex, verifyPassword } from "../lib/security";
import type { WorkerEnv } from "../lib/types";

const loginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(1).max(200),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
  revokeOtherSessions: z.boolean().optional(),
});

const createUserSchema = z.object({
  email: z.string().email().max(160),
  displayName: z.string().trim().max(80).optional(),
  password: z.string().min(8).max(200),
});

export const authRoutes = new Hono<{ Bindings: WorkerEnv }>();

authRoutes.post("/login", async (c) => {
  if (!verifyRequestOrigin(c.req.raw)) {
    return c.json({ error: "来源校验失败" }, 403);
  }
  await ensureBootstrapAdmin(c.env);

  const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "请输入有效的邮箱和密码" }, 400);
  }

  const email = parsed.data.email.trim().toLowerCase();
  const ip = c.req.header("CF-Connecting-IP") ?? "local";
  const rateKey = `${ip}:${email}`;
  const limit = await checkLoginRateLimit(c.env.DB, rateKey);
  if (!limit.allowed) {
    return c.json(
      { error: `登录尝试过多，请 ${limit.retryAfterSeconds} 秒后再试` },
      429,
    );
  }

  const user = await c.env.DB.prepare(
    `SELECT id, email, display_name, password_hash, role, disabled
     FROM admin_users WHERE lower(email) = ? LIMIT 1`,
  )
    .bind(email)
    .first<{
      id: string;
      email: string;
      display_name: string;
      password_hash: string;
      role: string;
      disabled: number;
    }>();

  if (!user || user.disabled !== 0) {
    await recordFailedLogin(c.env.DB, rateKey);
    return c.json({ error: "邮箱或密码不正确" }, 401);
  }

  const valid = await verifyPassword(parsed.data.password, user.password_hash);
  if (!valid) {
    await recordFailedLogin(c.env.DB, rateKey);
    return c.json({ error: "邮箱或密码不正确" }, 401);
  }

  await clearLoginRateLimit(c.env.DB, rateKey);
  const session = await createSession(c.env.DB, user.id, c.req.raw);

  return c.json(
    {
      authenticated: true,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        role: user.role,
        sessionId: session.sessionId,
      },
    },
    {
      status: 200,
      headers: {
        "Set-Cookie": session.cookieHeader,
        "Cache-Control": "no-store",
      },
    },
  );
});

authRoutes.post("/logout", async (c) => {
  if (!verifyRequestOrigin(c.req.raw)) {
    return c.json({ error: "来源校验失败" }, 403);
  }
  const cookies = parseCookies(c.req.header("Cookie") ?? null);
  const token = cookies[SESSION_COOKIE_NAME];
  if (token) {
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?")
      .bind(tokenHash)
      .run();
  }
  return c.json(
    { ok: true },
    {
      headers: {
        "Set-Cookie": clearSessionCookie(c.req.url),
        "Cache-Control": "no-store",
      },
    },
  );
});

authRoutes.get("/me", async (c) => {
  await ensureBootstrapAdmin(c.env);
  const admin = await authenticateRequest(c.req.raw, c.env);
  if (!admin) {
    return c.json({ authenticated: false }, 401);
  }
  return c.json(
    { authenticated: true, user: admin },
    { headers: { "Cache-Control": "no-store" } },
  );
});

authRoutes.post("/change-password", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;

  const parsed = changePasswordSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "新密码至少需要 8 个字符" }, 400);
  }

  const user = await c.env.DB.prepare(
    "SELECT password_hash FROM admin_users WHERE id = ? LIMIT 1",
  )
    .bind(admin.id)
    .first<{ password_hash: string }>();
  if (!user) return c.json({ error: "账号不存在" }, 404);

  const valid = await verifyPassword(parsed.data.currentPassword, user.password_hash);
  if (!valid) {
    return c.json({ error: "当前密码不正确" }, 400);
  }

  const nextHash = await hashPassword(parsed.data.newPassword);
  await c.env.DB.prepare(
    "UPDATE admin_users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?",
  )
    .bind(nextHash, admin.id)
    .run();

  if (parsed.data.revokeOtherSessions) {
    await c.env.DB.prepare(
      "DELETE FROM admin_sessions WHERE user_id = ? AND id != ?",
    )
      .bind(admin.id, admin.sessionId)
      .run();
  }

  return c.json({ ok: true });
});

authRoutes.get("/sessions", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;

  const { results } = await c.env.DB.prepare(
    `SELECT id, user_agent, ip_hint, expires_at, last_seen_at, created_at
     FROM admin_sessions
     WHERE user_id = ?
     ORDER BY last_seen_at DESC`,
  )
    .bind(admin.id)
    .all<{
      id: string;
      user_agent: string;
      ip_hint: string;
      expires_at: string;
      last_seen_at: string;
      created_at: string;
    }>();

  return c.json(
    results.map((row) => ({
      id: row.id,
      userAgent: row.user_agent,
      ipHint: row.ip_hint,
      expiresAt: row.expires_at,
      lastSeenAt: row.last_seen_at,
      createdAt: row.created_at,
      current: row.id === admin.sessionId,
    })),
  );
});

authRoutes.delete("/sessions/:id", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const sessionId = c.req.param("id");
  await c.env.DB.prepare(
    "DELETE FROM admin_sessions WHERE id = ? AND user_id = ?",
  )
    .bind(sessionId, admin.id)
    .run();
  return c.json({ ok: true });
});

authRoutes.get("/users", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const { results } = await c.env.DB.prepare(
    `SELECT id, email, display_name, role, disabled, created_at
     FROM admin_users ORDER BY created_at ASC`,
  ).all<{
    id: string;
    email: string;
    display_name: string;
    role: string;
    disabled: number;
    created_at: string;
  }>();
  return c.json(
    results.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.display_name,
      role: u.role,
      disabled: u.disabled !== 0,
      createdAt: u.created_at,
    })),
  );
});

authRoutes.post("/users", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const parsed = createUserSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "请填写有效邮箱和至少 8 位密码" }, 400);
  }
  const email = parsed.data.email.trim().toLowerCase();
  const existing = await c.env.DB.prepare(
    "SELECT id FROM admin_users WHERE lower(email) = ? LIMIT 1",
  )
    .bind(email)
    .first<{ id: string }>();
  if (existing) {
    return c.json({ error: "该邮箱已存在管理员账号" }, 409);
  }
  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(parsed.data.password);
  const displayName = parsed.data.displayName || email.split("@")[0] || "Admin";
  await c.env.DB.prepare(
    `INSERT INTO admin_users (id, email, display_name, password_hash, role)
     VALUES (?, ?, ?, ?, 'admin')`,
  )
    .bind(id, email, displayName, passwordHash)
    .run();
  return c.json({ id, email, displayName, role: "admin" }, 201);
});
