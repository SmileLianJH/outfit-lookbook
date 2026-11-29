import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json } from "../lib/http";

type DirectoryRow = {
  id: string;
  name: string;
  brand: string;
  season: string;
  description: string;
  status: string;
};
type LookRow = {
  id: string;
  source_document_id: string;
  collection_name: string;
  image_key: string;
  page_number: number;
  product_codes: string[];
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
  if (!id) return error("缺少目录 id");

  const [directory] = await db.sql<DirectoryRow>`
    SELECT id, name, brand, season, description, status
    FROM directories WHERE id = ${id} AND archived_at IS NULL
  `;
  if (!directory) return error("目录不存在", 404);
  const looks = await db.sql<LookRow>`
    SELECT id, source_document_id, collection_name, image_key, page_number, product_codes
    FROM looks WHERE directory_id = ${id} AND excluded = false
    ORDER BY sort_order, page_number
  `;
  const products = await db.sql<ProductRow>`
    SELECT id, code, name, price_cents, fabric, description, image_key
    FROM products WHERE directory_id = ${id} ORDER BY code
  `;
  const colors = await db.sql<ColorRow>`
    SELECT c.id, c.product_id, c.name, c.swatch_key
    FROM product_colors c JOIN products p ON p.id = c.product_id
    WHERE p.directory_id = ${id} ORDER BY c.sort_order
  `;
  const issues = await db.sql<IssueRow>`
    SELECT r.id, r.page_number, r.product_code, r.field, r.severity, r.message, r.resolved
    FROM review_issues r JOIN import_jobs j ON j.id = r.job_id
    WHERE j.directory_id = ${id} AND r.resolved = false
    ORDER BY r.created_at DESC
  `;

  const colorsByProduct = new Map<string, ColorRow[]>();
  for (const color of colors) {
    colorsByProduct.set(color.product_id, [...(colorsByProduct.get(color.product_id) ?? []), color]);
  }
  return json({
    directory,
    looks: looks.map((look) => ({
      id: look.id,
      sourceDocumentId: look.source_document_id,
      collectionName: look.collection_name,
      imageUrl: `/media/${look.image_key}`,
      pageNumber: look.page_number,
      productCodes: look.product_codes ?? [],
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
  path: "/api/admin/directories/:id/review",
  method: "GET",
};
