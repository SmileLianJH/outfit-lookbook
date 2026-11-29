import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json, readJson } from "../lib/http";
import { createShareSlug } from "../lib/slug";
import { directoryInputSchema } from "../../src/server/validation";

type DirectoryRow = {
  id: string;
  name: string;
  brand: string;
  logo_key: string | null;
  season: string;
  description: string;
  share_slug: string;
  status: string;
  updated_at: string;
  document_count?: number;
  look_count?: number;
  product_count?: number;
};

function toSummary(row: DirectoryRow) {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    logoUrl: row.logo_key ? `/media/${row.logo_key}` : undefined,
    season: row.season,
    description: row.description,
    status: row.status,
    shareSlug: row.share_slug,
    documentCount: Number(row.document_count ?? 0),
    lookCount: Number(row.look_count ?? 0),
    productCount: Number(row.product_count ?? 0),
    updatedAt: row.updated_at,
  };
}

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;

  if (request.method === "GET") {
    const rows = await db.sql<DirectoryRow>`
      SELECT d.*,
        (SELECT COUNT(*) FROM source_documents s WHERE s.directory_id = d.id)::int AS document_count,
        (SELECT COUNT(*) FROM looks l WHERE l.directory_id = d.id AND l.excluded = false)::int AS look_count,
        (SELECT COUNT(*) FROM products p WHERE p.directory_id = d.id)::int AS product_count
      FROM directories d
      WHERE d.archived_at IS NULL
      ORDER BY d.updated_at DESC
    `;
    return json(rows.map(toSummary));
  }

  if (request.method === "POST") {
    const body = directoryInputSchema.parse(await readJson(request));
    const [row] = await db.sql<DirectoryRow>`
      INSERT INTO directories (name, brand, season, description, share_slug)
      VALUES (${body.name}, ${body.brand}, ${body.season}, ${body.description}, ${createShareSlug()})
      RETURNING *
    `;
    await db.sql`
      INSERT INTO admin_audit_log (actor_id, action, target_type, target_id, changed_fields)
      VALUES (${admin.id}, 'create', 'directory', ${row.id}, ${JSON.stringify(["name", "brand", "season"])})
    `;
    return json(toSummary(row), { status: 201 });
  }

  return error("Method not allowed", 405);
}

export const config: Config = {
  path: "/api/admin/directories",
  method: ["GET", "POST"],
};
