import { Hono } from "hono";
import { z } from "zod";
import { GLOBAL_SIZES, type PublishedSnapshot } from "../../src/domain/types";
import { requireAdmin } from "../lib/auth";
import { createShareSlug } from "../lib/slug";
import type { WorkerEnv } from "../lib/types";

const createDirectorySchema = z.object({
  name: z.string().trim().min(1).max(120),
  brand: z.string().trim().min(1).max(80),
  season: z.string().trim().min(1).max(80),
  description: z.string().trim().max(400).default(""),
});

const patchDirectorySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  brand: z.string().trim().min(1).max(80).optional(),
  season: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(400).optional(),
  status: z.enum(["draft", "processing", "review", "published", "failed"]).optional(),
});

type DirectoryListRow = {
  id: string;
  name: string;
  brand: string;
  season: string;
  logo_key: string | null;
  description: string;
  share_slug: string;
  status: string;
  published_version: number;
  updated_at: string;
  document_count: number;
  look_count: number;
  product_count: number;
  review_issue_count: number;
  cover_image_key: string | null;
};

function mapDirectory(row: DirectoryListRow) {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    season: row.season,
    logoUrl: row.logo_key ? `/media/${row.logo_key}` : undefined,
    coverImageUrl: row.cover_image_key ? `/media/${row.cover_image_key}` : undefined,
    description: row.description,
    shareSlug: row.share_slug,
    status: row.status,
    documentCount: Number(row.document_count ?? 0),
    lookCount: Number(row.look_count ?? 0),
    productCount: Number(row.product_count ?? 0),
    reviewIssueCount: Number(row.review_issue_count ?? 0),
    updatedAt: row.updated_at,
  };
}

const DIRECTORY_SELECT_SQL = `SELECT
  d.id, d.name, d.brand, d.season, d.logo_key, d.description,
  d.share_slug, d.status, d.published_version, d.updated_at,
  (SELECT COUNT(*) FROM source_documents s WHERE s.directory_id = d.id) AS document_count,
  (SELECT COUNT(*) FROM looks l WHERE l.directory_id = d.id AND l.excluded = 0) AS look_count,
  (SELECT COUNT(*) FROM products p WHERE p.directory_id = d.id) AS product_count,
  (SELECT COUNT(*) FROM review_issues r JOIN import_jobs j ON j.id = r.job_id WHERE j.directory_id = d.id AND r.resolved = 0) AS review_issue_count,
  (SELECT l.image_key FROM looks l WHERE l.directory_id = d.id AND l.excluded = 0 ORDER BY l.page_number ASC, l.sort_order ASC LIMIT 1) AS cover_image_key`;

async function selectDirectoryById(db: D1Database, id: string) {
  return db
    .prepare(`${DIRECTORY_SELECT_SQL} FROM directories d WHERE d.id = ? AND d.archived_at IS NULL`)
    .bind(id)
    .first<DirectoryListRow>();
}

const LOGO_CONTENT_TYPE_EXT: Record<string, string> = {
  "image/png": "png",
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/svg+xml": "svg",
};

export const directoryRoutes = new Hono<{ Bindings: WorkerEnv }>();

directoryRoutes.get("/", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;

  const { results } = await c.env.DB.prepare(
    `${DIRECTORY_SELECT_SQL}
     FROM directories d
     WHERE d.archived_at IS NULL
     ORDER BY d.updated_at DESC`,
  ).all<DirectoryListRow>();

  return c.json(results.map(mapDirectory));
});

directoryRoutes.post("/", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;

  const parsed = createDirectorySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "目录参数不完整" }, 400);

  const id = crypto.randomUUID();
  const slug = createShareSlug(parsed.data.brand, parsed.data.season);

  await c.env.DB.prepare(
    `INSERT INTO directories (id, name, brand, season, description, share_slug, status)
     VALUES (?, ?, ?, ?, ?, ?, 'draft')`,
  )
    .bind(
      id,
      parsed.data.name,
      parsed.data.brand,
      parsed.data.season,
      parsed.data.description,
      slug,
    )
    .run();

  const row = await selectDirectoryById(c.env.DB, id);

  return c.json(row ? mapDirectory(row) : { id, shareSlug: slug }, 201);
});

