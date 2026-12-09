import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin } from "../lib/auth";
import type { WorkerEnv } from "../lib/types";

const productColorPatchSchema = z.object({
  id: z.string().max(120).optional(),
  name: z.string().trim().min(1).max(60),
  swatchKey: z.string().max(300).optional(),
  swatchUrl: z.string().max(400).optional(),
});

const productPatchSchema = z.object({
  name: z.string().max(160).optional(),
  priceCents: z.number().int().min(0).optional(),
  fabric: z.string().max(1000).optional(),
  description: z.string().max(4000).optional(),
  colors: z.array(productColorPatchSchema).max(20).optional(),
});

const lookPatchSchema = z.object({
  collectionName: z.string().max(160).optional(),
  productCodes: z.array(z.string()).max(100).optional(),
  excluded: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export const reviewRoutes = new Hono<{ Bindings: WorkerEnv }>();

reviewRoutes.get("/directories/:id/review", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const directoryId = c.req.param("id");

  const directory = await c.env.DB.prepare(
    `SELECT id, name, brand, season, description, status
     FROM directories WHERE id = ? AND archived_at IS NULL`,
  )
    .bind(directoryId)
    .first<{
      id: string;
      name: string;
      brand: string;
      season: string;
      description: string;
      status: string;
    }>();
  if (!directory) return c.json({ error: "目录不存在" }, 404);

  const { results: lookRows } = await c.env.DB.prepare(
    `SELECT id, source_document_id, collection_name, image_key, page_number, product_codes_json, match_source, sort_order, excluded
     FROM looks WHERE directory_id = ?
     ORDER BY sort_order ASC, page_number ASC`,
  )
    .bind(directoryId)
    .all<{
      id: string;
      source_document_id: string;
      collection_name: string;
      image_key: string;
      page_number: number;
      product_codes_json: string;
      match_source: string;
      sort_order: number;
      excluded: number;
    }>();

  const { results: productRows } = await c.env.DB.prepare(
    `SELECT id, code, name, price_cents, fabric, description, image_key
     FROM products WHERE directory_id = ? ORDER BY code ASC`,
  )
    .bind(directoryId)
    .all<{
      id: string;
      code: string;
      name: string;
      price_cents: number;
      fabric: string;
      description: string;
      image_key: string;
    }>();

  const { results: colorRows } = await c.env.DB.prepare(
    `SELECT c.id, c.product_id, c.name, c.swatch_key
     FROM product_colors c
     JOIN products p ON p.id = c.product_id
     WHERE p.directory_id = ?
     ORDER BY c.sort_order ASC`,
  )
    .bind(directoryId)
    .all<{
      id: string;
      product_id: string;
      name: string;
      swatch_key: string;
    }>();

  const { results: linkRows } = await c.env.DB.prepare(
    `SELECT lp.look_id, p.code
     FROM look_products lp
     JOIN looks l ON l.id = lp.look_id
     JOIN products p ON p.id = lp.product_id
     WHERE l.directory_id = ?
     ORDER BY lp.sort_order ASC`,
  )
    .bind(directoryId)
    .all<{ look_id: string; code: string }>();

  const { results: issueRows } = await c.env.DB.prepare(
    `SELECT ri.id, ri.page_number, ri.product_code, ri.field, ri.severity, ri.message, ri.resolved
     FROM review_issues ri
     JOIN import_jobs ij ON ij.id = ri.job_id
     WHERE ij.directory_id = ?
     ORDER BY ri.resolved ASC, ri.page_number ASC`,
  )
    .bind(directoryId)
    .all<{
      id: string;
      page_number: number;
      product_code: string | null;
      field: string;
      severity: string;
      message: string;
      resolved: number;
    }>();

  const colorsByProduct = new Map<string, typeof colorRows>();
  for (const color of colorRows) {
    const list = colorsByProduct.get(color.product_id) ?? [];
    list.push(color);
    colorsByProduct.set(color.product_id, list);
  }

  const linkedCodesByLook = new Map<string, string[]>();
  for (const link of linkRows) {
    const list = linkedCodesByLook.get(link.look_id) ?? [];
    list.push(link.code);
    linkedCodesByLook.set(link.look_id, list);
  }

  return c.json({
    directory,
    looks: lookRows.map((look) => ({
      id: look.id,
      sourceDocumentId: look.source_document_id,
      collectionName: look.collection_name,
      imageUrl: `/media/${look.image_key}`,
      pageNumber: look.page_number,
      productCodes:
        linkedCodesByLook.get(look.id) ??
        (JSON.parse(look.product_codes_json) as string[]),
      matchSource: look.match_source,
      excluded: look.excluded !== 0,
    })),
    products: productRows.map((product) => ({
      id: product.id,
      code: product.code,
      name: product.name,
      priceCents: product.price_cents,
      fabric: product.fabric,
      description: product.description,
      imageUrl: `/media/${product.image_key}`,
      colors: (colorsByProduct.get(product.id) ?? []).map((color) => ({
        id: color.id,
        name: color.name,
        swatchUrl: `/media/${color.swatch_key}`,
      })),
    })),
    issues: issueRows.map((issue) => ({
      id: issue.id,
      pageNumber: issue.page_number,
      productCode: issue.product_code,
      field: issue.field,
      severity: issue.severity,
      message: issue.message,
      resolved: issue.resolved !== 0,
    })),
  });
});

reviewRoutes.patch("/products/:id", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");
  const parsed = productPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "商品更新参数无效" }, 400);

  const current = await c.env.DB.prepare("SELECT * FROM products WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
  if (!current) return c.json({ error: "商品不存在" }, 404);

  await c.env.DB.prepare(
    `UPDATE products SET
       name = ?, price_cents = ?, fabric = ?, description = ?, confidence = 100, updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(
      parsed.data.name ?? String(current.name ?? ""),
      parsed.data.priceCents ?? Number(current.price_cents ?? 0),
      parsed.data.fabric ?? String(current.fabric ?? ""),
      parsed.data.description ?? String(current.description ?? ""),
      id,
    )
    .run();

  if (parsed.data.colors !== undefined) {
    const { results: existingColors } = await c.env.DB.prepare(
      "SELECT id, swatch_key FROM product_colors WHERE product_id = ?",
    )
      .bind(id)
      .all<{ id: string; swatch_key: string }>();
    const existingSwatchById = new Map(
      existingColors.map((row) => [row.id, row.swatch_key]),
    );

    const normalizeSwatchKey = (raw?: string) => {
      if (!raw) return undefined;
      const trimmed = raw.trim().replace(/^\/media\//, "");
      if (!trimmed || trimmed.includes("..") || trimmed.startsWith("/") || trimmed.startsWith("data:")) {
        return undefined;
      }
      return trimmed;
    };

    await c.env.DB.prepare("DELETE FROM product_colors WHERE product_id = ?")
      .bind(id)
      .run();

    for (let index = 0; index < parsed.data.colors.length; index += 1) {
      const item = parsed.data.colors[index];
      const swatchKey =
        normalizeSwatchKey(item.swatchKey) ??
        normalizeSwatchKey(item.swatchUrl) ??
        (item.id ? existingSwatchById.get(item.id) : undefined) ??
        String(current.image_key ?? "");
      const colorId =
        item.id && existingSwatchById.has(item.id) ? item.id : crypto.randomUUID();
      await c.env.DB.prepare(
        `INSERT INTO product_colors (id, product_id, name, swatch_key, sort_order)
         VALUES (?, ?, ?, ?, ?)`,
      )
        .bind(colorId, id, item.name.trim(), swatchKey, index)
        .run();
    }
  }

  await c.env.DB.prepare(
    `INSERT INTO admin_audit_log (id, actor_id, action, target_type, target_id, changed_fields_json)
     VALUES (?, ?, 'update', 'product', ?, ?)`,
  )
    .bind(crypto.randomUUID(), admin.id, id, JSON.stringify(Object.keys(parsed.data)))
    .run();

  const updated = await c.env.DB.prepare("SELECT * FROM products WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
  const { results: updatedColors } = await c.env.DB.prepare(
    `SELECT id, name, swatch_key FROM product_colors WHERE product_id = ? ORDER BY sort_order ASC`,
  )
    .bind(id)
    .all<{ id: string; name: string; swatch_key: string }>();

  return c.json({
    ...updated,
    colors: updatedColors.map((color) => ({
      id: color.id,
      name: color.name,
      swatchUrl: `/media/${color.swatch_key}`,
    })),
  });
});

reviewRoutes.post("/products/:id/swatch", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");

  const current = await c.env.DB.prepare(
    "SELECT id, code FROM products WHERE id = ?",
  )
    .bind(id)
    .first<{ id: string; code: string }>();
  if (!current) return c.json({ error: "商品不存在" }, 404);

  const contentType = c.req.header("Content-Type") || "image/webp";
  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0 || body.byteLength > 2 * 1024 * 1024) {
    return c.json({ error: "色卡图片文件大小无效" }, 400);
  }

  const ext = contentType.includes("png")
    ? "png"
    : contentType.includes("jpeg") || contentType.includes("jpg")
      ? "jpg"
      : "webp";
  const swatchKey = `swatches/manual/${current.code}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  await c.env.MEDIA_BUCKET.put(`media/${swatchKey}`, body, {
    httpMetadata: { contentType },
  });

  return c.json({ swatchKey, swatchUrl: `/media/${swatchKey}` });
});

