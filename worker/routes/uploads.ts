import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin } from "../lib/auth";
import type { WorkerEnv } from "../lib/types";

const initUploadSchema = z.object({
  directoryId: z.string().min(1),
  fileName: z.string().trim().min(1).max(200),
  size: z.number().int().positive(),
  type: z.string().default("application/pdf"),
  totalChunks: z.number().int().min(1).max(500),
});

export const uploadRoutes = new Hono<{ Bindings: WorkerEnv }>();

uploadRoutes.post("/uploads/init", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const parsed = initUploadSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "上传初始化参数无效" }, 400);

  const directory = await c.env.DB.prepare(
    "SELECT id FROM directories WHERE id = ? AND archived_at IS NULL",
  )
    .bind(parsed.data.directoryId)
    .first<{ id: string }>();
  if (!directory) return c.json({ error: "目标目录不存在" }, 404);

  const uploadId = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO upload_sessions (id, directory_id, file_name, byte_size, mime_type, total_chunks, received_chunks_json, status)
     VALUES (?, ?, ?, ?, ?, ?, '[]', 'uploading')`,
  )
    .bind(
      uploadId,
      parsed.data.directoryId,
      parsed.data.fileName,
      parsed.data.size,
      parsed.data.type,
      parsed.data.totalChunks,
    )
    .run();

  return c.json({ uploadId });
});

uploadRoutes.put("/uploads/:id/chunks/:index", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const uploadId = c.req.param("id");
  const index = Number(c.req.param("index"));
  if (!Number.isInteger(index) || index < 0) {
    return c.json({ error: "无效分片序号" }, 400);
  }

  const session = await c.env.DB.prepare(
    "SELECT id, total_chunks, received_chunks_json FROM upload_sessions WHERE id = ?",
  )
    .bind(uploadId)
    .first<{ id: string; total_chunks: number; received_chunks_json: string }>();
  if (!session) return c.json({ error: "上传会话不存在" }, 404);

  const bytes = await c.req.arrayBuffer();
  await c.env.MEDIA_BUCKET.put(`uploads/chunks/${uploadId}/${index}`, bytes, {
    httpMetadata: { contentType: "application/octet-stream" },
  });

  const received = new Set<number>(JSON.parse(session.received_chunks_json) as number[]);
  received.add(index);
  await c.env.DB.prepare(
    "UPDATE upload_sessions SET received_chunks_json = ? WHERE id = ?",
  )
    .bind(JSON.stringify([...received].sort((a, b) => a - b)), uploadId)
    .run();

  return c.json({ received: received.size });
});

uploadRoutes.post("/uploads/:id/complete", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const uploadId = c.req.param("id");

  const session = await c.env.DB.prepare(
    "SELECT * FROM upload_sessions WHERE id = ?",
  )
    .bind(uploadId)
    .first<{
      id: string;
      directory_id: string;
      file_name: string;
      byte_size: number;
      mime_type: string;
      total_chunks: number;
      received_chunks_json: string;
    }>();
  if (!session) return c.json({ error: "上传会话不存在" }, 404);

  const received = JSON.parse(session.received_chunks_json) as number[];
  if (received.length < session.total_chunks) {
    return c.json({ error: "PDF 分片尚未全部上传完成" }, 400);
  }

  const sourceDocumentId = crypto.randomUUID();
  const jobId = crypto.randomUUID();
  const r2Prefix = `uploads/chunks/${uploadId}`;

  await c.env.DB.prepare(
    `INSERT INTO source_documents (id, directory_id, file_name, byte_size, mime_type, r2_key)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      sourceDocumentId,
      session.directory_id,
      session.file_name,
      session.byte_size,
      session.mime_type,
      r2Prefix,
    )
    .run();

  await c.env.DB.prepare(
    `INSERT INTO import_jobs (id, directory_id, source_document_id, status, started_at)
     VALUES (?, ?, ?, 'queued', datetime('now'))`,
  )
    .bind(jobId, session.directory_id, sourceDocumentId)
    .run();

  await c.env.DB.prepare(
    `INSERT INTO import_checkpoints (source_document_id, last_job_id, next_page_number, next_look_index, last_checkpoint_label)
     VALUES (?, ?, 1, 0, 'PDF 已归档，等待解析')`,
  )
    .bind(sourceDocumentId, jobId)
    .run();

  await c.env.DB.prepare(
    "UPDATE upload_sessions SET status = 'completed', completed_at = datetime('now') WHERE id = ?",
  )
    .bind(uploadId)
    .run();

  return c.json({ sourceDocumentId, jobId });
});

