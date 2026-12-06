import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { getImportCheckpoint } from "../lib/import-checkpoints.mts";
import { requireAdmin } from "../lib/auth";
import { error, json } from "../lib/http";
import { resolveReprocessStart } from "../../src/server/import-reprocess";

type DocumentRow = {
  id: string;
  directory_id: string;
  blob_prefix: string;
};
type JobRow = { id: string; status: string; stale_seconds: number };
type LatestJobRow = { status: string };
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
    SELECT
      id,
      status,
      EXTRACT(EPOCH FROM (NOW() - updated_at))::int AS stale_seconds
    FROM import_jobs
    WHERE source_document_id = ${document.id}
      AND status IN ('queued', 'processing')
    ORDER BY created_at DESC
    LIMIT 1
  `;
  if (activeJob) {
    const staleLimitSeconds = activeJob.status === "queued" ? 5 * 60 : 20 * 60;
    if (Number(activeJob.stale_seconds) < staleLimitSeconds) {
      return json({ jobId: activeJob.id, status: activeJob.status }, { status: 202 });
    }
    await db.sql`
      UPDATE import_jobs
      SET status = 'failed',
          error_message = '后台任务长时间没有进度，已标记中断，可从检查点继续。',
          updated_at = NOW()
      WHERE id = ${activeJob.id}
    `;
    await db.sql`
      UPDATE directories SET status = 'failed', updated_at = NOW()
      WHERE id = ${document.directory_id}
    `;
  }

  const checkpoint = await getImportCheckpoint(document.id);
  const [latestJob] = await db.sql<LatestJobRow>`
    SELECT status FROM import_jobs
    WHERE source_document_id = ${document.id}
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `;
  const resume = resolveReprocessStart(latestJob?.status ?? null, checkpoint);
  const [provider] = await db.sql<Record<string, unknown>>`
    SELECT * FROM ai_providers WHERE enabled = true
    ORDER BY is_default DESC, created_at DESC LIMIT 1
  `;
  const [job] = await db.sql<IdRow>`
    INSERT INTO import_jobs (
      directory_id, source_document_id, status, model_config
    )
    SELECT
      ${document.directory_id}, ${document.id}, 'queued',
      ${JSON.stringify(provider ?? {})}::jsonb
    WHERE NOT EXISTS (
      SELECT 1 FROM import_jobs
      WHERE source_document_id = ${document.id}
        AND status IN ('queued', 'processing')
    )
    ON CONFLICT DO NOTHING
    RETURNING id
  `;
  if (!job) {
    const [concurrentJob] = await db.sql<JobRow>`
      SELECT
        id,
        status,
        EXTRACT(EPOCH FROM (NOW() - updated_at))::int AS stale_seconds
      FROM import_jobs
      WHERE source_document_id = ${document.id}
        AND status IN ('queued', 'processing')
      ORDER BY created_at DESC
      LIMIT 1
    `;
    if (concurrentJob) {
      return json({ jobId: concurrentJob.id, status: concurrentJob.status }, { status: 202 });
    }
    return error("无法创建导入任务，请稍后重试", 409);
  }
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
      body: JSON.stringify({
        jobId: job.id,
        startPage: resume.startPage,
        startLookIndex: resume.startLookIndex,
        refreshAssetsOnly: resume.restartFromBeginning,
      }),
    }).then(() => undefined),
  );

  return json(
    {
      jobId: job.id,
      status: "queued",
      resumePage: resume.startPage,
      resumeLookIndex: resume.startLookIndex,
      checkpointLabel: resume.restartFromBeginning
        ? "从头重新生成内容与图片"
        : checkpoint.label,
    },
    { status: 202 },
  );
}

export const config: Config = {
  path: "/api/admin/documents/:id/reprocess",
  method: "POST",
};