reviewRoutes.post("/products/:id/image", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");

  const current = await c.env.DB.prepare(
    "SELECT id, code, image_key FROM products WHERE id = ?",
  )
    .bind(id)
    .first<{ id: string; code: string; image_key: string }>();
  if (!current) return c.json({ error: "商品不存在" }, 404);

  const contentType = c.req.header("Content-Type") || "image/webp";
  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0 || body.byteLength > 8 * 1024 * 1024) {
    return c.json({ error: "图片文件大小无效" }, 400);
  }

  const nextKey = `products/manual/${current.code}-${Date.now()}.webp`;
  await c.env.MEDIA_BUCKET.put(`media/${nextKey}`, body, {
    httpMetadata: { contentType },
  });

  if (current.image_key && current.image_key !== nextKey) {
    await c.env.MEDIA_BUCKET.delete(`media/${current.image_key}`).catch(() => undefined);
  }

  await c.env.DB.prepare(
    "UPDATE products SET image_key = ?, confidence = 100, updated_at = datetime('now') WHERE id = ?",
  )
    .bind(nextKey, id)
    .run();

  await c.env.DB.prepare(
    `INSERT INTO admin_audit_log (id, actor_id, action, target_type, target_id, changed_fields_json)
     VALUES (?, ?, 'update-image', 'product', ?, '["imageKey"]')`,
  )
    .bind(crypto.randomUUID(), admin.id, id)
    .run();

  return c.json({ id, imageKey: nextKey, imageUrl: `/media/${nextKey}` });
});

