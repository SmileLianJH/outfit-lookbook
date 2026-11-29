import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json, readJson } from "../lib/http";
import { createShareSlug } from "../lib/slug";

type DirectoryRow = {
  id: string;
  name: string;
  brand: string;
  logo_key: string | null;
  season: string;
  description: string;
  share_slug: string;
  status: string;
  published_version: number;
  updated_at: string;
};

function toSummary(
  row: DirectoryRow,
  counts: { documentCount: number; lookCount: number; productCount: number },
) {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    logoUrl: row.logo_key ? `/media/${row.logo_key}` : undefined,
    season: row.season,
    description: row.description,
    status: row.status,
    shareSlug: row.share_slug,
    documentCount: counts.documentCount,
    lookCount: counts.lookCount,
    productCount: counts.productCount,
    updatedAt: row.updated_at,
  };
}

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  const id = context.params.id;
    const action = new URL(request.url).pathname.endsWith("/share/rotate") ? "share" : undefined;
  if (!id) return error("缺少目录 id");

  if (request.method === "PATCH" && !action) {
    const body = (await readJson<Record<string, unknown>>(request)) as {
      name?: string;
      brand?: string;
      season?: string;
      description?: string;
    };
    const [current] = await db.sql<DirectoryRow>`SELECT * FROM directories WHERE id = ${id}`;
    if (!current) return error("目录不存在", 404);
    const next = {
      name: body.name?.trim() || current.name,
      brand: body.brand?.trim() ?? current.brand,
      season: body.season?.trim() ?? current.season,
      description: body.description?.trim() ?? current.description,
    };
    const [row] = await db.sql<DirectoryRow>`
      UPDATE directories
      SET name = ${next.name}, brand = ${next.brand}, season = ${next.season},
          description = ${next.description}, updated_at = NOW()
      WHERE id = ${id}
      RETURNING *
    `;
    const [counts] = await db.sql<{
      document_count: number;
      look_count: number;
      product_count: number;
    }>`
      SELECT
        (SELECT COUNT(*) FROM source_documents WHERE directory_id = ${id})::int AS document_count,
        (SELECT COUNT(*) FROM looks WHERE directory_id = ${id} AND excluded = false)::int AS look_count,
        (SELECT COUNT(*) FROM products WHERE directory_id = ${id})::int AS product_count
    `;
    return json(
      toSummary(row, {
        documentCount: Number(counts?.document_count ?? 0),
        lookCount: Number(counts?.look_count ?? 0),
        productCount: Number(counts?.product_count ?? 0),
      }),
    );
  }

  if (request.method === "POST" && action === "share") {
    const [current] = await db.sql<DirectoryRow>`SELECT * FROM directories WHERE id = ${id}`;
    if (!current) return error("目录不存在", 404);
    await getStore("published").set(
      `sites/${current.share_slug}/current.json`,
      JSON.stringify({ revoked: true, revokedAt: new Date().toISOString() }),
      { metadata: { revoked: true } },
    );
    const slug = createShareSlug();
    const [row] = await db.sql<DirectoryRow>`
      UPDATE directories SET share_slug = ${slug}, updated_at = NOW()
      WHERE id = ${id} RETURNING *
    `;
    if (!row) return error("目录不存在", 404);
    await db.sql`
      INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, changed_fields)
      VALUES (${admin.id}, 'rotate-share-link', 'directory', ${id}, '["share_slug"]'::jsonb)
    `;
    return json({ slug });
  }

  return error("Method not allowed", 405);
}

export const config: Config = {
  path: ["/api/admin/directories/:id", "/api/admin/directories/:id/share/rotate"],
  method: ["PATCH", "POST"],
};
