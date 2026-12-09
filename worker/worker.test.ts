// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./index";
import type { WorkerEnv } from "./lib/types";

function createSqliteD1(migrationSql: string): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec(migrationSql);

  const makeStatement = (sql: string, bound: unknown[] = []) => {
    const normalizedBound = bound.map((value) =>
      value === undefined ? null : (value as string | number | Uint8Array | null),
    );
    return {
      bind: (...params: unknown[]) => makeStatement(sql, params),
      first: async <T = Record<string, unknown>>(col?: string): Promise<T | null> => {
        const stmt = db.prepare(sql);
        const row = stmt.get(...(normalizedBound as never[])) as
          | Record<string, unknown>
          | undefined;
        if (!row) return null;
        if (col) return (row[col] as T) ?? null;
        return row as T;
      },
      all: async <T = Record<string, unknown>>(): Promise<D1Result<T>> => {
        const stmt = db.prepare(sql);
        const results = stmt.all(...(normalizedBound as never[])) as T[];
        return {
          results,
          success: true,
          meta: {} as D1Result<T>["meta"],
        };
      },
      run: async (): Promise<D1Result<unknown>> => {
        const stmt = db.prepare(sql);
        stmt.run(...(normalizedBound as never[]));
        return {
          results: [],
          success: true,
          meta: {} as D1Result<unknown>["meta"],
        };
      },
      raw: async () => [],
    };
  };

  return {
    prepare: (sql: string) => makeStatement(sql) as unknown as D1PreparedStatement,
    batch: async () => [],
    exec: async (sql: string) => {
      db.exec(sql);
      return { count: 0, duration: 0 };
    },
    dump: async () => new ArrayBuffer(0),
    withSession: () => {
      throw new Error("not implemented");
    },
  } as unknown as D1Database;
}

function createMemoryR2(): {
  bucket: R2Bucket;
  store: Map<string, { body: Uint8Array; contentType: string }>;
} {
  const store = new Map<string, { body: Uint8Array; contentType: string }>();

  const bucket = {
    put: async (
      key: string,
      value: string | ArrayBuffer | ArrayBufferView | ReadableStream,
      opts?: { httpMetadata?: { contentType?: string } },
    ) => {
      let bytes: Uint8Array;
      if (typeof value === "string") {
        bytes = new TextEncoder().encode(value);
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else if (ArrayBuffer.isView(value)) {
        bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      } else {
        bytes = new Uint8Array(await new Response(value).arrayBuffer());
      }
      store.set(key, {
        body: bytes,
        contentType: opts?.httpMetadata?.contentType ?? "application/octet-stream",
      });
      return null as unknown as R2Object;
    },
    get: async (key: string) => {
      const entry = store.get(key);
      if (!entry) return null;
      return {
        key,
        httpEtag: `"etag-${entry.body.byteLength}"`,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(entry.body);
            controller.close();
          },
        }),
        arrayBuffer: async () => entry.body.slice().buffer,
        text: async () => new TextDecoder().decode(entry.body),
        json: async <T>() => JSON.parse(new TextDecoder().decode(entry.body)) as T,
        writeHttpMetadata: (headers: Headers) => {
          headers.set("Content-Type", entry.contentType);
        },
      } as unknown as R2ObjectBody;
    },
    delete: async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        store.delete(k);
      }
    },
    list: async (opts?: { prefix?: string }) => {
      const prefix = opts?.prefix ?? "";
      const objects = [...store.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((key) => ({ key }));
      return { objects, truncated: false } as unknown as R2Objects;
    },
  } as unknown as R2Bucket;

  return { bucket, store };
}

function extractCookie(setCookie: string | null): string {
  if (!setCookie) return "";
  return setCookie.split(";")[0];
}