reviewRoutes.patch("/looks/:id", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");
  const parsed = lookPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "穿搭更新参数无效" }, 400);

  const current = await c.env.DB.prepare("SELECT * FROM looks WHERE id = ?")
    .bind(id)
    .first<{
      id: string;
      directory_id: string;
      collection_name: string;
      product_codes_json: string;
      match_source: string;
      excluded: number;
      sort_order: number;
    }>();
  if (!current) return c.json({ error: "穿搭不存在" }, 404);

  const nextCodes =
    parsed.data.productCodes?.map((code) => code.trim().toUpperCase()).filter(Boolean) ??
    (JSON.parse(current.product_codes_json) as string[]);

  await c.env.DB.prepare(
    `UPDATE looks SET
       collection_name = ?,
       product_codes_json = ?,
       match_source = ?,
       excluded = ?,
       sort_order = ?
     WHERE id = ?`,
  )
    .bind(
      parsed.data.collectionName ?? current.collection_name,
      JSON.stringify(nextCodes),
      parsed.data.productCodes ? "manual" : current.match_source,
      parsed.data.excluded !== undefined ? (parsed.data.excluded ? 1 : 0) : current.excluded,
      parsed.data.sortOrder ?? current.sort_order,
      id,
    )
    .run();

  if (parsed.data.productCodes) {
    await c.env.DB.prepare("DELETE FROM look_products WHERE look_id = ?").bind(id).run();
    for (let index = 0; index < nextCodes.length; index += 1) {
      const product = await c.env.DB.prepare(
        "SELECT id FROM products WHERE directory_id = ? AND code = ? LIMIT 1",
      )
        .bind(current.directory_id, nextCodes[index])
        .first<{ id: string }>();
      if (!product) continue;
      await c.env.DB.prepare(
        "INSERT OR IGNORE INTO look_products (look_id, product_id, sort_order) VALUES (?, ?, ?)",
      )
        .bind(id, product.id, index)
        .run();
    }
  }

  return c.json({ id, productCodes: nextCodes });
});

