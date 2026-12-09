// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../worker/index";
import type { WorkerEnv } from "../worker/lib/types";
import { createFsR2Bucket } from "./fs-r2";
import { createNodeSqliteD1 } from "./sqlite-d1";
import { createStaticAssetsFetcher } from "./static-assets";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Node 服务器 SQLite + 本地文件 R2 适配层", () => {
  it("支持自动迁移、HTTP 登录 Cookie、创建目录、穿搭主图持久化与 SPA 回落", async () => {
    const workDir = mkdtempSync(join(tmpdir(), "lookbook-node-test-"));
    tempDirs.push(workDir);

    const distDir = join(workDir, "dist");
    const dbPath = join(workDir, "data", "lookbook.db");
    const mediaDir = join(workDir, "data", "media");

    const sqlite = createNodeSqliteD1(dbPath, resolve(process.cwd(), "migrations"));
    const bucket = createFsR2Bucket(mediaDir);

    // Prepare minimal dist/index.html for static asset fallback test
    const fs = await import("node:fs");
    fs.mkdirSync(distDir, { recursive: true });
    writeFileSync(join(distDir, "index.html"), "<!doctype html><div id='root'></div>", "utf8");
    const assets = createStaticAssetsFetcher(distDir);

    const env = {
      DB: sqlite.db,
      MEDIA_BUCKET: bucket,
      ASSETS: assets,
      ADMIN_EMAIL: "admin@local.test",
      ADMIN_PASSWORD: "StrongPassword123!",
      SESSION_SECRET: "a".repeat(64),
      AI_SECRET_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    } as unknown as WorkerEnv;

    const app = createApp();

    // 1. Login over plain HTTP (IP mode before ICP filing) -> Set-Cookie must NOT require Secure
    const loginRes = await app.fetch(
      new Request("http://120.55.1.1/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@local.test",
          password: "StrongPassword123!",
        }),
      }),
      env,
    );
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toContain("lb_admin_session=");
    expect(setCookie).not.toContain("Secure");
    const cookie = setCookie.split(";")[0];

    // 2. Create directory and a manual look persisted on disk
    const dirRes = await app.fetch(
      new Request("http://120.55.1.1/api/admin/directories", {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "腾讯云测试目录" }),
      }),
      env,
    );
    expect(dirRes.status).toBe(201);
    const dir = (await dirRes.json()) as { id: string };

    const form = new FormData();
    form.append("image", new File([new Uint8Array([10, 20, 30, 40])], "look.webp", { type: "image/webp" }));
    form.append("productCodes", JSON.stringify(["A66BM8005"]));
    const lookRes = await app.fetch(
      new Request(`http://120.55.1.1/api/admin/directories/${dir.id}/looks`, {
        method: "POST",
        headers: { Cookie: cookie },
        body: form,
      }),
      env,
    );
    expect(lookRes.status).toBe(201);
    const createdLook = (await lookRes.json()) as { id: string; imageUrl: string };

    // 3. Fetch the saved look image back through /media/*
    const mediaRes = await app.fetch(
      new Request(`http://120.55.1.1${createdLook.imageUrl}`),
      env,
    );
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get("Content-Type")).toContain("image/webp");
    expect(new Uint8Array(await mediaRes.arrayBuffer())).toEqual(new Uint8Array([10, 20, 30, 40]));

    // 4. SPA route falls back to dist/index.html
    const spaRes = await app.fetch(new Request("http://120.55.1.1/admin/login"), env);
    expect(spaRes.status).toBe(200);
    expect(await spaRes.text()).toContain("<div id='root'>");

    sqlite.close();
  });
});
