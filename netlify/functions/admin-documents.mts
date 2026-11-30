import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json } from "../lib/http";

type DocumentRow = {
  id: string;
  directory_id: string;
  file_name: string;
  byte_size: number;
  page_count: number;
  created_at: string;
  latest_job_id: string | null;
  job_status: string | null;
  processed_pages: number | null;
  total_pages: number | null;
  error_message: string | null;
  checkpoint_page: number | null;
  checkpoint_look_index: number | null;
  checkpoint_label: string | null;
};

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  if (request.method !== "GET") return error("Method not allowed", 405);

  const directoryId = context.params.id;
  if (!directoryId) return error("缺少目录 id");

  const rows = await db.sql<DocumentRow>`
    SELECT
      d.id,
      d.directory_id,
      d.file_name,
      d.byte_size,
      d.page_count,
      d.created_at,
      j.id AS latest_job_id,
      j.status AS job_status,
      j.processed_pages,
      j.total_pages,
      j.error_message,
      c.next_page_number AS checkpoint_page,
      c.next_look_index AS checkpoint_look_index,
      c.last_checkpoint_label AS checkpoint_label
    FROM source_documents d
    LEFT JOIN LATERAL (
      SELECT id, status, processed_pages, total_pages, error_message, created_at
      FROM import_jobs
      WHERE source_document_id = d.id
      ORDER BY created_at DESC
      LIMIT 1
    ) j ON TRUE
    LEFT JOIN import_checkpoints c ON c.source_document_id = d.id
    WHERE d.directory_id = ${directoryId}
    ORDER BY d.created_at DESC
  `;

  return json(
    rows.map((row) => ({
      id: row.id,
      directoryId: row.directory_id,
      fileName: row.file_name,
      byteSize: Number(row.byte_size),
      pageCount: Number(row.page_count ?? 0),
      createdAt: row.created_at,
      latestJob: row.latest_job_id
        ? {
            id: row.latest_job_id,
            status: row.job_status,
            processedPages: Number(row.processed_pages ?? 0),
            totalPages: Number(row.total_pages ?? 0),
            message: row.error_message,
            resumePage: Number(row.checkpoint_page ?? 1),
            resumeLookIndex: Number(row.checkpoint_look_index ?? 0),
            checkpointLabel: row.checkpoint_label ?? "",
          }
        : null,
    })),
  );
}

export const config: Config = {
  path: "/api/admin/directories/:id/documents",
  method: "GET",
};
