import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json } from "../lib/http";

type JobRow = {
  id: string;
  directory_id: string;
  status: string;
  processed_pages: number;
  total_pages: number;
  error_message: string | null;
  file_name: string;
  stale_seconds: number;
  checkpoint_page: number | null;
  checkpoint_look_index: number | null;
  checkpoint_label: string | null;
};
type IssueRow = {
  id: string;
  page_number: number;
  product_code: string | null;
  field: string;
  severity: string;
  message: string;
  resolved: boolean;
};

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  if (request.method !== "GET") return error("Method not allowed", 405);
  const id = context.params.id;
  if (!id) return error("缺少任务 id");

  const [row] = await db.sql<JobRow>`
    SELECT
      j.id, j.directory_id, j.status, j.processed_pages, j.total_pages,
      j.error_message, d.file_name,
      EXTRACT(EPOCH FROM (NOW() - j.updated_at))::int AS stale_seconds,
      c.next_page_number AS checkpoint_page,
      c.next_look_index AS checkpoint_look_index,
      c.last_checkpoint_label AS checkpoint_label
    FROM import_jobs j
    JOIN source_documents d ON d.id = j.source_document_id
    LEFT JOIN import_checkpoints c ON c.source_document_id = j.source_document_id
    WHERE j.id = ${id}
  `;
  if (!row) return error("任务不存在", 404);
  const previousStatus = row.status;
  const staleLimitSeconds = previousStatus === "queued" ? 5 * 60 : 20 * 60;
  if (
    (previousStatus === "queued" || previousStatus === "processing") &&
    Number(row.stale_seconds) >= staleLimitSeconds
  ) {
    row.status = "failed";
    row.error_message =
      previousStatus === "queued"
        ? "后台任务未能启动，已标记中断，可从检查点继续。"
        : "后台处理超过 20 分钟没有进度，已标记中断，可从检查点继续。";
    await db.sql`
      UPDATE import_jobs
      SET status = 'failed', error_message = ${row.error_message}, updated_at = NOW()
      WHERE id = ${row.id}
    `;
    await db.sql`
      UPDATE directories SET status = 'failed', updated_at = NOW()
      WHERE id = ${row.directory_id}
    `;
  }
  const issues = await db.sql<IssueRow>`
    SELECT id, page_number, product_code, field, severity, message, resolved
    FROM review_issues WHERE job_id = ${id} AND resolved = false
    ORDER BY page_number, created_at
  `;
  return json({
    id: row.id,
    documentName: row.file_name,
    status: row.status,
    processedPages: row.processed_pages,
    totalPages: row.total_pages,
    message: row.error_message,
    resumePage: Number(row.checkpoint_page ?? 1),
    resumeLookIndex: Number(row.checkpoint_look_index ?? 0),
    checkpointLabel: row.checkpoint_label ?? "",
    issues: issues.map((issue) => ({
      id: issue.id,
      pageNumber: issue.page_number,
      productCode: issue.product_code,
      field: issue.field,
      severity: issue.severity,
      message: issue.message,
      resolved: issue.resolved,
    })),
  });
}

export const config: Config = {
  path: "/api/admin/imports/:id",
  method: "GET",
};
