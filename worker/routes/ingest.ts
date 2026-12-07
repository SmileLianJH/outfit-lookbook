import { Hono } from "hono";
import { z } from "zod";
import { linkLooksToProducts } from "../../src/domain/catalog";
import { requireAdmin } from "../lib/auth";
import type { WorkerEnv } from "../lib/types";
import { analyzePageWithVision } from "../lib/vision";

const startImportSchema = z.object({
  directoryId: z.string().min(1),
  sourceDocumentId: z.string().min(1),
  totalPages: z.number().int().min(1),
  brandProfile: z.record(z.string(), z.unknown()).optional(),
});

const ingestPageSchema = z.object({
  looks: z
    .array(
      z.object({
        collectionName: z.string().default(""),
        imageKey: z.string().min(1),
        productCodes: z.array(z.string()).default([]),
        matchSource: z.enum(["spatial", "code", "vision", "manual"]).default("code"),
        sortOrder: z.number().int().default(0),
      }),
    )
    .default([]),
  products: z
    .array(
      z.object({
        code: z.string().min(1),
        name: z.string().default("本季单品"),
        priceCents: z.number().int().min(0).default(0),
        fabric: z.string().default(""),
        description: z.string().default(""),
        imageKey: z.string().min(1),
        confidence: z.number().int().min(0).max(100).default(100),
        colors: z
          .array(
            z.object({
              name: z.string().min(1),
              swatchKey: z.string().min(1),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
  issues: z
    .array(
      z.object({
        productCode: z.string().nullable().optional(),
        field: z.string().default(""),
        severity: z.enum(["blocker", "warning", "info"]).default("warning"),
        message: z.string().min(1),
      }),
    )
    .default([]),
});

const visionAnalyzeSchema = z.object({
  imageBase64: z.string().min(10),
  mimeType: z.string().optional(),
  pageNumber: z.number().int().min(1),
  knownCodes: z.array(z.string()).optional(),
  pageHint: z.string().optional(),
});

export const ingestRoutes = new Hono<{ Bindings: WorkerEnv }>();

ingestRoutes.post("/imports/start", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const parsed = startImportSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "导入启动参数无效" }, 400);

  const { directoryId, sourceDocumentId, totalPages, brandProfile } = parsed.data;
  await c.env.DB.prepare(
    `UPDATE source_documents SET
       page_count = ?,
       brand_profile_json = COALESCE(?, brand_profile_json)
     WHERE id = ? AND directory_id = ?`,
  )
    .bind(
      totalPages,
      brandProfile ? JSON.stringify(brandProfile) : null,
      sourceDocumentId,
      directoryId,
    )
    .run();

  const existingJob = await c.env.DB.prepare(
    `SELECT id, status, processed_pages FROM import_jobs
     WHERE source_document_id = ? ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(sourceDocumentId)
    .first<{ id: string; status: string; processed_pages: number }>();

  const jobId = existingJob?.id ?? crypto.randomUUID();
  if (!existingJob) {
    await c.env.DB.prepare(
      `INSERT INTO import_jobs (id, directory_id, source_document_id, status, total_pages, started_at)
       VALUES (?, ?, ?, 'processing', ?, datetime('now'))`,
    )
      .bind(jobId, directoryId, sourceDocumentId, totalPages)
      .run();
  } else {
    await c.env.DB.prepare(
      `UPDATE import_jobs SET status = 'processing', total_pages = ?, error_message = NULL, updated_at = datetime('now')
       WHERE id = ?`,
    )
      .bind(totalPages, jobId)
      .run();
  }

  await c.env.DB.prepare(
    `INSERT INTO import_checkpoints (source_document_id, last_job_id, next_page_number, next_look_index, last_checkpoint_label)
     VALUES (?, ?, 1, 0, '开始逐页解析')
     ON CONFLICT(source_document_id) DO UPDATE SET
       last_job_id = excluded.last_job_id,
       updated_at = datetime('now')`,
  )
    .bind(sourceDocumentId, jobId)
    .run();

  const checkpoint = await c.env.DB.prepare(
    "SELECT next_page_number FROM import_checkpoints WHERE source_document_id = ?",
  )
    .bind(sourceDocumentId)
    .first<{ next_page_number: number }>();

  await c.env.DB.prepare(
    "UPDATE directories SET status = 'processing', updated_at = datetime('now') WHERE id = ? AND status = 'draft'",
  )
    .bind(directoryId)
    .run();

  return c.json({
    jobId,
    resumePage: checkpoint?.next_page_number ?? 1,
    totalPages,
  });
});

ingestRoutes.get("/imports/:id", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const jobId = c.req.param("id");

  const job = await c.env.DB.prepare(
    `SELECT ij.*, ic.next_page_number, ic.next_look_index, ic.last_checkpoint_label
     FROM import_jobs ij
     LEFT JOIN import_checkpoints ic ON ic.source_document_id = ij.source_document_id
     WHERE ij.id = ?`,
  )
    .bind(jobId)
    .first<{
      id: string;
      status: string;
      processed_pages: number;
      total_pages: number;
      error_message: string | null;
      next_page_number: number | null;
      next_look_index: number | null;
      last_checkpoint_label: string | null;
    }>();

  if (!job) return c.json({ error: "导入任务不存在" }, 404);

  return c.json({
    id: job.id,
    status: job.status,
    processedPages: job.processed_pages,
    totalPages: job.total_pages,
    message: job.error_message ?? job.last_checkpoint_label ?? undefined,
    resumePage: job.next_page_number ?? 1,
    resumeLookIndex: job.next_look_index ?? 0,
  });
});

ingestRoutes.post("/imports/:id/pages/:pageNumber", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const jobId = c.req.param("id");
  const pageNumber = Number(c.req.param("pageNumber"));
  if (!Number.isInteger(pageNumber) || pageNumber < 1) {
    return c.json({ error: "无效页码" }, 400);
  }

  const parsed = ingestPageSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "单页导入数据结构无效" }, 400);

  const job = await c.env.DB.prepare(
    "SELECT id, directory_id, source_document_id, total_pages FROM import_jobs WHERE id = ?",
  )
    .bind(jobId)
    .first<{
      id: string;
      directory_id: string;
      source_document_id: string;
      total_pages: number;
    }>();
  if (!job) return c.json({ error: "导入任务不存在" }, 404);

  // Idempotent replace for looks on this document + page
  await c.env.DB.prepare(
    "DELETE FROM looks WHERE source_document_id = ? AND page_number = ?",
  )
    .bind(job.source_document_id, pageNumber)
    .run();

  for (const look of parsed.data.looks) {
    const lookId = crypto.randomUUID();
    await c.env.DB.prepare(
      `INSERT INTO looks (id, directory_id, source_document_id, collection_name, image_key, page_number, product_codes_json, match_source, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        lookId,
        job.directory_id,
        job.source_document_id,
        look.collectionName,
        look.imageKey,
        pageNumber,
        JSON.stringify(look.productCodes),
        look.matchSource,
        look.sortOrder,
      )
      .run();
  }

  for (const product of parsed.data.products) {
    const code = product.code.trim().toUpperCase();
    const existing = await c.env.DB.prepare(
      "SELECT id FROM products WHERE directory_id = ? AND code = ? LIMIT 1",
    )
      .bind(job.directory_id, code)
      .first<{ id: string }>();

    let productId: string;
    if (existing) {
      productId = existing.id;
      await c.env.DB.prepare(
        `UPDATE products SET
           name = COALESCE(NULLIF(?, ''), name),
           price_cents = CASE WHEN ? > 0 THEN ? ELSE price_cents END,
           fabric = COALESCE(NULLIF(?, ''), fabric),
           description = COALESCE(NULLIF(?, ''), description),
           image_key = ?,
           confidence = ?,
           source_meta_json = ?,
           updated_at = datetime('now')
         WHERE id = ?`,
      )
        .bind(
          product.name,
          product.priceCents,
          product.priceCents,
          product.fabric,
          product.description,
          product.imageKey,
          product.confidence,
          JSON.stringify({ importJobId: job.id, pageNumber }),
          productId,
        )
        .run();
    } else {
      productId = crypto.randomUUID();
      await c.env.DB.prepare(
        `INSERT INTO products (id, directory_id, code, name, price_cents, fabric, description, image_key, confidence, source_meta_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          productId,
          job.directory_id,
          code,
          product.name,
          product.priceCents,
          product.fabric,
          product.description,
          product.imageKey,
          product.confidence,
          JSON.stringify({ importJobId: job.id, pageNumber }),
        )
        .run();
    }

    await c.env.DB.prepare("DELETE FROM product_colors WHERE product_id = ?")
      .bind(productId)
      .run();
    for (let index = 0; index < product.colors.length; index += 1) {
      const color = product.colors[index];
      await c.env.DB.prepare(
        `INSERT INTO product_colors (id, product_id, name, swatch_key, sort_order)
         VALUES (?, ?, ?, ?, ?)`,
      )
        .bind(crypto.randomUUID(), productId, color.name, color.swatchKey, index)
        .run();
    }
  }

  await c.env.DB.prepare(
    "DELETE FROM review_issues WHERE job_id = ? AND page_number = ?",
  )
    .bind(job.id, pageNumber)
    .run();

  for (const issue of parsed.data.issues) {
    await c.env.DB.prepare(
      `INSERT INTO review_issues (id, job_id, page_number, product_code, field, severity, message)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        job.id,
        pageNumber,
        issue.productCode ?? null,
        issue.field,
        issue.severity,
        issue.message,
      )
      .run();
  }

  const nextPage = pageNumber + 1;
  await c.env.DB.prepare(
    `UPDATE import_jobs SET
       processed_pages = MAX(processed_pages, ?),
       updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(pageNumber, job.id)
    .run();

  await c.env.DB.prepare(
    `UPDATE import_checkpoints SET
       next_page_number = ?,
       next_look_index = 0,
       last_checkpoint_label = ?,
       updated_at = datetime('now')
     WHERE source_document_id = ?`,
  )
    .bind(nextPage, `第 ${pageNumber} 页已完成`, job.source_document_id)
    .run();

  return c.json({ ok: true, pageNumber, nextPage });
});

ingestRoutes.post("/imports/:id/finalize", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const jobId = c.req.param("id");

  const job = await c.env.DB.prepare(
    "SELECT id, directory_id, source_document_id, total_pages FROM import_jobs WHERE id = ?",
  )
    .bind(jobId)
    .first<{
      id: string;
      directory_id: string;
      source_document_id: string;
      total_pages: number;
    }>();
  if (!job) return c.json({ error: "导入任务不存在" }, 404);

  const { results: lookRows } = await c.env.DB.prepare(
    "SELECT id, page_number, product_codes_json FROM looks WHERE directory_id = ?",
  )
    .bind(job.directory_id)
    .all<{ id: string; page_number: number; product_codes_json: string }>();

  const { results: productRows } = await c.env.DB.prepare(
    "SELECT id, code, price_cents, image_key FROM products WHERE directory_id = ?",
  )
    .bind(job.directory_id)
    .all<{ id: string; code: string; price_cents: number; image_key: string }>();

  const productByCode = new Map(productRows.map((p) => [p.code.toUpperCase(), p]));
  const linked = linkLooksToProducts(
    lookRows.map((row) => ({
      id: row.id,
      productCodes: (JSON.parse(row.product_codes_json) as string[]).map((code) =>
        code.toUpperCase(),
      ),
    })),
    productRows.map((p) => ({ code: p.code.toUpperCase() })),
  );

  for (const look of linked.looks) {
    await c.env.DB.prepare("DELETE FROM look_products WHERE look_id = ?")
      .bind(look.id)
      .run();
    for (let index = 0; index < look.productCodes.length; index += 1) {
      const product = productByCode.get(look.productCodes[index]);
      if (!product) continue;
      await c.env.DB.prepare(
        `INSERT OR IGNORE INTO look_products (look_id, product_id, sort_order)
         VALUES (?, ?, ?)`,
      )
        .bind(look.id, product.id, index)
        .run();
    }
  }

  for (const missingCode of linked.missingCodes) {
    const lookRef = lookRows.find((l) =>
      (JSON.parse(l.product_codes_json) as string[]).some(
        (c) => c.toUpperCase() === missingCode,
      ),
    );
    await c.env.DB.prepare(
      `INSERT INTO review_issues (id, job_id, page_number, product_code, field, severity, message)
       VALUES (?, ?, ?, ?, 'link', 'warning', ?)`,
    )
      .bind(
        crypto.randomUUID(),
        job.id,
        lookRef?.page_number ?? 1,
        missingCode,
        `穿搭引用了货号 ${missingCode}，但商品目录中未找到对应单品`,
      )
      .run();
  }

  for (const product of productRows) {
    if (product.price_cents <= 0) {
      await c.env.DB.prepare(
        `INSERT INTO review_issues (id, job_id, page_number, product_code, field, severity, message)
         VALUES (?, ?, 1, ?, 'price', 'blocker', ?)`,
      )
        .bind(
          crypto.randomUUID(),
          job.id,
          product.code,
          `单品 ${product.code} 价格为 0，发布前请补充吊牌价`,
        )
        .run();
    }
  }

  await c.env.DB.prepare(
    `UPDATE import_jobs SET
       status = 'review',
       processed_pages = total_pages,
       completed_at = datetime('now'),
       updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(job.id)
    .run();

  await c.env.DB.prepare(
    `UPDATE directories SET
       status = CASE WHEN status = 'published' THEN 'published' ELSE 'review' END,
       updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(job.directory_id)
    .run();

  return c.json({
    ok: true,
    status: "review",
    looksCount: lookRows.length,
    productsCount: productRows.length,
    missingCodes: linked.missingCodes,
  });
});

ingestRoutes.post("/documents/:id/reprocess", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const documentId = c.req.param("id");

  const doc = await c.env.DB.prepare(
    "SELECT id, directory_id, page_count FROM source_documents WHERE id = ?",
  )
    .bind(documentId)
    .first<{ id: string; directory_id: string; page_count: number }>();
  if (!doc) return c.json({ error: "PDF 文档不存在" }, 404);

  const latestJob = await c.env.DB.prepare(
    "SELECT id, status FROM import_jobs WHERE source_document_id = ? ORDER BY created_at DESC LIMIT 1",
  )
    .bind(documentId)
    .first<{ id: string; status: string }>();

  const jobId = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO import_jobs (id, directory_id, source_document_id, status, total_pages, started_at)
     VALUES (?, ?, ?, 'queued', ?, datetime('now'))`,
  )
    .bind(jobId, doc.directory_id, documentId, doc.page_count)
    .run();

  const restart = latestJob?.status === "review";
  if (restart) {
    await c.env.DB.prepare(
      `INSERT INTO import_checkpoints (source_document_id, last_job_id, next_page_number, next_look_index, last_checkpoint_label)
       VALUES (?, ?, 1, 0, '准备从第 1 页重新处理')
       ON CONFLICT(source_document_id) DO UPDATE SET
         last_job_id = excluded.last_job_id,
         next_page_number = 1,
         next_look_index = 0,
         last_checkpoint_label = excluded.last_checkpoint_label,
         updated_at = datetime('now')`,
    )
      .bind(documentId, jobId)
      .run();
  }

  const cp = await c.env.DB.prepare(
    "SELECT next_page_number, next_look_index, last_checkpoint_label FROM import_checkpoints WHERE source_document_id = ?",
  )
    .bind(documentId)
    .first<{ next_page_number: number; next_look_index: number; last_checkpoint_label: string }>();

  return c.json({
    jobId,
    status: "queued",
    resumePage: cp?.next_page_number ?? 1,
    resumeLookIndex: cp?.next_look_index ?? 0,
    checkpointLabel: cp?.last_checkpoint_label ?? "",
  });
});

ingestRoutes.post("/ai/analyze-page", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const parsed = visionAnalyzeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "识图请求参数无效" }, 400);

  const result = await analyzePageWithVision(c.env, parsed.data);
  return c.json(result);
});
