import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json, readJson } from "../lib/http";
import {
  encryptProviderKey,
  providerView,
  type StoredProvider,
} from "../lib/provider";
import { providerInputSchema } from "../../src/server/validation";
import { maskSecret } from "../../src/server/security";

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;

  if (request.method === "GET") {
    const rows = await db.sql<StoredProvider>`SELECT * FROM ai_providers ORDER BY created_at DESC`;
    return json(rows.map(providerView));
  }

  if (request.method === "POST") {
    const body = providerInputSchema.parse(await readJson(request));
    if (!body.apiKey || body.apiKey.length < 8) return error("请输入有效的 API Key");
    const encrypted = encryptProviderKey(body.apiKey);
    const [row] = await db.sql<StoredProvider>`
      INSERT INTO ai_providers (
        label, kind, base_url, model, fallback_model, ocr_mode, max_pages,
        timeout_seconds, encrypted_api_key, key_hint, enabled
      ) VALUES (
        ${body.label}, ${body.kind}, ${body.baseUrl}, ${body.model},
        ${body.fallbackModel || null}, ${body.ocrMode}, ${body.maxPages},
        ${body.timeoutSeconds}, ${encrypted}, ${maskSecret(body.apiKey)}, true
      ) RETURNING *
    `;
    await db.sql`
      INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, changed_fields)
      VALUES (${admin.id}, 'create', 'ai-provider', ${row.id},
        '["label","kind","base_url","model","fallback_model","ocr_mode","api_key"]'::jsonb)
    `;
    return json(providerView(row), { status: 201 });
  }

  return error("Method not allowed", 405);
}

export const config: Config = {
  path: "/api/admin/ai/providers",
  method: ["GET", "POST"],
};
