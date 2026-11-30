import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json } from "../lib/http";

type UploadRow = {
  id: string;
  directory_id: string;
  file_name: string;
  byte_size: number;
  mime_type: string;
  total_chunks: number;
  received_chunks: number[];
  status: string;
};

type IdRow = { id: string };

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  if (request.method !== "POST") return error("Method not allowed", 405);
  const uploadId = context.params.id;
  if (!uploadId) return error("缺少上传 id");

  const [session] = await db.sql<UploadRow>`
    SELECT * FROM upload_sessions WHERE id = ${uploadId}
  `;
  if (!session) return error("上传会话不存在", 404);
  if (session.status !== "uploading") return error("上传已完成", 409);
  if (session.received_chunks.length !== session.total_chunks) {
    return error(`还有 ${session.total_chunks - session.received_chunks.length} 个分片未上传`, 409);
  }

  const internalSecret = process.env.INTERNAL_JOB_SECRET;
  if (!internalSecret) return error("服务器尚未配置 INTERNAL_JOB_SECRET", 500);

  const [document] = await db.sql<IdRow>`
    INSERT INTO source_documents (
      directory_id, file_name, byte_size, mime_type, blob_prefix
    ) VALUES (
      ${session.directory_id}, ${session.file_name}, ${session.byte_size},
      ${session.mime_type}, ${`uploads/${session.id}`}
    ) RETURNING id
  `;

  const [provider] = await db.sql<Record<string, unknown>>`
    SELECT * FROM ai_providers WHERE enabled = true
    ORDER BY is_default DESC, created_at DESC LIMIT 1
  `;

  const [job] = await db.sql<IdRow>`
    INSERT INTO import_jobs (
      directory_id, source_document_id, status, model_config
    ) VALUES (
      ${session.directory_id}, ${document.id}, 'queued',
      ${JSON.stringify(provider ?? {})}::jsonb
    ) RETURNING id
  `;
  await db.sql`
    INSERT INTO import_checkpoints (
      source_document_id, last_job_id, next_page_number, next_look_index,
      last_checkpoint_label
    ) VALUES (
      ${document.id}, ${job.id}, 1, 0, '等待开始处理'
    )
    ON CONFLICT (source_document_id) DO UPDATE SET
      last_job_id = EXCLUDED.last_job_id,
      next_page_number = 1,
      next_look_index = 0,
      last_checkpoint_label = EXCLUDED.last_checkpoint_label,
      updated_at = NOW()
  `;

  await db.sql`
    UPDATE upload_sessions SET status = 'complete', completed_at = NOW()
    WHERE id = ${session.id}
  `;
  await db.sql`
    UPDATE directories SET status = 'processing', updated_at = NOW()
    WHERE id = ${session.directory_id}
  `;

  const processUrl = new URL("/api/internal/process-import", request.url);
  context.waitUntil(
    fetch(processUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Job-Secret": internalSecret,
      },
      body: JSON.stringify({ jobId: job.id }),
    }).then(() => undefined),
  );

  await db.sql`
    INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, changed_fields)
    VALUES (${admin.id}, 'upload', 'source-document', ${document.id}, '["file"]'::jsonb)
  `;
  return json({ jobId: job.id }, { status: 202 });
}

export const config: Config = {
  path: "/api/admin/uploads/:id/complete",
  method: "POST",
};
