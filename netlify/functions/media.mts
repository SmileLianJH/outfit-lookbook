import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";

export default async function handler(request: Request, context: Context) {
  const pathname = new URL(request.url).pathname;
  const assetId = decodeURIComponent(pathname.slice("/media/".length));
  if (!assetId || assetId.includes("..")) return new Response("Not found", { status: 404 });
  const store = getStore("site-media");
  const entry = await store.getWithMetadata(assetId, { type: "arrayBuffer" });
  if (!entry) return new Response("Not found", { status: 404 });
  const contentType = String(entry.metadata?.contentType ?? "application/octet-stream");
  return new Response(entry.data, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const config: Config = {
  path: "/media/*",
  method: "GET",
};
