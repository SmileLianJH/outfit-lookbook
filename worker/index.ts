import { Hono } from "hono";
import type { WorkerEnv } from "./lib/types";
import { aiProviderRoutes } from "./routes/ai-providers";
import { authRoutes } from "./routes/auth";
import { directoryRoutes } from "./routes/directories";
import { ingestRoutes } from "./routes/ingest";
import { publicRoutes } from "./routes/public";
import { reviewRoutes } from "./routes/review";
import { uploadRoutes } from "./routes/uploads";

export function createApp() {
  const app = new Hono<{ Bindings: WorkerEnv }>();

  app.use("*", async (c, next) => {
    const startedAt = Date.now();
    await next();
    const headers = new Headers(c.res.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("X-Frame-Options", "DENY");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=()",
    );
    const nullBodyStatus =
      c.res.status === 204 || c.res.status === 205 || c.res.status === 304;
    c.res = new Response(nullBodyStatus ? null : c.res.body, {
      status: c.res.status,
      statusText: c.res.statusText,
      headers,
    });
    console.log(
      JSON.stringify({
        message: "http request",
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs: Date.now() - startedAt,
      }),
    );
  });

  app.onError((err, c) => {
    console.error(
      JSON.stringify({
        message: "worker unhandled error",
        path: c.req.path,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return c.json(
      { error: err instanceof Error ? err.message : "服务内部错误" },
      500,
    );
  });

  app.route("/api/admin/auth", authRoutes);
  app.route("/api/admin/directories", directoryRoutes);
  app.route("/api/admin/ai/providers", aiProviderRoutes);
  app.route("/api/admin", uploadRoutes);
  app.route("/api/admin", ingestRoutes);
  app.route("/api/admin", reviewRoutes);
  app.route("/", publicRoutes);

  app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

  return app;
}

const app = createApp();

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<WorkerEnv>;
