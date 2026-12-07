import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin } from "../lib/auth";
import {
  assertSafeProviderUrl,
  decryptSecret,
  encryptSecret,
  maskSecret,
} from "../lib/security";
import type { WorkerEnv } from "../lib/types";

const providerSchema = z.object({
  label: z.string().trim().min(1).max(80),
  kind: z.enum(["deepseek", "openai-compatible"]),
  baseUrl: z.string().url().max(300),
  model: z.string().trim().min(1).max(120),
  fallbackModel: z.string().trim().max(120).optional(),
  ocrMode: z.enum(["deepseek", "vision", "disabled"]).default("vision"),
  maxPages: z.number().int().min(1).max(500).default(160),
  timeoutSeconds: z.number().int().min(10).max(300).default(120),
  apiKey: z.string().min(8).max(400).optional(),
});

type ProviderRow = {
  id: string;
  label: string;
  kind: string;
  base_url: string;
  model: string;
  fallback_model: string | null;
  ocr_mode: string;
  max_pages: number;
  timeout_seconds: number;
  encrypted_api_key: string;
  key_hint: string;
  enabled: number;
  last_tested_at: string | null;
};

function mapProvider(row: ProviderRow) {
  return {
    id: row.id,
    label: row.label,
    kind: row.kind,
    baseUrl: row.base_url,
    model: row.model,
    fallbackModel: row.fallback_model ?? undefined,
    ocrMode: row.ocr_mode,
    maxPages: row.max_pages,
    timeoutSeconds: row.timeout_seconds,
    keyHint: row.key_hint,
    enabled: row.enabled !== 0,
    lastTestedAt: row.last_tested_at ?? undefined,
  };
}

export const aiProviderRoutes = new Hono<{ Bindings: WorkerEnv }>();

aiProviderRoutes.get("/", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM ai_providers ORDER BY is_default DESC, updated_at DESC",
  ).all<ProviderRow>();
  return c.json(results.map(mapProvider));
});

aiProviderRoutes.post("/", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const parsed = providerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || !parsed.data.apiKey) {
    return c.json({ error: "请填写完整的模型地址、名称与 API Key" }, 400);
  }
  if (!c.env.AI_SECRET_ENCRYPTION_KEY) {
    return c.json({ error: "服务端未配置 AI_SECRET_ENCRYPTION_KEY" }, 500);
  }

  try {
    assertSafeProviderUrl(parsed.data.baseUrl);
  } catch (cause) {
    return c.json({ error: cause instanceof Error ? cause.message : "地址不安全" }, 400);
  }

  const id = crypto.randomUUID();
  const encrypted = await encryptSecret(
    parsed.data.apiKey,
    c.env.AI_SECRET_ENCRYPTION_KEY,
  );
  const keyHint = maskSecret(parsed.data.apiKey);

  await c.env.DB.prepare(
    `INSERT INTO ai_providers (
       id, label, kind, base_url, model, fallback_model, ocr_mode,
       max_pages, timeout_seconds, encrypted_api_key, key_hint, enabled, is_default
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
  )
    .bind(
      id,
      parsed.data.label,
      parsed.data.kind,
      parsed.data.baseUrl,
      parsed.data.model,
      parsed.data.fallbackModel ?? null,
      parsed.data.ocrMode,
      parsed.data.maxPages,
      parsed.data.timeoutSeconds,
      encrypted,
      keyHint,
    )
    .run();

  const row = await c.env.DB.prepare("SELECT * FROM ai_providers WHERE id = ?")
    .bind(id)
    .first<ProviderRow>();
  return c.json(row ? mapProvider(row) : { id }, 201);
});

aiProviderRoutes.put("/:id", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");
  const parsed = providerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "模型参数无效" }, 400);

  const current = await c.env.DB.prepare("SELECT * FROM ai_providers WHERE id = ?")
    .bind(id)
    .first<ProviderRow>();
  if (!current) return c.json({ error: "模型配置不存在" }, 404);

  try {
    assertSafeProviderUrl(parsed.data.baseUrl);
  } catch (cause) {
    return c.json({ error: cause instanceof Error ? cause.message : "地址不安全" }, 400);
  }

  let encryptedKey = current.encrypted_api_key;
  let keyHint = current.key_hint;
  if (parsed.data.apiKey) {
    if (!c.env.AI_SECRET_ENCRYPTION_KEY) {
      return c.json({ error: "服务端未配置 AI_SECRET_ENCRYPTION_KEY" }, 500);
    }
    encryptedKey = await encryptSecret(
      parsed.data.apiKey,
      c.env.AI_SECRET_ENCRYPTION_KEY,
    );
    keyHint = maskSecret(parsed.data.apiKey);
  }

  await c.env.DB.prepare(
    `UPDATE ai_providers SET
       label = ?, kind = ?, base_url = ?, model = ?, fallback_model = ?, ocr_mode = ?,
       max_pages = ?, timeout_seconds = ?, encrypted_api_key = ?, key_hint = ?, updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(
      parsed.data.label,
      parsed.data.kind,
      parsed.data.baseUrl,
      parsed.data.model,
      parsed.data.fallbackModel ?? null,
      parsed.data.ocrMode,
      parsed.data.maxPages,
      parsed.data.timeoutSeconds,
      encryptedKey,
      keyHint,
      id,
    )
    .run();

  const updated = await c.env.DB.prepare("SELECT * FROM ai_providers WHERE id = ?")
    .bind(id)
    .first<ProviderRow>();
  return c.json(updated ? mapProvider(updated) : { id });
});

aiProviderRoutes.post("/:id/test", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT * FROM ai_providers WHERE id = ?")
    .bind(id)
    .first<ProviderRow>();
  if (!row) return c.json({ error: "模型配置不存在" }, 404);
  if (!c.env.AI_SECRET_ENCRYPTION_KEY) {
    return c.json({ error: "服务端未配置 AI_SECRET_ENCRYPTION_KEY" }, 500);
  }

  assertSafeProviderUrl(row.base_url);
  const apiKey = await decryptSecret(
    row.encrypted_api_key,
    c.env.AI_SECRET_ENCRYPTION_KEY,
  );
  const startedAt = Date.now();
  const endpointUrl = `${row.base_url.replace(/\/+$/, "")}/chat/completions`;
  const response = await fetch(endpointUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: row.model,
      max_tokens: 16,
      messages: [{ role: "user", content: "ping" }],
    }),
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  const latencyMs = Date.now() - startedAt;
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    return c.json({
      ok: false,
      model: row.model,
      latencyMs,
      message: detail.slice(0, 160) || `接口返回 ${response.status}`,
    });
  }

  await c.env.DB.prepare(
    "UPDATE ai_providers SET last_tested_at = datetime('now') WHERE id = ?",
  )
    .bind(id)
    .run();

  return c.json({
    ok: true,
    model: row.model,
    latencyMs,
    message: "模型连接测试通过",
  });
});
