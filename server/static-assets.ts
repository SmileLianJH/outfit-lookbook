import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
};

export function createStaticAssetsFetcher(distDir: string): Fetcher {
  const root = resolve(distDir);
  const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`;

  async function serveFile(filePath: string, method: string): Promise<Response | null> {
    if (filePath !== root && !filePath.startsWith(rootPrefix)) return null;
    try {
      const info = await stat(filePath);
      if (!info.isFile()) return null;
      const ext = extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
      const isImmutable = filePath.includes(`${sep}assets${sep}`);
      const headers = new Headers({
        "Content-Type": contentType,
        "Content-Length": String(info.size),
        "Cache-Control": isImmutable
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      });
      if (method === "HEAD") {
        return new Response(null, { status: 200, headers });
      }
      const body = await readFile(filePath);
      return new Response(new Uint8Array(body), { status: 200, headers });
    } catch {
      return null;
    }
  }

  return {
    fetch: async (input: RequestInfo | URL) => {
      const req = input instanceof Request ? input : new Request(input);
      if (req.method !== "GET" && req.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const url = new URL(req.url);
      const decodedPath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
      if (decodedPath) {
        const direct = await serveFile(resolve(root, decodedPath), req.method);
        if (direct) return direct;
      }
      const indexResponse = await serveFile(resolve(root, "index.html"), req.method);
      return indexResponse ?? new Response("Not Found", { status: 404 });
    },
  } as unknown as Fetcher;
}
