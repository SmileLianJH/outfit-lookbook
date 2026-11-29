import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { error } from "../lib/http";

export default async function handler(_request: Request, context: Context) {
  const slug = context.params.slug;
  if (!slug) return error("缺少分享链接");
  const store = getStore("published");
  const entry = await store.getWithMetadata(`sites/${slug}/current.json`, {
    type: "text",
    consistency: "strong",
  });
  if (!entry) return error("分享链接不存在或已失效", 404);
  try {
    const parsed = JSON.parse(entry.data) as { revoked?: boolean };
    if (parsed.revoked) return error("分享链接已失效", 404);
  } catch {
    return error("分享快照损坏", 500);
  }

  return new Response(entry.data, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=30, stale-while-revalidate=300",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      ETag: entry.etag,
    },
  });
}

export const config: Config = {
  path: "/api/public/sites/:slug/snapshot",
  method: "GET",
};
