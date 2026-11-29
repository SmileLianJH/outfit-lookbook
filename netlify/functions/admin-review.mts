import type { Config, Context } from "@netlify/functions";
import { z } from "zod";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json, readJson } from "../lib/http";

const productPatchSchema = z.object({
  name: z.string().max(160).optional(),
  priceCents: z.number().int().min(0).optional(),
  fabric: z.string().max(1000).optional(),
  description: z.string().max(4000).optional(),
});
const lookPatchSchema = z.object({
  collectionName: z.string().max(160).optional(),
  productCodes: z.array(z.string()).max(100).optional(),
  excluded: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  if (request.method !== "PATCH") return error("Method not allowed", 405);
  const id = context.params.id;
  const path = new URL(request.url).pathname;
  if (!id) return error("缺少资源 id");

  if (path.startsWith("/api/admin/products/")) {
    const body = productPatchSchema.parse(await readJson(request));
    const [current] = await db.sql<Record<string, unknown>>`SELECT * FROM products WHERE id = ${id}`;
    if (!current) return error("商品不存在", 404);
    const [row] = await db.sql<Record<string, unknown>>`
      UPDATE products SET
        name = ${body.name ?? String(current.name ?? "")},
        price_cents = ${body.priceCents ?? Number(current.price_cents ?? 0)},
        fabric = ${body.fabric ?? String(current.fabric ?? "")},
        description = ${body.description ?? String(current.description ?? "")},
        confidence = 100, updated_at = NOW()
      WHERE id = ${id} RETURNING *
    `;
    await db.sql`
      INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, changed_fields)
      VALUES (${admin.id}, 'update', 'product', ${id},
        ${JSON.stringify(Object.keys(body))})
    `;
    return json(row);
  }

  if (path.startsWith("/api/admin/looks/")) {
    const body = lookPatchSchema.parse(await readJson(request));
    const [current] = await db.sql<Record<string, unknown>>`SELECT * FROM looks WHERE id = ${id}`;
    if (!current) return error("穿搭不存在", 404);
    const [row] = await db.sql<Record<string, unknown>>`
      UPDATE looks SET collection_name = ${body.collectionName ?? String(current.collection_name ?? "")},
        product_codes = ${JSON.stringify(body.productCodes ?? current.product_codes ?? [])}::jsonb,
        excluded = ${body.excluded ?? Boolean(current.excluded)},
        sort_order = ${body.sortOrder ?? Number(current.sort_order ?? 0)}
      WHERE id = ${id} RETURNING *
    `;
    await db.sql`DELETE FROM look_products WHERE look_id = ${id}`;
    if (body.productCodes?.length) {
      await db.sql`
        INSERT INTO look_products (look_id, product_id, sort_order)
        SELECT ${id}, p.id, item.ordinality::int - 1
        FROM jsonb_array_elements_text(${JSON.stringify(body.productCodes)}::jsonb)
          WITH ORDINALITY AS item(code, ordinality)
        JOIN products p ON p.code = item.code
        ON CONFLICT DO NOTHING
      `;
    }
    return json(row);
  }

  if (path.startsWith("/api/admin/review-issues/")) {
    const [row] = await db.sql`
      UPDATE review_issues SET resolved = true WHERE id = ${id} RETURNING id, resolved
    `;
    if (!row) return error("校对项不存在", 404);
    return json(row);
  }

  return error("未知校对资源", 404);
}

export const config: Config = {
  path: [
    "/api/admin/products/:id",
    "/api/admin/looks/:id",
    "/api/admin/review-issues/:id",
  ],
  method: "PATCH",
};
