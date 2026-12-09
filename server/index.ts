import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { createApp } from "../worker/index";
import type { WorkerEnv } from "../worker/lib/types";
import { createFsR2Bucket } from "./fs-r2";
import { createNodeSqliteD1 } from "./sqlite-d1";
import { createStaticAssetsFetcher } from "./static-assets";

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "0.0.0.0";
const DATA_DIR = resolve(process.env.DATA_DIR ?? "./data");
const DIST_DIR = resolve(process.env.DIST_DIR ?? "./dist");
const MIGRATIONS_DIR = resolve(process.env.MIGRATIONS_DIR ?? "./migrations");

const sqliteHandle = createNodeSqliteD1(resolve(DATA_DIR, "lookbook.db"), MIGRATIONS_DIR);
const mediaBucket = createFsR2Bucket(resolve(DATA_DIR, "media"));
const staticAssets = createStaticAssetsFetcher(DIST_DIR);

const env = {
  DB: sqliteHandle.db,
  MEDIA_BUCKET: mediaBucket,
  ASSETS: staticAssets,
  ADMIN_EMAIL: process.env.ADMIN_EMAIL,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  ADMIN_FORCE_RESET: process.env.ADMIN_FORCE_RESET,
  SESSION_SECRET: process.env.SESSION_SECRET,
  AI_SECRET_ENCRYPTION_KEY: process.env.AI_SECRET_ENCRYPTION_KEY,
} as unknown as WorkerEnv;

const app = createApp();

function buildWebRequest(req: IncomingMessage): Request {
  const protoHeader = req.headers["x-forwarded-proto"];
  const proto =
    typeof protoHeader === "string"
      ? protoHeader.split(",")[0].trim()
      : "http";
  const host = req.headers["x-forwarded-host"] ?? req.headers.host ?? `127.0.0.1:${PORT}`;
  const hostStr = Array.isArray(host) ? host[0] : host;
  const url = `${proto}://${hostStr}${req.url ?? "/"}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }

  const rawMethod = (req.method ?? "GET").toUpperCase();
  const overrideHeader = req.headers["x-http-method-override"];
  const override = (Array.isArray(overrideHeader) ? overrideHeader[0] : overrideHeader ?? "")
    .trim()
    .toUpperCase();
  const method =
    rawMethod === "POST" && (override === "PATCH" || override === "DELETE" || override === "PUT")
      ? override
      : rawMethod;
  const hasBody = rawMethod !== "GET" && rawMethod !== "HEAD";
  return new Request(url, {
    method,
    headers,
    ...(hasBody
      ? {
          body: Readable.toWeb(req) as unknown as BodyInit,
          duplex: "half",
        }
      : {}),
  } as RequestInit);
}

async function writeWebResponse(res: ServerResponse, webRes: Response): Promise<void> {
  res.statusCode = webRes.status;
  res.statusMessage = webRes.statusText;
  const setCookies =
    typeof webRes.headers.getSetCookie === "function" ? webRes.headers.getSetCookie() : [];
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return;
    res.setHeader(key, value);
  });
  if (setCookies.length > 0) {
    res.setHeader("Set-Cookie", setCookies);
  }
  if (!webRes.body) {
    res.end();
    return;
  }
  const reader = webRes.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) res.write(value);
    }
  } finally {
    reader.releaseLock();
    res.end();
  }
}

const server = createServer(async (req, res) => {
  try {
    if (req.url === "/healthz") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    const webRequest = buildWebRequest(req);
    const webResponse = await app.fetch(webRequest, env);
    await writeWebResponse(res, webResponse);
  } catch (error) {
    console.error("[node-server] unhandled error:", error);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "服务内部错误" }));
    } else {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(
    JSON.stringify({
      message: "lookbook node server started",
      host: HOST,
      port: PORT,
      dataDir: DATA_DIR,
      distDir: DIST_DIR,
    }),
  );
});

function shutdown(signal: string) {
  console.log(`[node-server] received ${signal}, shutting down...`);
  server.close(() => {
    sqliteHandle.close();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
