import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json, readJson } from "../lib/http";
import {
  decryptProviderKey,
  encryptProviderKey,
  providerView,
  type StoredProvider,
} from "../lib/provider";
import { assertSafeResolvedProviderUrl, maskSecret } from "../../src/server/security";
import { providerInputSchema } from "../../src/server/validation";

function endpoint(baseUrl: string, path: string) {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

async function testProvider(provider: StoredProvider) {
  const started = Date.now();
  const config = decryptProviderKey(provider);
  await assertSafeResolvedProviderUrl(config.base_url);
  const image =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const response = await fetch(endpoint(config.base_url, "chat/completions"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: '只返回 JSON：{"ok":true}' },
            { type: "image_url", image_url: { url: image, detail: "low" } },
          ],
        },
      ],
      max_tokens: 30,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(Math.min(config.timeout_seconds * 1000, 60_000)),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`模型返回 ${response.status}: ${detail}`);
  }
  return {
    ok: true,
    model: config.model,
    latencyMs: Date.now() - started,
    message: "连接成功，模型已响应图片输入",
  };
}

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  const id = context.params.id;
  const action = new URL(request.url).pathname.endsWith("/test") ? "test" : undefined;
  if (!id) return error("缺少配置 id");
  const [current] = await db.sql<StoredProvider>`SELECT * FROM ai_providers WHERE id = ${id}`;
  if (!current) return error("模型配置不存在", 404);

  if (request.method === "PUT" && !action) {
    const body = providerInputSchema.parse(await readJson(request));
    const encrypted = body.apiKey ? encryptProviderKey(body.apiKey) : current.encrypted_api_key;
    const hint = body.apiKey ? maskSecret(body.apiKey) : current.key_hint;
    const [row] = await db.sql<StoredProvider>`
      UPDATE ai_providers SET
        label = ${body.label}, kind = ${body.kind}, base_url = ${body.baseUrl},
        model = ${body.model}, fallback_model = ${body.fallbackModel || null},
        ocr_mode = ${body.ocrMode}, max_pages = ${body.maxPages},
        timeout_seconds = ${body.timeoutSeconds}, encrypted_api_key = ${encrypted},
        key_hint = ${hint}, updated_at = NOW()
      WHERE id = ${id} RETURNING *
    `;
    await db.sql`
      INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, changed_fields)
      VALUES (${admin.id}, 'update', 'ai-provider', ${id},
        ${JSON.stringify(
          ["label", "kind", "base_url", "model", "fallback_model", "ocr_mode"].concat(
            body.apiKey ? ["api_key"] : [],
          ),
        )})
    `;
    return json(providerView(row));
  }

  if (request.method === "POST" && action === "test") {
    try {
      const result = await testProvider(current);
      await db.sql`UPDATE ai_providers SET last_tested_at = NOW() WHERE id = ${id}`;
      return json(result);
    } catch (cause) {
      return error(cause instanceof Error ? cause.message : "连接测试失败", 502);
    }
  }

  return error("Method not allowed", 405);
}

export const config: Config = {
  path: ["/api/admin/ai/providers/:id", "/api/admin/ai/providers/:id/test"],
  method: ["PUT", "POST"],
};
