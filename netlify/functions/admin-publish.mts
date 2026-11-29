import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json } from "../lib/http";
import type { PublishedSnapshot } from "../../src/domain/types";
import { GLOBAL_SIZES } from "../../src/domain/types";

type DirectoryRow = {
  id: string;
  name: string;
  brand: string;
  season: string;
  logo_key: string | null;
  description: string;
  share_slug: string;
  published_version: number;
};
type LookRow = {
  id: string;
  collection_name: string;
  image_key: string;
  page_number: number;
  source_document_id: string;
};
type ProductRow = {
  id: string;
  code: string;
  name: string;
  price_cents: number;
  fabric: string;
  description: string;
  image_key: string;
};
type ColorRow = {
  id: string;
  product_id: string;
  name: string;
  swatch_key: string;
};
type LinkRow = { look_id: string; product_id: string; sort_order: number };

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  if (request.method !== "POST") return error("Method not allowed", 405);
  const directoryId = context.params.id;
  if (!directoryId) return error("缺少目录 id");

  const [directory] = await db.sql<DirectoryRow>`
    SELECT * FROM directories WHERE id = ${directoryId} AND archived_at IS NULL
  `;
  if (!directory) return error("目录不存在", 404);

  const looks = await db.sql<LookRow>`
    SELECT id, collection_name, image_key, page_number, source_document_id
    FROM looks WHERE directory_id = ${directory.id} AND excluded = false
    ORDER BY sort_order, page_number
  `;
  const products = await db.sql<ProductRow>`
    SELECT id, code, name, price_cents, fabric, description, image_key
    FROM products WHERE directory_id = ${directory.id} ORDER BY code
  `;
  const colors = await db.sql<ColorRow>`
    SELECT c.id, c.product_id, c.name, c.swatch_key
    FROM product_colors c JOIN products p ON p.id = c.product_id
    WHERE p.directory_id = ${directory.id} ORDER BY c.sort_order
  `;
  const links = await db.sql<LinkRow>`
    SELECT lp.look_id, lp.product_id, lp.sort_order
    FROM look_products lp JOIN looks l ON l.id = lp.look_id
    WHERE l.directory_id = ${directory.id} ORDER BY lp.sort_order
  `;

  const colorsByProduct = new Map<string, ColorRow[]>();
  for (const color of colors) {
    colorsByProduct.set(color.product_id, [...(colorsByProduct.get(color.product_id) ?? []), color]);
  }
  const productByCode = new Map(products.map((product) => [product.id, product.code]));
  const linksByLook = new Map<string, string[]>();
  for (const link of links) {
    const code = productByCode.get(link.product_id);
    if (!code) continue;
    linksByLook.set(link.look_id, [...(linksByLook.get(link.look_id) ?? []), code]);
  }

  const version = directory.published_version + 1;
  const publishedAt = new Date().toISOString();
  const snapshot: PublishedSnapshot = {
    version,
    slug: directory.share_slug,
    title: directory.name,
    brand: directory.brand,
    season: directory.season,
    logoUrl: directory.logo_key ? `/media/${directory.logo_key}` : undefined,
    description: directory.description,
    publishedAt,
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

  const store = getStore("published");
  const serialized = JSON.stringify(snapshot);
  await Promise.all([
    store.set(`sites/${directory.share_slug}/current.json`, serialized, {
      metadata: { version, directoryId, publishedAt },
    }),
    store.set(`sites/${directory.share_slug}/snapshots/v${version}.json`, serialized, {
      metadata: { version, directoryId, publishedAt },
    }),
  ]);
  await db.sql`
    UPDATE directories SET status = 'published', published_version = ${version},
      published_snapshot_key = ${`sites/${directory.share_slug}/snapshots/v${version}.json`},
      updated_at = NOW()
    WHERE id = ${directory.id}
  `;
  await db.sql`
    UPDATE review_issues SET resolved = true
    WHERE job_id IN (
      SELECT id FROM import_jobs WHERE directory_id = ${directory.id}
    )
  `;
  await db.sql`
    INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, changed_fields)
    VALUES (${admin.id}, 'publish', 'directory', ${directory.id}, ${JSON.stringify([`version:${version}`])})
  `;
  return json({ slug: directory.share_slug, version });
}

export const config: Config = {
  path: "/api/admin/directories/:id/publish",
  method: "POST",
};