directoryRoutes.patch("/:id", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");
  const parsed = patchDirectorySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "更新参数无效" }, 400);

  const current = await c.env.DB.prepare(
    "SELECT * FROM directories WHERE id = ? AND archived_at IS NULL",
  )
    .bind(id)
    .first<Record<string, unknown>>();
  if (!current) return c.json({ error: "目录不存在" }, 404);

  await c.env.DB.prepare(
    `UPDATE directories SET
       name = ?, brand = ?, season = ?, description = ?, status = ?, updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(
      parsed.data.name ?? String(current.name),
      parsed.data.brand ?? String(current.brand),
      parsed.data.season ?? String(current.season),
      parsed.data.description ?? String(current.description),
      parsed.data.status ?? String(current.status),
      id,
    )
    .run();

  const updated = await selectDirectoryById(c.env.DB, id);

  return c.json(updated ? mapDirectory(updated) : { id });
});

directoryRoutes.post("/:id/logo", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");

  const current = await c.env.DB.prepare(
    "SELECT id, logo_key FROM directories WHERE id = ? AND archived_at IS NULL",
  )
    .bind(id)
    .first<{ id: string; logo_key: string | null }>();
  if (!current) return c.json({ error: "目录不存在" }, 404);

  const rawContentType = (c.req.header("Content-Type") || "").split(";")[0].trim().toLowerCase();
  const ext = LOGO_CONTENT_TYPE_EXT[rawContentType];
  if (!ext) {
    return c.json({ error: "仅支持 PNG / WebP / JPG / SVG 品牌图标" }, 400);
  }

  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > 2 * 1024 * 1024) {
    return c.json({ error: "品牌图标大小需在 2MB 以内" }, 400);
  }

  const nextKey = `logos/${id}-${Date.now()}.${ext}`;
  await c.env.MEDIA_BUCKET.put(`media/${nextKey}`, bytes, {
    httpMetadata: { contentType: rawContentType },
  });

  if (current.logo_key && current.logo_key !== nextKey) {
    await c.env.MEDIA_BUCKET.delete(`media/${current.logo_key}`).catch(() => undefined);
  }

  await c.env.DB.prepare(
    "UPDATE directories SET logo_key = ?, updated_at = datetime('now') WHERE id = ?",
  )
    .bind(nextKey, id)
    .run();

  const updated = await selectDirectoryById(c.env.DB, id);
  return c.json(updated ? mapDirectory(updated) : { id, logoUrl: `/media/${nextKey}` });
});

directoryRoutes.delete("/:id/logo", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");

  const current = await c.env.DB.prepare(
    "SELECT id, logo_key FROM directories WHERE id = ? AND archived_at IS NULL",
  )
    .bind(id)
    .first<{ id: string; logo_key: string | null }>();
  if (!current) return c.json({ error: "目录不存在" }, 404);

  if (current.logo_key) {
    await c.env.MEDIA_BUCKET.delete(`media/${current.logo_key}`).catch(() => undefined);
  }

  await c.env.DB.prepare(
    "UPDATE directories SET logo_key = NULL, updated_at = datetime('now') WHERE id = ?",
  )
    .bind(id)
    .run();

  const updated = await selectDirectoryById(c.env.DB, id);
  return c.json(updated ? mapDirectory(updated) : { id });
});

directoryRoutes.post("/:id/share/rotate", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const id = c.req.param("id");

  const current = await c.env.DB.prepare(
    "SELECT brand, season, share_slug, published_snapshot_key FROM directories WHERE id = ? AND archived_at IS NULL",
  )
    .bind(id)
    .first<{
      brand: string;
      season: string;
      share_slug: string;
      published_snapshot_key: string | null;
    }>();
  if (!current) return c.json({ error: "目录不存在" }, 404);

  const nextSlug = createShareSlug(current.brand, current.season);
  await c.env.DB.prepare(
    "UPDATE directories SET share_slug = ?, updated_at = datetime('now') WHERE id = ?",
  )
    .bind(nextSlug, id)
    .run();

  if (current.published_snapshot_key) {
    const obj = await c.env.MEDIA_BUCKET.get(current.published_snapshot_key);
    if (obj) {
      const snapshot = (await obj.json()) as PublishedSnapshot;
      snapshot.slug = nextSlug;
      await c.env.MEDIA_BUCKET.put(
        `published/sites/${nextSlug}/current.json`,
        JSON.stringify(snapshot),
        { httpMetadata: { contentType: "application/json" } },
      );
      await c.env.MEDIA_BUCKET.delete(`published/sites/${current.share_slug}/current.json`);
    }
  }

  return c.json({ slug: nextSlug });
});

async function buildSnapshot(env: WorkerEnv, directoryId: string): Promise<PublishedSnapshot | null> {
  const directory = await env.DB.prepare(
    "SELECT * FROM directories WHERE id = ? AND archived_at IS NULL",
  )
    .bind(directoryId)
    .first<{
      id: string;
      name: string;
      brand: string;
      season: string;
      logo_key: string | null;
      description: string;
      share_slug: string;
      published_version: number;
    }>();
  if (!directory) return null;

  const { results: looks } = await env.DB.prepare(
    `SELECT id, collection_name, image_key, page_number, source_document_id
     FROM looks WHERE directory_id = ? AND excluded = 0
     ORDER BY sort_order ASC, page_number ASC`,
  )
    .bind(directoryId)
    .all<{
      id: string;
      collection_name: string;
      image_key: string;
      page_number: number;
      source_document_id: string;
    }>();

  const { results: products } = await env.DB.prepare(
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

  const { results: colors } = await env.DB.prepare(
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

  const { results: links } = await env.DB.prepare(
    `SELECT lp.look_id, lp.product_id, lp.sort_order
     FROM look_products lp
     JOIN looks l ON l.id = lp.look_id
     WHERE l.directory_id = ?
     ORDER BY lp.sort_order ASC`,
  )
    .bind(directoryId)
    .all<{ look_id: string; product_id: string; sort_order: number }>();

  const colorsByProduct = new Map<string, typeof colors>();
  for (const color of colors) {
    const list = colorsByProduct.get(color.product_id) ?? [];
    list.push(color);
    colorsByProduct.set(color.product_id, list);
  }

  const codeByProductId = new Map(products.map((p) => [p.id, p.code]));
  const linksByLook = new Map<string, string[]>();
  for (const link of links) {
    const code = codeByProductId.get(link.product_id);
    if (!code) continue;
    const list = linksByLook.get(link.look_id) ?? [];
    list.push(code);
    linksByLook.set(link.look_id, list);
  }

  const version = directory.published_version + 1;
  return {
    version,
    slug: directory.share_slug,
    title: directory.name,
    brand: directory.brand,
    season: directory.season,
    logoUrl: directory.logo_key ? `/media/${directory.logo_key}` : undefined,
    description: directory.description,
    publishedAt: new Date().toISOString(),
    sizes: [...GLOBAL_SIZES],
    looks: looks.map((look) => ({
      id: look.id,
      sourceDocumentId: look.source_document_id,
      collectionName: look.collection_name,
      imageUrl: `/media/${look.image_key}`,
      pageNumber: look.page_number,
      productCodes: linksByLook.get(look.id) ?? [],
    })),
    products: products.map((product) => ({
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
  };
}

directoryRoutes.post("/:id/publish", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const directoryId = c.req.param("id");
  const force = c.req.query("force") === "true";

  if (!force) {
    const blockers = await c.env.DB.prepare(
      `SELECT COUNT(*) AS count
       FROM review_issues ri
       JOIN import_jobs ij ON ij.id = ri.job_id
       WHERE ij.directory_id = ? AND ri.resolved = 0 AND ri.severity = 'blocker'`,
    )
      .bind(directoryId)
      .first<{ count: number }>();
    if ((blockers?.count ?? 0) > 0) {
      return c.json(
        { error: `仍有 ${blockers?.count} 条阻断级校对问题未处理，请先修复或确认后再发布` },
        400,
      );
    }
  }

  const snapshot = await buildSnapshot(c.env, directoryId);
  if (!snapshot) return c.json({ error: "目录不存在" }, 404);

  const serialized = JSON.stringify(snapshot);
  const versionKey = `published/sites/${snapshot.slug}/snapshots/v${snapshot.version}.json`;
  const currentKey = `published/sites/${snapshot.slug}/current.json`;

  await Promise.all([
    c.env.MEDIA_BUCKET.put(currentKey, serialized, {
      httpMetadata: { contentType: "application/json" },
    }),
    c.env.MEDIA_BUCKET.put(versionKey, serialized, {
      httpMetadata: { contentType: "application/json" },
    }),
  ]);

  await c.env.DB.prepare(
    `UPDATE directories SET
       status = 'published',
       published_version = ?,
       published_snapshot_key = ?,
       updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(snapshot.version, versionKey, directoryId)
    .run();

  await c.env.DB.prepare(
    `UPDATE review_issues SET resolved = 1
     WHERE job_id IN (SELECT id FROM import_jobs WHERE directory_id = ?)`,
  )
    .bind(directoryId)
    .run();

  await c.env.DB.prepare(
    `INSERT INTO admin_audit_log (id, actor_id, action, target_type, target_id, changed_fields_json)
     VALUES (?, ?, 'publish', 'directory', ?, ?)`,
  )
    .bind(crypto.randomUUID(), admin.id, directoryId, JSON.stringify([`version:${snapshot.version}`]))
    .run();

  return c.json({ slug: snapshot.slug, version: snapshot.version });
});

directoryRoutes.get("/:id/export", async (c) => {
  const admin = await requireAdmin(c);
  if (admin instanceof Response) return admin;
  const snapshot = await buildSnapshot(c.env, c.req.param("id"));
  if (!snapshot) return c.json({ error: "目录不存在" }, 404);
  return c.json(snapshot, {
    headers: {
      "Content-Disposition": `attachment; filename="${snapshot.slug}-v${snapshot.version}.json"`,
    },
  });
});