uploadRoutes.put("/assets/*", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const rawKey = c.req.path.replace(/^\/api\/admin\/assets\//, "");
  const cleanKey = decodeURIComponent(rawKey).replace(/^\/+/, "");
  if (
    !cleanKey ||
    cleanKey.includes("..") ||
    !/^(looks|products|swatches|logos)\/[a-zA-Z0-9._\-\/]+$/.test(cleanKey)
  ) {
    return c.json({ error: "非法资产路径" }, 400);
  }

  const contentType = c.req.header("Content-Type") || "image/webp";
  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0 || body.byteLength > 10 * 1024 * 1024) {
    return c.json({ error: "资产文件大小超出限制" }, 400);
  }

  await c.env.MEDIA_BUCKET.put(`media/${cleanKey}`, body, {
    httpMetadata: { contentType },
  });

  return c.json({ key: cleanKey, url: `/media/${cleanKey}` });
});

uploadRoutes.get("/directories/:id/documents", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const directoryId = c.req.param("id");

  const { results } = await c.env.DB.prepare(
    `SELECT
       sd.id, sd.directory_id, sd.file_name, sd.byte_size, sd.page_count, sd.created_at,
       ij.id AS job_id, ij.status AS job_status, ij.processed_pages, ij.total_pages, ij.error_message,
       ic.next_page_number, ic.next_look_index, ic.last_checkpoint_label
     FROM source_documents sd
     LEFT JOIN import_jobs ij ON ij.id = (
       SELECT id FROM import_jobs WHERE source_document_id = sd.id ORDER BY created_at DESC LIMIT 1
     )
     LEFT JOIN import_checkpoints ic ON ic.source_document_id = sd.id
     WHERE sd.directory_id = ?
     ORDER BY sd.created_at DESC`,
  )
    .bind(directoryId)
    .all<{
      id: string;
      directory_id: string;
      file_name: string;
      byte_size: number;
      page_count: number;
      created_at: string;
      job_id: string | null;
      job_status: string | null;
      processed_pages: number | null;
      total_pages: number | null;
      error_message: string | null;
      next_page_number: number | null;
      next_look_index: number | null;
      last_checkpoint_label: string | null;
    }>();

  return c.json(
    results.map((row) => ({
      id: row.id,
      directoryId: row.directory_id,
      fileName: row.file_name,
      byteSize: row.byte_size,
      pageCount: row.page_count,
      createdAt: row.created_at,
      latestJob: row.job_id
        ? {
            id: row.job_id,
            status: row.job_status ?? "queued",
            processedPages: row.processed_pages ?? 0,
            totalPages: row.total_pages ?? 0,
            message: row.error_message,
            resumePage: row.next_page_number ?? 1,
            resumeLookIndex: row.next_look_index ?? 0,
            checkpointLabel: row.last_checkpoint_label ?? "",
          }
        : null,
    })),
  );
});

