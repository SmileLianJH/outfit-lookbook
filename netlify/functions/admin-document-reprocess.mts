import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json } from "../lib/http";

type DocumentRow = {
  id: string;
  directory_id: string;
  blob_prefix: string;
};
type JobRow = { id: string; status: string };
type IdRow = { id: string };

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  if (request.method !== "POST") return error("Method not allowed", 405);

  const documentId = context.params.id;
  if (!documentId) return error("缺少 PDF id");
  const [document] = await db.sql<DocumentRow>`
    SELECT id, directory_id, blob_prefix
    FROM source_documents
    WHERE id = ${documentId}
  `;
  if (!document) return error("PDF 不存在", 404);

  const [activeJob] = await db.sql<JobRow>`
    SELECT id, status
    FROM import_jobs
    WHERE source_document_id = ${document.id}
      AND status IN ('queued', 'processing')
    ORDER BY created_at DESC
    LIMIT 1
  `;
  if (activeJob) return json({ jobId: activeJob.id, status: activeJob.status }, { status: 202 });

  const [provider] = await db.sql<Record<string, unknown>>`
    SELECT * FROM ai_providers WHERE enabled = true
    ORDER BY is_default DESC, created_at DESC LIMIT 1
  `;
  const [job] = await db.sql<IdRow>`
    INSERT INTO import_jobs (
      directory_id, source_document_id, status, model_config
    ) VALUES (
      ${document.directory_id}, ${document.id}, 'queued',
      ${JSON.stringify(provider ?? {})}::jsonb
    ) RETURNING id
  `;
  await db.sql`
    UPDATE directories SET status = 'processing', updated_at = NOW()
    WHERE id = ${document.directory_id}
  `;
  await db.sql`
    INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, changed_fields)
    VALUES (${admin.id}, 'reprocess', 'source-document', ${document.id}, '["import_job"]'::jsonb)
  `;

  const internalSecret = process.env.INTERNAL_JOB_SECRET;
  if (!internalSecret) {
    await db.sql`
      UPDATE import_jobs
      SET status = 'failed', error_message = '服务器尚未配置 INTERNAL_JOB_SECRET', updated_at = NOW()
      WHERE id = ${job.id}
    `;
    await db.sql`
      UPDATE directories SET status = 'failed', updated_at = NOW()
      WHERE id = ${document.directory_id}
    `;
    return error("服务器尚未配置 INTERNAL_JOB_SECRET", 500);
  }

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

  return json({ jobId: job.id, status: "queued" }, { status: 202 });
}

export const config: Config = {
  path: "/api/admin/documents/:id/reprocess",
  method: "POST",
};