describe("Cloudflare Worker V2 API 集成测试", () => {
  const migrationSql = readFileSync(
    join(process.cwd(), "migrations", "0001_v2_initial.sql"),
    "utf8",
  );
  let env: WorkerEnv;
  let r2Store: Map<string, { body: Uint8Array; contentType: string }>;
  let aiRunMock: ReturnType<typeof vi.fn>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    const r2 = createMemoryR2();
    r2Store = r2.store;
    aiRunMock = vi.fn().mockResolvedValue({
      response: JSON.stringify({
        pageKind: "look",
        looks: [{ productCodes: ["G61XM0077R"], box: { x: 0.1, y: 0.1, width: 0.4, height: 0.8 } }],
        products: [],
      }),
    });
    env = {
      DB: createSqliteD1(migrationSql),
      MEDIA_BUCKET: r2.bucket,
      AI: { run: aiRunMock } as unknown as Ai,
      ASSETS: {
        fetch: async () =>
          new Response("<!doctype html><html><head><title>App</title></head><body></body></html>", {
            headers: { "Content-Type": "text/html" },
          }),
      } as unknown as Fetcher,
      ADMIN_EMAIL: "admin@lookbook.test",
      ADMIN_PASSWORD: "initial-password-123",
      AI_SECRET_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    };
    app = createApp();
  });

  async function loginAsAdmin(userAgent: string) {
    const res = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://lookbook.workers.dev",
          "User-Agent": userAgent,
        },
        body: JSON.stringify({
          email: "admin@lookbook.test",
          password: "initial-password-123",
        }),
      }),
      env,
    );
    expect(res.status).toBe(200);
    return extractCookie(res.headers.get("Set-Cookie"));
  }

  it("支持手机与电脑多设备并发登录、独立吊销、改密与防爆破限流", async () => {
    const cookieA = await loginAsAdmin("Desktop-Chrome");
    const cookieB = await loginAsAdmin("Mobile-Safari");
    expect(cookieA).toContain("lb_admin_session=");
    expect(cookieB).toContain("lb_admin_session=");
    expect(cookieA).not.toBe(cookieB);

    const meA = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/auth/me", {
        headers: { Cookie: cookieA },
      }),
      env,
    );
    const meB = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/auth/me", {
        headers: { Cookie: cookieB },
      }),
      env,
    );
    expect(meA.status).toBe(200);
    expect(meB.status).toBe(200);
    const dataB = (await meB.json()) as { user: { sessionId: string } };

    const revokeRes = await app.fetch(
      new Request(
        `https://lookbook.workers.dev/api/admin/auth/sessions/${dataB.user.sessionId}`,
        {
          method: "DELETE",
          headers: {
            Cookie: cookieA,
            Origin: "https://lookbook.workers.dev",
          },
        },
      ),
      env,
    );
    expect(revokeRes.status).toBe(200);

    const afterB = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/auth/me", {
        headers: { Cookie: cookieB },
      }),
      env,
    );
    const afterA = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/auth/me", {
        headers: { Cookie: cookieA },
      }),
      env,
    );
    expect(afterB.status).toBe(401);
    expect(afterA.status).toBe(200);

    const changeRes = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/auth/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieA,
          Origin: "https://lookbook.workers.dev",
        },
        body: JSON.stringify({
          currentPassword: "initial-password-123",
          newPassword: "updated-password-456",
        }),
      }),
      env,
    );
    expect(changeRes.status).toBe(200);

    for (let i = 0; i < 10; i += 1) {
      const failRes = await app.fetch(
        new Request("https://lookbook.workers.dev/api/admin/auth/login", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://lookbook.workers.dev",
          },
          body: JSON.stringify({
            email: "admin@lookbook.test",
            password: "wrong-password",
          }),
        }),
        env,
      );
      expect(failRes.status).toBe(401);
    }
    const blockedRes = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://lookbook.workers.dev",
        },
        body: JSON.stringify({
          email: "admin@lookbook.test",
          password: "updated-password-456",
        }),
      }),
      env,
    );
    expect(blockedRes.status).toBe(429);
  });

  it("支持导入入库、手改关联与换图、发布快照与 Workers AI 免费视觉兜底", async () => {
    const cookie = await loginAsAdmin("Desktop-Admin");
    const authHeaders = {
      Cookie: cookie,
      Origin: "https://lookbook.workers.dev",
    };

    const dirRes = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/directories", {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "拉素 2026 秋",
          brand: "LASU",
          season: "2026-AUTUMN",
          description: "秋季画册",
        }),
      }),
      env,
    );
    expect(dirRes.status).toBe(201);
    const directory = (await dirRes.json()) as { id: string; shareSlug: string };

    const initRes = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/uploads/init", {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          directoryId: directory.id,
          fileName: "lasu.pdf",
          size: 12,
          type: "application/pdf",
          totalChunks: 1,
        }),
      }),
      env,
    );
    const { uploadId } = (await initRes.json()) as { uploadId: string };
    await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/uploads/${uploadId}/chunks/0`, {
        method: "PUT",
        headers: authHeaders,
        body: new Uint8Array([1, 2, 3, 4]),
      }),
      env,
    );
    const completeRes = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/uploads/${uploadId}/complete`, {
        method: "POST",
        headers: authHeaders,
      }),
      env,
    );
    const { sourceDocumentId, jobId } = (await completeRes.json()) as {
      sourceDocumentId: string;
      jobId: string;
    };

    const putAsset = await app.fetch(
      new Request(
        "https://lookbook.workers.dev/api/admin/assets/products/job1/1LCJHH6087.webp",
        {
          method: "PUT",
          headers: { ...authHeaders, "Content-Type": "image/webp" },
          body: new Uint8Array([9, 8, 7]),
        },
      ),
      env,
    );
    expect(putAsset.status).toBe(200);

    await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/imports/start", {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          directoryId: directory.id,
          sourceDocumentId,
          totalPages: 1,
        }),
      }),
      env,
    );

    const pageRes = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/imports/${jobId}/pages/1`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          looks: [
            {
              collectionName: "秋季",
              imageKey: "looks/job1/p1-0.webp",
              productCodes: ["1LCJHH6087"],
              matchSource: "spatial",
              sortOrder: 0,
            },
          ],
          products: [
            {
              code: "1LCJHH6087",
              name: "外套",
              priceCents: 59900,
              fabric: "TR混纺",
              description: "H版背心马甲",
              imageKey: "products/job1/1LCJHH6087.webp",
              colors: [
                { name: "高雅黑", swatchKey: "swatches/job1/1LCJHH6087-0.webp" },
              ],
            },
          ],
        }),
      }),
      env,
    );
    expect(pageRes.status).toBe(200);

    const finRes = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/imports/${jobId}/finalize`, {
        method: "POST",
        headers: authHeaders,
      }),
      env,
    );
    expect(finRes.status).toBe(200);

    const reviewRes = await app.fetch(
      new Request(
        `https://lookbook.workers.dev/api/admin/directories/${directory.id}/review`,
        { headers: { Cookie: cookie } },
      ),
      env,
    );
    const reviewData = (await reviewRes.json()) as {
      looks: Array<{ id: string }>;
      products: Array<{ id: string; colors: Array<{ id: string; name: string; swatchUrl: string }> }>;
    };
    const productId = reviewData.products[0].id;
    const lookId = reviewData.looks[0].id;

    const swatchUploadRes = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/products/${productId}/swatch`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "image/png" },
        body: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      }),
      env,
    );
    expect(swatchUploadRes.status).toBe(200);
    const swatchUploaded = (await swatchUploadRes.json()) as {
      swatchKey: string;
      swatchUrl: string;
    };
    expect(swatchUploaded.swatchKey).toMatch(/^swatches\/manual\/1LCJHH6087-/);
    expect(r2Store.has(`media/${swatchUploaded.swatchKey}`)).toBe(true);

    const existingColorId = reviewData.products[0].colors[0].id;
    const patchColorsRes = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/products/${productId}`, {
        method: "PATCH",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          colors: [
            { id: existingColorId, name: "极夜黑" },
            { name: "牛仔蓝", swatchKey: swatchUploaded.swatchKey },
          ],
        }),
      }),
      env,
    );
    expect(patchColorsRes.status).toBe(200);
    const patchedProduct = (await patchColorsRes.json()) as {
      colors: Array<{ id: string; name: string; swatchUrl: string }>;
    };
    expect(patchedProduct.colors.map((c) => c.name)).toEqual(["极夜黑", "牛仔蓝"]);

    const reviewAfterColorPatch = await app.fetch(
      new Request(
        `https://lookbook.workers.dev/api/admin/directories/${directory.id}/review`,
        { headers: { Cookie: cookie } },
      ),
      env,
    );
    const reviewAfterJson = (await reviewAfterColorPatch.json()) as {
      products: Array<{ id: string; colors: Array<{ name: string; swatchUrl: string }> }>;
    };
    expect(reviewAfterJson.products[0].colors).toEqual([
      {
        id: expect.any(String),
        name: "极夜黑",
        swatchUrl: "/media/swatches/job1/1LCJHH6087-0.webp",
      },
      {
        id: expect.any(String),
        name: "牛仔蓝",
        swatchUrl: swatchUploaded.swatchUrl,
      },
    ]);

    const replaceImgRes = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/products/${productId}/image`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "image/webp" },
        body: new Uint8Array([11, 22, 33, 44]),
      }),
      env,
    );
    expect(replaceImgRes.status).toBe(200);
    expect(r2Store.has("media/products/job1/1LCJHH6087.webp")).toBe(false);

    const editLookRes = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/looks/${lookId}`, {
        method: "PATCH",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ productCodes: ["1LCJHH6087"] }),
      }),
      env,
    );
    expect(editLookRes.status).toBe(200);

    const logoUploadRes = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/directories/${directory.id}/logo`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "image/png" },
        body: new Uint8Array([137, 80, 78, 71]),
      }),
      env,
    );
    expect(logoUploadRes.status).toBe(200);
    const logoDirJson = (await logoUploadRes.json()) as {
      logoUrl?: string;
      coverImageUrl?: string;
      reviewIssueCount?: number;
    };
    expect(logoDirJson.logoUrl).toMatch(/^\/media\/logos\//);
    expect(logoDirJson.coverImageUrl).toBe("/media/looks/job1/p1-0.webp");
    expect(typeof logoDirJson.reviewIssueCount).toBe("number");

    const pubRes = await app.fetch(
      new Request(
        `https://lookbook.workers.dev/api/admin/directories/${directory.id}/publish`,
        { method: "POST", headers: authHeaders },
      ),
      env,
    );
    expect(pubRes.status).toBe(200);

    const snapRes = await app.fetch(
      new Request(
        `https://lookbook.workers.dev/api/public/sites/${directory.shareSlug}/snapshot`,
      ),
      env,
    );
    expect(snapRes.status).toBe(200);
    const snapJson = (await snapRes.json()) as {
      logoUrl?: string;
      products: Array<{ imageUrl: string }>;
    };
    expect(snapJson.logoUrl).toBe(logoDirJson.logoUrl);

    const logoDeleteRes = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/directories/${directory.id}/logo`, {
        method: "DELETE",
        headers: authHeaders,
      }),
      env,
    );
    expect(logoDeleteRes.status).toBe(200);
    const deletedLogoJson = (await logoDeleteRes.json()) as { logoUrl?: string };
    expect(deletedLogoJson.logoUrl).toBeUndefined();

    const mediaRes = await app.fetch(
      new Request(`https://lookbook.workers.dev${snapJson.products[0].imageUrl}`),
      env,
    );
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get("Cache-Control")).toContain("immutable");

    const aiRes = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/ai/analyze-page", {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: "UklGRgAAAABXRUJQVlA4",
          pageNumber: 1,
          knownCodes: ["G61XM0077R"],
        }),
      }),
      env,
    );
    expect(aiRes.status).toBe(200);
    const aiJson = (await aiRes.json()) as { ok: boolean; provider: string; looks: unknown[] };
    expect(aiJson.ok).toBe(true);
    expect(aiJson.provider).toBe("workers-ai");
    expect(aiJson.looks).toHaveLength(1);
    expect(aiRunMock).toHaveBeenCalledTimes(1);

    // Deleting the last PDF in a directory should also clear products, colors, and R2 product/swatch media
    const deleteDocRes = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/documents/${sourceDocumentId}`, {
        method: "DELETE",
        headers: authHeaders,
      }),
      env,
    );
    expect(deleteDocRes.status).toBe(200);
    const deleteDocJson = (await deleteDocRes.json()) as {
      deleted: boolean;
      remainingDocuments: number;
    };
    expect(deleteDocJson.deleted).toBe(true);
    expect(deleteDocJson.remainingDocuments).toBe(0);
    expect(r2Store.has(`media/${swatchUploaded.swatchKey}`)).toBe(false);

    const reviewAfterDelete = await app.fetch(
      new Request(
        `https://lookbook.workers.dev/api/admin/directories/${directory.id}/review`,
        { headers: { Cookie: cookie } },
      ),
      env,
    );
    expect(reviewAfterDelete.status).toBe(200);
    const reviewAfterDeleteJson = (await reviewAfterDelete.json()) as {
      looks: unknown[];
      products: unknown[];
    };
    expect(reviewAfterDeleteJson.looks).toHaveLength(0);
    expect(reviewAfterDeleteJson.products).toHaveLength(0);

    // Directory can be created with only a name (brand & season optional)
    const minimalDirResponse = await app.fetch(
      new Request("https://lookbook.workers.dev/api/admin/directories", {
        method: "POST",
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "第三个仅填名称的目录" }),
      }),
      env,
    );
    expect(minimalDirResponse.status).toBe(201);
    const minimalDir = (await minimalDirResponse.json()) as { id: string; name: string };
    expect(minimalDir.name).toBe("第三个仅填名称的目录");

    // Create a manual look on the directory, replace its image, then delete it
    const lookForm = new FormData();
    lookForm.append("image", new File([new Uint8Array([1, 2, 3, 4])], "look.webp", { type: "image/webp" }));
    lookForm.append("collectionName", "手动冬季主推");
    lookForm.append("productCodes", JSON.stringify(["Y59AN7037", "Y59BM7191"]));
    const createLookResponse = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/directories/${minimalDir.id}/looks`, {
        method: "POST",
        headers: { Cookie: cookie },
        body: lookForm,
      }),
      env,
    );
    expect(createLookResponse.status).toBe(201);
    const createdLook = (await createLookResponse.json()) as {
      id: string;
      imageUrl: string;
      productCodes: string[];
    };
    expect(createdLook.productCodes).toEqual(["Y59AN7037", "Y59BM7191"]);

    const replaceLookImgResponse = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/looks/${createdLook.id}/image`, {
        method: "POST",
        headers: {
          Cookie: cookie,
          "Content-Type": "image/webp",
        },
        body: new Uint8Array([9, 8, 7, 6]),
      }),
      env,
    );
    expect(replaceLookImgResponse.status).toBe(200);
    const replacedLookImg = (await replaceLookImgResponse.json()) as { imageUrl: string };
    expect(replacedLookImg.imageUrl).not.toBe(createdLook.imageUrl);

    const deleteLookResponse = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/looks/${createdLook.id}`, {
        method: "DELETE",
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(deleteLookResponse.status).toBe(200);

    const minimalReview = await app.fetch(
      new Request(`https://lookbook.workers.dev/api/admin/directories/${minimalDir.id}/review`, {
        headers: { Cookie: cookie },
      }),
      env,
    );
    const minimalReviewJson = (await minimalReview.json()) as { looks: unknown[] };
    expect(minimalReviewJson.looks).toHaveLength(0);
  });
});
