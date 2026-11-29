import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json } from "../lib/http";

type JobRow = {
  id: string;
  status: string;
  processed_pages: number;
  total_pages: number;
  error_message: string | null;
  file_name: string;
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
    SELECT j.id, j.status, j.processed_pages, j.total_pages, j.error_message, d.file_name
    FROM import_jobs j
    JOIN source_documents d ON d.id = j.source_document_id
    WHERE j.id = ${id}
  `;
  if (!row) return error("任务不存在", 404);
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
