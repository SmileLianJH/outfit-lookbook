import type { Config, Context } from "@netlify/functions";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json, readJson } from "../lib/http";
import { uploadInitSchema } from "../../src/server/validation";

type UploadRow = { id: string };

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  if (request.method !== "POST") return error("Method not allowed", 405);

  const body = uploadInitSchema.parse(await readJson(request));
  const [directory] = await db.sql`SELECT id FROM directories WHERE id = ${body.directoryId}`;
  if (!directory) return error("目录不存在", 404);

  const [row] = await db.sql<UploadRow>`
    INSERT INTO upload_sessions (directory_id, file_name, byte_size, mime_type, total_chunks)
    VALUES (${body.directoryId}, ${body.fileName}, ${body.size}, ${body.type}, ${body.totalChunks})
    RETURNING id
  `;
  return json({ uploadId: row.id, chunkSize: 4 * 1024 * 1024 }, { status: 201 });
}

export const config: Config = {
  path: "/api/admin/uploads/init",
  method: "POST",
};
