import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/auth";
import { error } from "../lib/http";

type DocumentRow = {
  id: string;
  file_name: string;
  blob_prefix: string;
};

export default async function handler(request: Request, context: Context) {
  const admin = await requireAdmin(request, context);
  if (admin instanceof Response) return admin;
  if (request.method !== "GET") return error("Method not allowed", 405);

  const documentId = context.params.id;
  if (!documentId) return error("缺少 PDF id");
  const [document] = await db.sql<DocumentRow>`
    SELECT id, file_name, blob_prefix
    FROM source_documents
    WHERE id = ${documentId}
  `;
  if (!document) return error("PDF 不存在", 404);

  const originalStore = getStore("pdf-originals");
  const originalKey = `documents/${document.id}/original.pdf`;
  let bytes = await originalStore.get(originalKey, { type: "arrayBuffer" });

  if (!bytes) {
    // 兼容修复前已上传、但尚未生成完整原文件的 PDF。
    const uploadStore = getStore("pdf-uploads");
    const { blobs } = await uploadStore.list({ prefix: `${document.blob_prefix}/` });
    const chunkBuffers: Buffer[] = [];
    for (const entry of blobs.sort((left, right) => left.key.localeCompare(right.key))) {
      const chunk = await uploadStore.get(entry.key, { type: "arrayBuffer" });
      if (chunk) chunkBuffers.push(Buffer.from(chunk));
    }
    if (!chunkBuffers.length) return error("PDF 源文件不存在", 404);

    const combined = Buffer.concat(chunkBuffers);
    bytes = combined.buffer.slice(
      combined.byteOffset,
      combined.byteOffset + combined.byteLength,
    ) as ArrayBuffer;
    await originalStore.set(originalKey, bytes, {
      metadata: { contentType: "application/pdf", fileName: document.file_name },
    });
  }

  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(document.file_name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const config: Config = {
  path: "/api/admin/documents/:id/file",
  method: "GET",
};
