import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json } from "../lib/http";

type DocumentRow = {
  id: string;
  directory_id: string;
  file_name: string;
  blob_prefix: string;
};
type KeyRow = { key: string };
type ProductKeyRow = { id: string; key: string };
type CountRow = { count: number };
type DirectoryRow = { logo_key: string | null };

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  if (request.method !== "DELETE") return error("Method not allowed", 405);

  const documentId = context.params.id;
  if (!documentId) return error("缺少 PDF id");

  const client = await db.pool.connect();
  let document: DocumentRow | null = null;
  let lookKeys: string[] = [];
  let productKeys: string[] = [];
  let swatchKeys: string[] = [];
  let logoKey: string | null = null;
  let remainingDocuments = 0;

  try {
    await client.query("BEGIN");
    const documentResult = await client.query<DocumentRow>(
      `SELECT id, directory_id, file_name, blob_prefix
       FROM source_documents
       WHERE id = $1
       FOR UPDATE`,
      [documentId],
    );
    document = documentResult.rows[0] ?? null;
    if (!document) {
      await client.query("ROLLBACK");
      return error("PDF 不存在", 404);
    }

    const activeJobs = await client.query<{ id: string }>(
      `SELECT id FROM import_jobs
       WHERE source_document_id = $1 AND status IN ('queued', 'processing')
       LIMIT 1`,
      [document.id],
    );
    if (activeJobs.rows.length > 0) {
      await client.query("ROLLBACK");
      return error("PDF 正在处理，请等待任务结束或先标记中断后再删除。", 409);
    }

    const documentCount = await client.query<CountRow>(
      `SELECT COUNT(*)::int AS count
       FROM source_documents
       WHERE directory_id = $1`,
      [document.directory_id],
    );
    const isLastDocument = Number(documentCount.rows[0]?.count ?? 0) <= 1;

    const lookAssets = await client.query<KeyRow>(
      `SELECT image_key AS key FROM looks WHERE source_document_id = $1`,
      [document.id],
    );
    lookKeys = lookAssets.rows.map((row: KeyRow) => row.key).filter(Boolean);

    const productAssets = await client.query<ProductKeyRow>(
      `SELECT product.id, product.image_key AS key
       FROM products AS product
       WHERE product.directory_id = $1
         AND (
           $2 = TRUE
           OR EXISTS (
             SELECT 1 FROM import_jobs AS job
             WHERE job.source_document_id = $3
               AND job.id::text = product.source_meta->>'importJobId'
           )
         )`,
      [document.directory_id, isLastDocument, document.id],
    );
    productKeys = productAssets.rows.map((row: ProductKeyRow) => row.key).filter(Boolean);
    const productIds = productAssets.rows.map((row: ProductKeyRow) => row.id);

    const swatches = await client.query<KeyRow>(
      `SELECT swatch_key AS key
       FROM product_colors
       WHERE product_id = ANY($1::uuid[])`,
      [productIds],
    );
    swatchKeys = swatches.rows.map((row: KeyRow) => row.key).filter(Boolean);

    const directoryResult = await client.query<DirectoryRow>(
      `SELECT logo_key FROM directories WHERE id = $1`,
      [document.directory_id],
    );
    logoKey = isLastDocument ? directoryResult.rows[0]?.logo_key ?? null : null;

    await client.query(
      `DELETE FROM review_issues
       WHERE job_id IN (
         SELECT id FROM import_jobs WHERE source_document_id = $1
       )`,
      [document.id],
    );
    await client.query(
      `DELETE FROM look_products
       WHERE look_id IN (SELECT id FROM looks WHERE source_document_id = $1)
          OR product_id = ANY($2::uuid[])`,
      [document.id, productIds],
    );
    if (productIds.length > 0) {
      await client.query(
        `DELETE FROM product_colors WHERE product_id = ANY($1::uuid[])`,
        [productIds],
      );
      await client.query(
        `DELETE FROM products WHERE id = ANY($1::uuid[])`,
        [productIds],
      );
    }
    await client.query(
      `DELETE FROM looks WHERE source_document_id = $1`,
      [document.id],
    );
    await client.query(
      `DELETE FROM import_checkpoints WHERE source_document_id = $1`,
      [document.id],
    );
    await client.query(
      `DELETE FROM import_jobs WHERE source_document_id = $1`,
      [document.id],
    );
    await client.query(
      `DELETE FROM upload_sessions
       WHERE id::text = split_part($1, '/', 2)`,
      [document.blob_prefix],
    );
    await client.query(
      `DELETE FROM source_documents WHERE id = $1`,
      [document.id],
    );

    if (isLastDocument) {
      await client.query(
        `UPDATE directories
         SET logo_key = NULL, status = 'draft', updated_at = NOW()
         WHERE id = $1`,
        [document.directory_id],
      );
      remainingDocuments = 0;
    } else {
      await client.query(
        `UPDATE directories SET status = 'review', updated_at = NOW()
         WHERE id = $1`,
        [document.directory_id],
      );
      const remaining = await client.query<CountRow>(
        `SELECT COUNT(*)::int AS count
         FROM source_documents
         WHERE directory_id = $1`,
        [document.directory_id],
      );
      remainingDocuments = Number(remaining.rows[0]?.count ?? 0);
    }

    await client.query(
      `INSERT INTO admin_audit_log (
         actor_id, action, target_type, target_id, changed_fields
       ) VALUES ($1, 'delete', 'source-document', $2, $3::jsonb)`,
      [
        admin.id,
        document.id,
        JSON.stringify(["file", "looks", "products", "issues", "checkpoint"]),
      ],
    );
    await client.query("COMMIT");
  } catch (cause) {
    await client.query("ROLLBACK").catch(() => undefined);
    return error(
      cause instanceof Error ? `删除 PDF 失败：${cause.message}` : "删除 PDF 失败",
      500,
    );
  } finally {
    client.release();
  }

  // 数据库事务完成后再清理 Blob；失败只会留下可再次清理的孤立文件。
  const cleanupWarnings: string[] = [];
  const uploadStore = getStore("pdf-uploads");
  try {
    const { blobs } = await uploadStore.list({ prefix: `${document.blob_prefix}/` });
    await Promise.all(blobs.map((entry) => uploadStore.delete(entry.key)));
    await getStore("pdf-originals").delete(`documents/${document.id}/original.pdf`);
    const mediaStore = getStore("site-media");
    await Promise.all(
      [...lookKeys, ...productKeys, ...swatchKeys, ...(logoKey ? [logoKey] : [])].map(
        (key) => mediaStore.delete(key),
      ),
    );
  } catch (cause) {
    cleanupWarnings.push(
      cause instanceof Error ? `数据库已清理，但部分文件未删除：${cause.message}` : "部分文件未删除",
    );
  }

  return json({
    deleted: true,
    documentId: document.id,
    fileName: document.file_name,
    remainingDocuments,
    cleanupWarnings,
  });
}

export const config: Config = {
  path: "/api/admin/documents/:id",
  method: "DELETE",
};
