import { retryDb } from "./db";
import type { ImportCheckpoint } from "../../src/server/import-checkpoint";

type CheckpointRow = {
  next_page_number: number;
  next_look_index: number;
  last_checkpoint_label: string;
};

export async function getImportCheckpoint(documentId: string): Promise<ImportCheckpoint> {
  const [existing] = await retryDb.sql<CheckpointRow>`
    SELECT next_page_number, next_look_index, last_checkpoint_label
    FROM import_checkpoints
    WHERE source_document_id = ${documentId}
  `;
  if (existing) {
    return {
      nextPageNumber: Number(existing.next_page_number),
      nextLookIndex: Number(existing.next_look_index),
      label: existing.last_checkpoint_label,
    };
  }

  await retryDb.sql`
    INSERT INTO import_checkpoints (source_document_id)
    VALUES (${documentId})
    ON CONFLICT (source_document_id) DO NOTHING
  `;
  return { nextPageNumber: 1, nextLookIndex: 0, label: "从第 1 页开始" };
}

export async function saveImportCheckpoint(
  documentId: string,
  jobId: string,
  checkpoint: ImportCheckpoint,
) {
  await retryDb.sql`
    INSERT INTO import_checkpoints (
      source_document_id, last_job_id, next_page_number, next_look_index,
      last_checkpoint_label, updated_at
    ) VALUES (
      ${documentId}, ${jobId}, ${checkpoint.nextPageNumber},
      ${checkpoint.nextLookIndex}, ${checkpoint.label}, NOW()
    )
    ON CONFLICT (source_document_id) DO UPDATE SET
      last_job_id = EXCLUDED.last_job_id,
      next_page_number = EXCLUDED.next_page_number,
      next_look_index = EXCLUDED.next_look_index,
      last_checkpoint_label = EXCLUDED.last_checkpoint_label,
      updated_at = NOW()
  `;
  await retryDb.sql`
    UPDATE import_jobs SET updated_at = NOW() WHERE id = ${jobId}
  `;
}