uploadRoutes.get("/documents/:id/file", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const documentId = c.req.param("id");

  const doc = await c.env.DB.prepare(
    "SELECT file_name, mime_type, r2_key FROM source_documents WHERE id = ?",
  )
    .bind(documentId)
    .first<{ file_name: string; mime_type: string; r2_key: string }>();
  if (!doc) return c.json({ error: "PDF 文档不存在" }, 404);

  const listed = await c.env.MEDIA_BUCKET.list({ prefix: `${doc.r2_key}/` });
  if (listed.objects.length === 0) {
    const single = await c.env.MEDIA_BUCKET.get(doc.r2_key);
    if (!single) return c.json({ error: "PDF 源文件在存储中不存在" }, 404);
    return new Response(single.body, {
      headers: {
        "Content-Type": doc.mime_type || "application/pdf",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(doc.file_name)}`,
      },
    });
  }

  const sortedKeys = listed.objects
    .map((obj) => obj.key)
    .sort((a, b) => Number(a.split("/").pop()) - Number(b.split("/").pop()));

  const bucket = c.env.MEDIA_BUCKET;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const key of sortedKeys) {
          const obj = await bucket.get(key);
          if (!obj) continue;
          controller.enqueue(new Uint8Array(await obj.arrayBuffer()));
        }
        controller.close();
      } catch (cause) {
        controller.error(cause);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": doc.mime_type || "application/pdf",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(doc.file_name)}`,
    },
  });
});

uploadRoutes.delete("/documents/:id", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const documentId = c.req.param("id");

  const doc = await c.env.DB.prepare(
    "SELECT id, directory_id, file_name, r2_key FROM source_documents WHERE id = ?",
  )
    .bind(documentId)
    .first<{ id: string; directory_id: string; file_name: string; r2_key: string }>();
  if (!doc) return c.json({ error: "PDF 文档不存在" }, 404);

  const { results: docLooks } = await c.env.DB.prepare(
    "SELECT image_key FROM looks WHERE source_document_id = ?",
  )
    .bind(documentId)
    .all<{ image_key: string }>();

  const cleanupWarnings: string[] = [];

  // Delete R2 chunks & look images
  try {
    const chunkList = await c.env.MEDIA_BUCKET.list({ prefix: `${doc.r2_key}/` });
    const keysToDelete = [
      ...chunkList.objects.map((o) => o.key),
      ...docLooks.map((l) => `media/${l.image_key}`),
    ];
    if (keysToDelete.length > 0) {
      await c.env.MEDIA_BUCKET.delete(keysToDelete);
    }
  } catch (cause) {
    cleanupWarnings.push(cause instanceof Error ? cause.message : "R2 清理部分失败");
  }

  await c.env.DB.prepare("DELETE FROM source_documents WHERE id = ?").bind(documentId).run();

  const remaining = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM source_documents WHERE directory_id = ?",
  )
    .bind(doc.directory_id)
    .first<{ count: number }>();
  const remainingDocuments = remaining?.count ?? 0;

  if (remainingDocuments === 0) {
    const { results: dirProducts } = await c.env.DB.prepare(
      "SELECT image_key FROM products WHERE directory_id = ?",
    )
      .bind(doc.directory_id)
      .all<{ image_key: string }>();
    const { results: dirSwatches } = await c.env.DB.prepare(
      `SELECT c.swatch_key
       FROM product_colors c
       JOIN products p ON p.id = c.product_id
       WHERE p.directory_id = ?`,
    )
      .bind(doc.directory_id)
      .all<{ swatch_key: string }>();

    const orphanMediaKeys = Array.from(
      new Set([
        ...dirProducts.map((p) => p.image_key).filter(Boolean).map((k) => `media/${k}`),
        ...dirSwatches.map((s) => s.swatch_key).filter(Boolean).map((k) => `media/${k}`),
      ]),
    );
    if (orphanMediaKeys.length > 0) {
      try {
        for (let i = 0; i < orphanMediaKeys.length; i += 500) {
          await c.env.MEDIA_BUCKET.delete(orphanMediaKeys.slice(i, i + 500));
        }
      } catch (cause) {
        cleanupWarnings.push(
          cause instanceof Error ? cause.message : "商品与色卡 R2 图片清理部分失败",
        );
      }
    }

    await c.env.DB.prepare("DELETE FROM products WHERE directory_id = ?")
      .bind(doc.directory_id)
      .run();
    await c.env.DB.prepare(
      "UPDATE directories SET status = 'draft', updated_at = datetime('now') WHERE id = ?",
    )
      .bind(doc.directory_id)
      .run();
  }

  return c.json({
    deleted: true,
    documentId: doc.id,
    fileName: doc.file_name,
    remainingDocuments,
    cleanupWarnings,
  });
});