reviewRoutes.post("/looks/:id/image", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");

  const current = await c.env.DB.prepare(
    "SELECT id, directory_id, image_key FROM looks WHERE id = ?",
  )
    .bind(id)
    .first<{ id: string; directory_id: string; image_key: string }>();
  if (!current) return c.json({ error: "穿搭不存在" }, 404);

  const contentType = c.req.header("Content-Type") || "image/webp";
  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0 || body.byteLength > 8 * 1024 * 1024) {
    return c.json({ error: "穿搭图片文件大小无效" }, 400);
  }

  const ext = contentType.includes("png")
    ? "png"
    : contentType.includes("jpeg") || contentType.includes("jpg")
      ? "jpg"
      : "webp";
  const nextKey = `looks/manual/${current.id}-${Date.now()}.${ext}`;
  await c.env.MEDIA_BUCKET.put(`media/${nextKey}`, body, {
    httpMetadata: { contentType },
  });

  if (current.image_key && current.image_key !== nextKey) {
    const refCount = await c.env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM looks WHERE image_key = ? AND id != ?",
    )
      .bind(current.image_key, id)
      .first<{ cnt: number }>();
    if ((refCount?.cnt ?? 0) === 0) {
      await c.env.MEDIA_BUCKET.delete(`media/${current.image_key}`).catch(() => undefined);
    }
  }

  await c.env.DB.prepare("UPDATE looks SET image_key = ? WHERE id = ?")
    .bind(nextKey, id)
    .run();

  await c.env.DB.prepare(
    `INSERT INTO admin_audit_log (id, actor_id, action, target_type, target_id, changed_fields_json)
     VALUES (?, ?, 'update-image', 'look', ?, '["imageKey"]')`,
  )
    .bind(crypto.randomUUID(), admin.id, id)
    .run();

  return c.json({ id, imageKey: nextKey, imageUrl: `/media/${nextKey}` });
});

