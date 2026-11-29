import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error, json } from "../lib/http";

type UploadRow = {
  id: string;
  total_chunks: number;
  received_chunks: number[];
  status: string;
};

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  if (request.method !== "PUT") return error("Method not allowed", 405);

  const uploadId = context.params.id;
  const index = Number(context.params.index);
  if (!uploadId || !Number.isInteger(index) || index < 0) return error("分片参数错误");
  const [session] = await db.sql<UploadRow>`
    SELECT id, total_chunks, received_chunks, status
    FROM upload_sessions WHERE id = ${uploadId}
  `;
  if (!session) return error("上传会话不存在", 404);
  if (session.status !== "uploading") return error("上传会话已结束", 409);
  if (index >= session.total_chunks) return error("分片序号超出范围");

  const bytes = await request.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > 4 * 1024 * 1024) {
    return error("分片大小必须在 1 字节到 4MB 之间", 413);
  }
  const contentType = request.headers.get("content-type") ?? "application/octet-stream";
  if (contentType !== "application/octet-stream") return error("分片 Content-Type 不正确", 415);

  const store = getStore("pdf-uploads");
  await store.set(`uploads/${uploadId}/${String(index).padStart(5, "0")}`, bytes, {
    metadata: { uploadId, index, size: bytes.byteLength },
  });

  const received = [...new Set([...session.received_chunks, index])].sort((a, b) => a - b);
  await db.sql`
    UPDATE upload_sessions SET received_chunks = ${JSON.stringify(received)}::jsonb
    WHERE id = ${uploadId}
  `;
  void admin;
  return json({ received: received.length, total: session.total_chunks });
}

export const config: Config = {
  path: "/api/admin/uploads/:id/chunks/:index",
  method: "PUT",
};
