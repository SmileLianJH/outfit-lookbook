import { Hono } from "hono";
import type { PublishedSnapshot } from "../../src/domain/types";
import type { WorkerEnv } from "../lib/types";

export const publicRoutes = new Hono<{ Bindings: WorkerEnv }>();

publicRoutes.get("/api/public/sites/:slug/snapshot", async (c) => {
  const slug = c.req.param("slug");
  const obj = await c.env.MEDIA_BUCKET.get(`published/sites/${slug}/current.json`);
  if (!obj) {
    return c.json({ error: "未找到已发布的穿搭手册" }, 404);
  }
  return new Response(obj.body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300",
    },
  });
});

publicRoutes.get("/media/*", async (c) => {
  const rawPath = c.req.path.replace(/^\/media\//, "");
  const cleanKey = decodeURIComponent(rawPath).replace(/^\/+/, "");
  if (!cleanKey || cleanKey.includes("..")) {
    return c.text("Not Found", 404);
  }

  let obj = await c.env.MEDIA_BUCKET.get(`media/${cleanKey}`);
  if (!obj) {
    obj = await c.env.MEDIA_BUCKET.get(cleanKey);
  }
  if (!obj) return c.text("Not Found", 404);

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  if (!headers.get("Content-Type")) {
    headers.set(
      "Content-Type",
      cleanKey.endsWith(".png") ? "image/png" : "image/webp",
    );
  }
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  if (obj.httpEtag) headers.set("ETag", obj.httpEtag);

  return new Response(obj.body, { headers });
});

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

publicRoutes.get("/s/:slug/*", async (c) => {
  return serveShareHtmlWithOg(c.req.raw, c.env, c.req.param("slug"));
});

publicRoutes.get("/s/:slug", async (c) => {
  return serveShareHtmlWithOg(c.req.raw, c.env, c.req.param("slug"));
});

async function serveShareHtmlWithOg(
  request: Request,
  env: WorkerEnv,
  slug: string,
): Promise<Response> {
  const assetResponse = await env.ASSETS.fetch(request);
  const contentType = assetResponse.headers.get("Content-Type") ?? "";
  if (!contentType.includes("text/html")) return assetResponse;

  const obj = await env.MEDIA_BUCKET.get(`published/sites/${slug}/current.json`);
  if (!obj) return assetResponse;

  try {
    const snapshot = (await obj.json()) as PublishedSnapshot;
    const html = await assetResponse.text();
    const title = escapeHtml(`${snapshot.brand} ${snapshot.season} · 穿搭选购手册`);
    const desc = escapeHtml(
      snapshot.description || `精选 ${snapshot.looks.length} 套穿搭、${snapshot.products.length} 件单品`,
    );
    const firstImage = snapshot.looks[0]?.imageUrl
      ? new URL(snapshot.looks[0].imageUrl, request.url).href
      : "";
    const metaTags = [
      `<title>${title}</title>`,
      `<meta property="og:title" content="${title}" />`,
      `<meta property="og:description" content="${desc}" />`,
      firstImage ? `<meta property="og:image" content="${escapeHtml(firstImage)}" />` : "",
    ]
      .filter(Boolean)
      .join("\n    ");

    const updatedHtml = html.replace(/<title>[\s\S]*?<\/title>/i, metaTags);
    const headers = new Headers(assetResponse.headers);
    headers.delete("Content-Length");
    return new Response(updatedHtml, { status: assetResponse.status, headers });
  } catch {
    return assetResponse;
  }
}