reviewRoutes.post("/directories/:id/looks", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const directoryId = c.req.param("id");

  const directory = await c.env.DB.prepare(
    "SELECT id FROM directories WHERE id = ? AND archived_at IS NULL",
  )
    .bind(directoryId)
    .first<{ id: string }>();
  if (!directory) return c.json({ error: "目录不存在" }, 404);

  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: "请使用表单上传穿搭图片" }, 400);

  const imageEntry = form.get("image");
  if (!(imageEntry instanceof File) || imageEntry.size === 0 || imageEntry.size > 8 * 1024 * 1024) {
    return c.json({ error: "请上传有效的穿搭主图（8MB 以内）" }, 400);
  }

  const collectionName = String(form.get("collectionName") ?? "").trim().slice(0, 160);
  let productCodes: string[] = [];
  const rawCodes = form.get("productCodes");
  if (typeof rawCodes === "string" && rawCodes.trim()) {
    try {
      const parsed = JSON.parse(rawCodes);
      if (Array.isArray(parsed)) {
        productCodes = [...new Set(parsed.map((item) => String(item).trim().toUpperCase()).filter(Boolean))].slice(0, 100);
      }
    } catch {
      productCodes = [...new Set(rawCodes.split(/[\s,，/]+/).map((s) => s.trim().toUpperCase()).filter(Boolean))].slice(0, 100);
    }
  }

  let doc = await c.env.DB.prepare(
    "SELECT id FROM source_documents WHERE directory_id = ? ORDER BY created_at DESC LIMIT 1",
  )
    .bind(directoryId)
    .first<{ id: string }>();
  if (!doc) {
    const manualDocId = crypto.randomUUID();
    await c.env.DB.prepare(
      `INSERT INTO source_documents (id, directory_id, file_name, byte_size, mime_type, r2_key, page_count)
       VALUES (?, ?, '手动新增穿搭', 0, 'application/pdf', ?, 0)`,
    )
      .bind(manualDocId, directoryId, `manual/${directoryId}/looks`)
      .run();
    doc = { id: manualDocId };
  }

  const maxRow = await c.env.DB.prepare(
    "SELECT COALESCE(MAX(page_number), 0) AS max_page, COALESCE(MAX(sort_order), 0) AS max_sort FROM looks WHERE directory_id = ?",
  )
    .bind(directoryId)
    .first<{ max_page: number; max_sort: number }>();

  const lookId = crypto.randomUUID();
  const contentType = imageEntry.type || "image/webp";
  const ext = contentType.includes("png")
    ? "png"
    : contentType.includes("jpeg") || contentType.includes("jpg")
      ? "jpg"
      : "webp";
  const imageKey = `looks/manual/${lookId}-${Date.now()}.${ext}`;
  await c.env.MEDIA_BUCKET.put(`media/${imageKey}`, await imageEntry.arrayBuffer(), {
    httpMetadata: { contentType },
  });

  const pageNumber = Number(maxRow?.max_page ?? 0) + 1;
  const sortOrder = Number(maxRow?.max_sort ?? 0) + 10;

  await c.env.DB.prepare(
    `INSERT INTO looks (id, directory_id, source_document_id, collection_name, image_key, page_number, product_codes_json, match_source, sort_order, excluded)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?, 0)`,
  )
    .bind(
      lookId,
      directoryId,
      doc.id,
      collectionName,
      imageKey,
      pageNumber,
      JSON.stringify(productCodes),
      sortOrder,
    )
    .run();

  for (let index = 0; index < productCodes.length; index += 1) {
    const product = await c.env.DB.prepare(
      "SELECT id FROM products WHERE directory_id = ? AND code = ? LIMIT 1",
    )
      .bind(directoryId, productCodes[index])
      .first<{ id: string }>();
    if (!product) continue;
    await c.env.DB.prepare(
      "INSERT OR IGNORE INTO look_products (look_id, product_id, sort_order) VALUES (?, ?, ?)",
    )
      .bind(lookId, product.id, index)
      .run();
  }

  await c.env.DB.prepare(
    "UPDATE directories SET updated_at = datetime('now') WHERE id = ?",
  )
    .bind(directoryId)
    .run();

  await c.env.DB.prepare(
    `INSERT INTO admin_audit_log (id, actor_id, action, target_type, target_id, changed_fields_json)
     VALUES (?, ?, 'create', 'look', ?, '["imageKey","productCodes"]')`,
  )
    .bind(crypto.randomUUID(), admin.id, lookId)
    .run();

  return c.json(
    {
      id: lookId,
      sourceDocumentId: doc.id,
      collectionName,
      imageUrl: `/media/${imageKey}`,
      pageNumber,
      productCodes,
      matchSource: "manual",
      sortOrder,
      excluded: false,
    },
    201,
  );
});

reviewRoutes.delete("/looks/:id", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");

  const current = await c.env.DB.prepare(
    "SELECT id, directory_id, image_key FROM looks WHERE id = ?",
  )
    .bind(id)
    .first<{ id: string; directory_id: string; image_key: string }>();
  if (!current) return c.json({ error: "穿搭不存在" }, 404);

  await c.env.DB.prepare("DELETE FROM looks WHERE id = ?").bind(id).run();

  if (current.image_key) {
    const refCount = await c.env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM looks WHERE image_key = ?",
    )
      .bind(current.image_key)
      .first<{ cnt: number }>();
    if ((refCount?.cnt ?? 0) === 0) {
      await c.env.MEDIA_BUCKET.delete(`media/${current.image_key}`).catch(() => undefined);
    }
  }

  await c.env.DB.prepare(
    "UPDATE directories SET updated_at = datetime('now') WHERE id = ?",
  )
    .bind(current.directory_id)
    .run();

  await c.env.DB.prepare(
    `INSERT INTO admin_audit_log (id, actor_id, action, target_type, target_id, changed_fields_json)
     VALUES (?, ?, 'delete', 'look', ?, '["id"]')`,
  )
    .bind(crypto.randomUUID(), admin.id, id)
    .run();

  return c.json({ ok: true, id });
});

reviewRoutes.patch("/review-issues/:id", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT id FROM review_issues WHERE id = ?")
    .bind(id)
    .first<{ id: string }>();
  if (!existing) return c.json({ error: "校对项不存在" }, 404);

  await c.env.DB.prepare("UPDATE review_issues SET resolved = 1 WHERE id = ?")
    .bind(id)
    .run();
  return c.json({ id, resolved: true });
});
