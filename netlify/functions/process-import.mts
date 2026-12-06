import type { Config } from "@netlify/functions";
import { createHash } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { retryDb } from "../lib/db";
import { error, json } from "../lib/http";
import {
  getImportCheckpoint,
  saveImportCheckpoint,
} from "../lib/import-checkpoints.mts";
import {
  getPdfWasmUrl,
  loadPdfRuntime,
  PdfWasmBinaryDataFactory,
} from "../lib/pdf-runtime.mts";
import { decryptProviderKey, type StoredProvider } from "../lib/provider";
import {
  buildLookPanels,
  classifyPdfPage,
  extractProductCodes,
} from "../../src/domain/catalog";
import { extractImagePlacements } from "../../src/domain/pdf-layout";
import { extractProductFromCell } from "../../src/domain/product-extraction";
import {
  lookAssetKey,
  nextLookCheckpoint,
  nextPageCheckpoint,
  shouldSkipLook,
  type ImportCheckpoint,
} from "../../src/server/import-checkpoint";
import {
  isBlobsTokenExpiredError,
  shouldContinueAfterBlobExpiry,
} from "../../src/server/blob-token";
import {
  collectMissingLookProducts,
  shouldRefreshProductAsset,
  shouldUseCatalogAi,
} from "../../src/server/import-review";
import { assertSafeResolvedProviderUrl, secretsEqual } from "../../src/server/security";

type JobRow = {
  id: string;
  directory_id: string;
  source_document_id: string;
  status: string;
  processed_pages: number;
  model_config: unknown;
};
type DocumentRow = {
  id: string;
  file_name: string;
  blob_prefix: string;
  sha256: string | null;
};
type DirectoryRow = { id: string; name: string; status: string; logo_key: string | null };
type IdRow = { id: string };
type LookRow = { id: string };
type ExistingProductRow = {
  id: string;
  source_document_id: string | null;
};
type FinalLookRow = { page_number: number; product_codes: string[] };
type ProductCodeRow = { code: string };

type PdfTextItem = {
  str: string;
  transform: number[];
  width: number;
};

type AiProduct = {
  code: string;
  name?: string;
  price?: number;
  fabric?: string;
  description?: string;
  colors?: { name: string; hex?: string; swatchBox?: Box }[];
  imageBox?: Box;
};
type Box = { x: number; y: number; width: number; height: number };

const DEFAULT_SWATCH_COLORS = ["#cbbba7", "#d7d8d2", "#7a8791", "#4f5a60", "#766653"];

function endpoint(baseUrl: string, path: string) {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

function toArrayBuffer(bytes: Buffer): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function parseJsonObject(value: string): unknown {
  const start = value.indexOf("{");
  const end = value.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("模型没有返回 JSON 对象");
  return JSON.parse(value.slice(start, end + 1));
}

async function runDeepSeekOcr(
  provider: StoredProvider & { apiKey: string },
  bytes: Buffer,
): Promise<string> {
  const form = new FormData();
  form.append("purpose", "text_recognition");
  form.append(
    "file",
    new Blob([toArrayBuffer(bytes)], { type: "image/webp" }),
    "catalog-page.webp",
  );
  const response = await fetch("https://api.deepseek.com/v1/tools/ocr", {
    method: "POST",
    headers: { Authorization: `Bearer ${provider.apiKey}` },
    body: form,
    signal: AbortSignal.timeout(Math.min(provider.timeout_seconds, 180) * 1000),
  });
  if (!response.ok) throw new Error(`DeepSeek OCR 返回 ${response.status}`);
  const result = (await response.json()) as { pages?: { text?: string }[] };
  return result.pages?.map((page) => page.text ?? "").join("\n") ?? "";
}

async function extractCatalogPage(
  provider: StoredProvider & { apiKey: string },
  imageBytes: Buffer,
  expectedCodes: string[],
) {
  let ocrText = "";
  if (provider.ocr_mode === "deepseek") {
    try {
      ocrText = await runDeepSeekOcr(provider, imageBytes);
    } catch (cause) {
      console.warn("DeepSeek OCR 失败，转视觉兜底", cause);
    }
  }

  await assertSafeResolvedProviderUrl(provider.base_url);
  const dataUrl = `data:image/webp;base64,${imageBytes.toString("base64")}`;
  const response = await fetch(endpoint(provider.base_url, "chat/completions"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${provider.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: provider.model,
      response_format: { type: "json_object" },
      temperature: 0,
      max_tokens: 5000,
      messages: [
        {
          role: "system",
          content:
            "你是服装商品目录结构化器。只根据图片和 OCR 文本提取，不编造。输出 JSON 对象。",
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `从商品目录页提取所有商品。必须以这些已知货号为准：${expectedCodes.join(", ")}。
返回 {"products":[{"code":"货号","name":"品类","price":数字人民币,"fabric":"面料","description":"FAB简介","colors":[{"name":"颜色名","hex":"#RRGGBB","swatchBox":{"x":0-1,"y":0-1,"width":0-1,"height":0-1}}],"imageBox":{"x":0,"y":0,"width":0,"height":0}}]}。
imageBox 是该商品主图在整页中的归一化位置。无法确定的字段用空字符串，价格无法确定用 0。
OCR 文本如下：\n${ocrText.slice(0, 24000)}`,
            },
            {
              type: "image_url",
              image_url: { url: dataUrl, detail: "high" },
            },
          ],
        },
      ],
    }),
    redirect: "error",
    signal: AbortSignal.timeout(Math.min(provider.timeout_seconds, 180) * 1000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`视觉模型返回 ${response.status}: ${detail}`);
  }
  const payload = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = payload.choices?.[0]?.message?.content ?? "";
  const parsed = parseJsonObject(content) as { products?: AiProduct[] };
  return parsed.products ?? [];
}

async function extractLogoBox(
  provider: StoredProvider & { apiKey: string },
  imageBytes: Buffer,
): Promise<Box | null> {
  await assertSafeResolvedProviderUrl(provider.base_url);
  const dataUrl = `data:image/webp;base64,${imageBytes.toString("base64")}`;
  const response = await fetch(endpoint(provider.base_url, "chat/completions"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${provider.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: provider.model,
      response_format: { type: "json_object" },
      temperature: 0,
      max_tokens: 300,
      messages: [
        {
          role: "system",
          content: "你负责识别品牌手册封面中的品牌 Logo。只返回 JSON，不要解释。",
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text:
                '找到封面中最主要的品牌 Logo，忽略模特、二维码、页码和说明文字。' +
                '返回 {"logoBox":{"x":0-1,"y":0-1,"width":0-1,"height":0-1}}。',
            },
            { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
          ],
        },
      ],
    }),
    redirect: "error",
    signal: AbortSignal.timeout(Math.min(provider.timeout_seconds, 90) * 1000),
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  try {
    const parsed = parseJsonObject(payload.choices?.[0]?.message?.content ?? "") as {
      logoBox?: Box;
    };
    return parsed.logoBox ?? null;
  } catch {
    return null;
  }
}

function cropNormalized(canvas: Canvas, box?: Box) {
  if (!box) return canvas.toBuffer("image/webp", 76);
  const x = Math.max(0, Math.min(1, box.x));
  const y = Math.max(0, Math.min(1, box.y));
  const width = Math.max(0.02, Math.min(1 - x, box.width));
  const height = Math.max(0.02, Math.min(1 - y, box.height));
  const sx = Math.floor(canvas.width * x);
  const sy = Math.floor(canvas.height * y);
  const sw = Math.max(24, Math.floor(canvas.width * width));
  const sh = Math.max(24, Math.floor(canvas.height * height));
  const target = createCanvas(sw, sh);
  target.getContext("2d").drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return target.toBuffer("image/webp", 78);
}

function cropPageBox(
  canvas: Canvas,
  box: Box,
  pageWidth: number,
  pageHeight: number,
) {
  const sx = Math.max(0, Math.floor((box.x / pageWidth) * canvas.width));
  const sy = Math.max(
    0,
    Math.floor(((pageHeight - box.y - box.height) / pageHeight) * canvas.height),
  );
  const sw = Math.max(1, Math.floor((box.width / pageWidth) * canvas.width));
  const sh = Math.max(1, Math.floor((box.height / pageHeight) * canvas.height));
  const target = createCanvas(sw, sh);
  target.getContext("2d").drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return target.toBuffer("image/webp", 80);
}

function hasUsableNormalizedBox(box?: Box): box is Box {
  return Boolean(
    box &&
      Number.isFinite(box.x) &&
      Number.isFinite(box.y) &&
      Number.isFinite(box.width) &&
      Number.isFinite(box.height) &&
      box.width >= 0.02 &&
      box.height >= 0.02,
  );
}

function placeholderProductImage() {
  const canvas = createCanvas(480, 600);
  const context = canvas.getContext("2d");
  context.fillStyle = "#f4f1ec";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "#ded7cc";
  context.lineWidth = 2;
  context.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);
  return canvas.toBuffer("image/webp", 82);
}

function solidSwatch(hex: string) {
  const canvas = createCanvas(96, 96);
  const context = canvas.getContext("2d");
  context.fillStyle = /^#[0-9a-f]{6}$/i.test(hex) ? hex : DEFAULT_SWATCH_COLORS[0];
  context.fillRect(0, 0, 96, 96);
  return canvas.toBuffer("image/webp", 82);
}

async function makeTransparentLogo(bytes: Buffer) {
  const source = await loadImage(toArrayBuffer(bytes));
  const canvas = createCanvas(source.width, source.height);
  const context = canvas.getContext("2d");
  context.drawImage(source, 0, 0);
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  let minX = canvas.width;
  let minY = canvas.height;
  let maxX = 0;
  let maxY = 0;

  for (let index = 0; index < imageData.data.length; index += 4) {
    const red = imageData.data[index];
    const green = imageData.data[index + 1];
    const blue = imageData.data[index + 2];
    const luminance = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
    const alpha = luminance >= 220 ? 0 : Math.min(255, (220 - luminance) * 5);
    imageData.data[index] = 15;
    imageData.data[index + 1] = 16;
    imageData.data[index + 2] = 16;
    imageData.data[index + 3] = alpha;
    if (alpha > 20) {
      const pixel = index / 4;
      const x = pixel % canvas.width;
      const y = Math.floor(pixel / canvas.width);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  context.putImageData(imageData, 0, 0);
  if (minX > maxX || minY > maxY) return canvas.toBuffer("image/png");
  const padding = 3;
  const width = maxX - minX + 1 + padding * 2;
  const height = maxY - minY + 1 + padding * 2;
  const target = createCanvas(width, height);
  target
    .getContext("2d")
    .drawImage(canvas, minX - padding, minY - padding, width, height, 0, 0, width, height);
  return target.toBuffer("image/png");
}

async function storeAsset(
  key: string,
  bytes: Buffer,
  contentType = "image/webp",
) {
  await getStore("site-media").set(key, toArrayBuffer(bytes), { metadata: { contentType } });
}

async function recordIssue(
  jobId: string,
  pageNumber: number,
  message: string,
  productCode?: string,
  field = "",
) {
  await retryDb.sql`
    INSERT INTO review_issues (job_id, page_number, product_code, field, message)
    SELECT ${jobId}, ${pageNumber}, ${productCode ?? null}, ${field}, ${message}
    WHERE NOT EXISTS (
      SELECT 1 FROM review_issues
      WHERE job_id = ${jobId}
        AND page_number = ${pageNumber}
        AND product_code IS NOT DISTINCT FROM ${productCode ?? null}
        AND field = ${field}
        AND message = ${message}
        AND resolved = FALSE
    )
  `;
}

async function getDefaultProvider(
  config: unknown,
): Promise<(StoredProvider & { apiKey: string }) | null> {
  const frozen = config as Partial<StoredProvider>;
  if (frozen?.encrypted_api_key && frozen.base_url) {
    return decryptProviderKey(frozen as StoredProvider);
  }
  const [provider] = await retryDb.sql<StoredProvider>`
    SELECT * FROM ai_providers WHERE enabled = true
    ORDER BY is_default DESC, created_at DESC LIMIT 1
  `;
  if (!provider) return null;
  return decryptProviderKey(provider);
}

export default async function handler(request: Request) {
  const expectedSecret = process.env.INTERNAL_JOB_SECRET;
  const providedSecret = request.headers.get("x-internal-job-secret") ?? "";
  if (!expectedSecret || !secretsEqual(providedSecret, expectedSecret)) {
    return error("Forbidden", 403);
  }
  if (request.method !== "POST") return error("Method not allowed", 405);

  const body = (await request.json()) as {
    jobId?: string;
    startPage?: number;
    startLookIndex?: number;
    blobRestartAttempt?: number;
    refreshAssetsOnly?: boolean;
  };
  if (!body.jobId) return error("缺少 jobId");

  const [job] = await retryDb.sql<JobRow>`SELECT * FROM import_jobs WHERE id = ${body.jobId}`;
  if (!job || !job.source_document_id) return error("导入任务不存在", 404);
  const [document] = await retryDb.sql<DocumentRow>`
    SELECT id, file_name, blob_prefix, sha256 FROM source_documents WHERE id = ${job.source_document_id}
  `;
  const [directory] = await retryDb.sql<DirectoryRow>`
    SELECT id, name, status, logo_key FROM directories WHERE id = ${job.directory_id}
  `;
  if (!document || !directory) return error("源文件或目录不存在", 404);
  const checkpoint = await getImportCheckpoint(document.id);
  const invocationStartedAt = Date.now();
  let resumePage = Math.max(1, body.startPage ?? checkpoint.nextPageNumber);
  let resumeLookIndex = Math.max(0, body.startLookIndex ?? checkpoint.nextLookIndex);
  let processed = Math.max(0, Number(job.processed_pages ?? 0));

  async function continueFrom(
    nextPage: number,
    nextLookIndex: number,
    blobRestartAttempt = 0,
  ) {
    const secret = process.env.INTERNAL_JOB_SECRET;
    if (!secret) throw new Error("服务器尚未配置 INTERNAL_JOB_SECRET");
    await fetch(new URL("/api/internal/process-import", request.url), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Job-Secret": secret,
      },
      body: JSON.stringify({
        jobId: job.id,
        startPage: nextPage,
        startLookIndex: nextLookIndex,
        blobRestartAttempt,
        refreshAssetsOnly: body.refreshAssetsOnly === true,
      }),
    });
    return json({ status: "continuing", processedPages: processed });
  }

  async function persistCheckpoint(nextCheckpoint: ImportCheckpoint) {
    await saveImportCheckpoint(document.id, job.id, nextCheckpoint);
    resumePage = nextCheckpoint.nextPageNumber;
    resumeLookIndex = nextCheckpoint.nextLookIndex;
  }

  await retryDb.sql`
    UPDATE import_jobs SET status = 'processing', started_at = COALESCE(started_at, NOW()),
      updated_at = NOW() WHERE id = ${job.id}
  `;
  await retryDb.sql`
    UPDATE review_issues AS issue
    SET resolved = TRUE
    FROM import_jobs AS old_job
    WHERE issue.job_id = old_job.id
      AND old_job.source_document_id = ${document.id}
      AND old_job.id <> ${job.id}
      AND issue.resolved = FALSE
  `;

  try {
    const uploadStore = getStore("pdf-uploads");
    const { blobs } = await uploadStore.list({ prefix: `${document.blob_prefix}/` });
    const ordered = blobs.sort((a, b) => a.key.localeCompare(b.key));
    const buffers: Buffer[] = [];
    for (const entry of ordered) {
      const bytes = await uploadStore.get(entry.key, { type: "arrayBuffer" });
      if (bytes) buffers.push(Buffer.from(bytes));
    }
    const pdfBytes = Buffer.concat(buffers);
    const hash = createHash("sha256").update(pdfBytes).digest("hex");
    await retryDb.sql`UPDATE source_documents SET sha256 = ${hash} WHERE id = ${document.id}`;

    // 保存一份完整 PDF 供管理员预览，分片仍保留用于失败后重新处理。
    await getStore("pdf-originals").set(
      `documents/${document.id}/original.pdf`,
      toArrayBuffer(pdfBytes),
      { metadata: { contentType: "application/pdf", fileName: document.file_name } },
    );

    const pdfjs = await loadPdfRuntime();
    const pdf = await pdfjs.getDocument({
      data: new Uint8Array(pdfBytes),
      wasmUrl: getPdfWasmUrl(request.url),
      BinaryDataFactory: PdfWasmBinaryDataFactory,
      ...({ disableWorker: true } as object),
    } as never).promise;
    await retryDb.sql`
      UPDATE import_jobs SET total_pages = ${pdf.numPages}, updated_at = NOW()
      WHERE id = ${job.id}
    `;
    await retryDb.sql`
      UPDATE source_documents SET page_count = ${pdf.numPages} WHERE id = ${document.id}
    `;

    const provider = await getDefaultProvider(job.model_config);
    const startPage = resumePage;
    const startLookIndex = resumeLookIndex;
    const pageLimit = Math.max(1, provider?.max_pages ?? 160);
    const endPage = Math.min(pdf.numPages, startPage + pageLimit - 1);
    const batchStartedAt = Date.now();
    const batchBudgetMs = 5 * 60 * 1000;

    const categoryByCode = new Map<string, string>();
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const items = (await page.getTextContent()).items.filter(
        (item) => "str" in item && item.str.trim(),
      ) as PdfTextItem[];
      for (const item of items) {
        const [code] = extractProductCodes(item.str);
        if (!code || categoryByCode.has(code)) continue;
        const candidate = items
          .filter(
            (entry) =>
              extractProductCodes(entry.str).length === 0 &&
              Math.abs(entry.transform[4] - item.transform[4]) < 40 &&
              entry.transform[5] > item.transform[5] + 3 &&
              entry.transform[5] < item.transform[5] + 15,
          )
          .sort(
            (a, b) =>
              Math.abs(a.transform[4] - item.transform[4]) -
              Math.abs(b.transform[4] - item.transform[4]),
          )[0];
        if (candidate) categoryByCode.set(code, candidate.str.trim());
      }
    }

    for (let pageNumber = startPage; pageNumber <= endPage; pageNumber += 1) {
      if (
        pageNumber > startPage &&
        pageNumber <= endPage &&
        Date.now() - batchStartedAt >= batchBudgetMs
      ) {
        return continueFrom(pageNumber, 0);
      }

      const page = await pdf.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const items = textContent.items.filter((item) => "str" in item) as PdfTextItem[];
      const text = items.map((item) => item.str).join(" ");
      const codes = extractProductCodes(text);
      const opList = await page.getOperatorList();
      const opNames = Object.fromEntries(
        Object.entries(pdfjs.OPS).map(([name, value]) => [value, name]),
      ) as Record<number, string>;
      const operations = opList.fnArray.map((fn, index) => ({
        name: opNames[fn] ?? "",
        args: (opList.argsArray[index] ?? []) as unknown[],
      }));
      const allImagePlacements = extractImagePlacements(operations, 5);
      const imagePlacements = extractImagePlacements(operations, 100);
      const productImageCount = imagePlacements.filter(
        (box) => box.width >= 80 && box.width < 175 && box.height >= 90,
      ).length;
      const largeImageCount = imagePlacements.filter((box) => box.width >= 250).length;
      const kind = classifyPdfPage({
        codes,
        largeImageCount,
        productImageCount,
        textCharacters: text.length,
      });

      if (pageNumber === 1 && !directory.logo_key && provider) {
        try {
          const logoViewport = page.getViewport({ scale: 1.8 });
          const logoCanvas = createCanvas(
            Math.round(logoViewport.width),
            Math.round(logoViewport.height),
          );
          await page.render({
            canvasContext: logoCanvas.getContext("2d"),
            viewport: logoViewport,
            canvas: logoCanvas as unknown as never,
          }).promise;
          const logoBox = await extractLogoBox(
            provider,
            logoCanvas.toBuffer("image/webp", 84),
          );
          if (logoBox) {
            const logoKey = `brands/${directory.id}/logo.png`;
            const transparentLogo = await makeTransparentLogo(
              cropNormalized(logoCanvas, logoBox),
            );
            await storeAsset(logoKey, transparentLogo, "image/png");
            await retryDb.sql`
              UPDATE directories SET logo_key = ${logoKey}, updated_at = NOW()
              WHERE id = ${directory.id}
            `;
            directory.logo_key = logoKey;
          }
        } catch (cause) {
          if (isBlobsTokenExpiredError(cause)) throw cause;
          await recordIssue(
            job.id,
            1,
            cause instanceof Error ? `品牌 Logo 提取失败：${cause.message}` : "品牌 Logo 提取失败",
            undefined,
            "logo",
          );
        }
      }

      if (kind !== "look" && kind !== "catalog") {
        processed = pageNumber;
        await retryDb.sql`UPDATE import_jobs SET processed_pages = ${processed} WHERE id = ${job.id}`;
        await persistCheckpoint(nextPageCheckpoint(pageNumber));
        continue;
      }

      const viewport = page.getViewport({ scale: 1.6 });
      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const context = canvas.getContext("2d");
      await page.render({
        canvasContext: context,
        viewport,
        canvas: canvas as unknown as never,
      }).promise;

      if (kind === "look") {
        const pageWidth = page.getViewport({ scale: 1 }).width;
        const pageHeight = page.getViewport({ scale: 1 }).height;
        const positioned = items
          .map((item) => ({
            code: extractProductCodes(item.str)[0],
            x: item.transform[4],
            y: item.transform[5],
          }))
          .filter(
            (item): item is { code: string; x: number; y: number } =>
              Boolean(item.code),
          );
        const panels = buildLookPanels({ codes: positioned, images: imagePlacements });
        for (const [panelIndex, panel] of panels.entries()) {
          if (
            shouldSkipLook(
              pageNumber,
              panelIndex,
              startPage,
              startLookIndex,
            )
          ) {
            continue;
          }
          const panelKeys: string[] = [];
          for (const [photoIndex, box] of panel.images.entries()) {
            const sx = Math.max(0, Math.floor((box.x / pageWidth) * canvas.width));
            const sy = Math.max(
              0,
              Math.floor(
                ((pageHeight - box.y - box.height) / pageHeight) * canvas.height,
              ),
            );
            const sw = Math.max(1, Math.floor((box.width / pageWidth) * canvas.width));
            const sh = Math.max(1, Math.floor((box.height / pageHeight) * canvas.height));
            const photo = createCanvas(sw, sh);
            photo
              .getContext("2d")
              .drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
            const imageKey = lookAssetKey(
              document.id,
              pageNumber,
              panelIndex,
              photoIndex,
            );
            await storeAsset(imageKey, photo.toBuffer("image/webp", 80));
            panelKeys.push(imageKey);
          }
          const imageKey = panelKeys[0];
          const [existing] = await retryDb.sql<LookRow>`
            SELECT id FROM looks
            WHERE source_document_id = ${document.id} AND page_number = ${pageNumber}
              AND REGEXP_REPLACE(image_key, '^looks/[^/]+/', '') =
                REGEXP_REPLACE(${imageKey}, '^looks/[^/]+/', '')
            ORDER BY (image_key = ${imageKey}) DESC, excluded ASC, created_at ASC, id ASC
            LIMIT 1
          `;
          let lookId = existing?.id;
          if (!lookId) {
            const [look] = await retryDb.sql<IdRow>`
              INSERT INTO looks (
                directory_id, source_document_id, collection_name, image_key, page_number,
                product_codes, sort_order
              ) VALUES (
                ${directory.id}, ${document.id}, ${directory.name},
                ${imageKey}, ${pageNumber}, ${JSON.stringify(panel.productCodes)}::jsonb,
                ${pageNumber * 3 + panelIndex}
              )
              ON CONFLICT (source_document_id, page_number, image_key)
              DO NOTHING
              RETURNING id
            `;
            if (look) {
              lookId = look.id;
            } else {
              const [existingLook] = await retryDb.sql<LookRow>`
                SELECT id FROM looks
                WHERE source_document_id = ${document.id}
                  AND page_number = ${pageNumber}
                  AND image_key = ${imageKey}
              `;
              lookId = existingLook.id;
            }
          } else {
            await retryDb.sql`
              UPDATE looks SET
                image_key = ${imageKey},
                product_codes = ${JSON.stringify(panel.productCodes)}::jsonb,
                excluded = FALSE
              WHERE id = ${lookId}
            `;
          }
          for (const code of panel.productCodes) {
            const [linked] = await retryDb.sql<LookRow>`
              SELECT l.id FROM looks l
              JOIN look_products lp ON lp.look_id = l.id
              JOIN products p ON p.id = lp.product_id
              WHERE l.id = ${lookId} AND p.code = ${code}
            `;
            if (linked) continue;
            const [product] = await retryDb.sql<IdRow>`
              SELECT id FROM products WHERE directory_id = ${directory.id} AND code = ${code}
            `;
            if (product) {
              await retryDb.sql`
                INSERT INTO look_products (look_id, product_id, sort_order)
                VALUES (${lookId}, ${product.id}, ${panel.productCodes.indexOf(code)})
                ON CONFLICT DO NOTHING
              `;
            }
          }
          await persistCheckpoint(nextLookCheckpoint(pageNumber, panelIndex));
          if (Date.now() - batchStartedAt >= batchBudgetMs) {
            return continueFrom(pageNumber, panelIndex + 1);
          }
        }
      }

      if (kind === "catalog" && codes.length > 0) {
        const pageWidth = page.getViewport({ scale: 1 }).width;
        const pageHeight = page.getViewport({ scale: 1 }).height;
        const codePositions = items.flatMap((item) =>
          extractProductCodes(item.str).map((code) => ({
            code,
            x: item.transform[4],
            y: item.transform[5],
          })),
        );
        const positionedTexts = items.map((item) => ({
          text: item.str.trim(),
          x: item.transform[4],
          y: item.transform[5],
        }));
        const extracted = codePositions.map((position) =>
          extractProductFromCell({
            code: position,
            codes: codePositions,
            texts: positionedTexts,
            images: allImagePlacements,
            category: categoryByCode.get(position.code),
          }),
        );
        const extractedFieldsIncomplete = extracted.some(
          (product) =>
            product.priceCents === 0 ||
            !product.fabric ||
            !product.description ||
            !product.imageBox ||
            product.name === "本季单品",
        );
        const existingCatalogProducts =
          body.refreshAssetsOnly === true
            ? await retryDb.sql<ProductCodeRow>`
                SELECT code FROM products
                WHERE directory_id = ${directory.id}
                  AND code IN (
                    SELECT jsonb_array_elements_text(${JSON.stringify(codes)}::jsonb)
                  )
              `
            : [];
        const existingCatalogCodes = new Set(
          existingCatalogProducts.map((product) => product.code),
        );
        const allCatalogProductsExist = codes.every((code) =>
          existingCatalogCodes.has(code),
        );
        const preserveExistingMetadata =
          body.refreshAssetsOnly === true && allCatalogProductsExist;
        let aiProducts: AiProduct[] = [];
        if (
          provider &&
          shouldUseCatalogAi(
            body.refreshAssetsOnly === true,
            allCatalogProductsExist,
            extractedFieldsIncomplete,
          )
        ) {
          try {
            aiProducts = await extractCatalogPage(
              provider,
              canvas.toBuffer("image/webp", 84),
              codes,
            );
          } catch (cause) {
            await recordIssue(
              job.id,
              pageNumber,
              cause instanceof Error ? cause.message : "模型识别失败",
              undefined,
              "model",
            );
          }
        }

        for (const extractedProduct of extracted) {
          const code = extractedProduct.code;
          const ai =
            aiProducts.find((item) => item.code?.toUpperCase() === code) ?? {
              code,
              name: "待校对单品",
              price: 0,
              fabric: "",
              description: "",
              colors: [],
            };
          const resolvedPriceCents =
            extractedProduct.priceCents ||
            Math.max(0, Math.round(Number(ai.price ?? 0) * 100));
          const resolvedFabric = extractedProduct.fabric || ai.fabric || "";
          const resolvedDescription =
            extractedProduct.description || ai.description || "";
          const resolvedName =
            extractedProduct.name !== "本季单品"
              ? extractedProduct.name
              : ai.name || "本季单品";
          if (
            !preserveExistingMetadata &&
            (!resolvedName || !resolvedPriceCents || !resolvedFabric)
          ) {
            await recordIssue(job.id, pageNumber, `${code} 的字段需要人工确认`, code, "metadata");
          }

          const imageKey = `products/${job.id}/${code}-${pageNumber}.webp`;
          let productImageBytes: Buffer;
          if (extractedProduct.imageBox) {
            productImageBytes = cropPageBox(
              canvas,
              extractedProduct.imageBox,
              pageWidth,
              pageHeight,
            );
          } else if (hasUsableNormalizedBox(ai.imageBox)) {
            productImageBytes = cropNormalized(canvas, ai.imageBox);
          } else {
            productImageBytes = placeholderProductImage();
            await recordIssue(job.id, pageNumber, `${code} 的商品主图需要人工确认`, code, "image");
          }
          await storeAsset(imageKey, productImageBytes);
          const [existingProduct] = await retryDb.sql<ExistingProductRow>`
            SELECT product.id, job.source_document_id
            FROM products AS product
            LEFT JOIN import_jobs AS job
              ON job.id::text = product.source_meta->>'importJobId'
            WHERE product.directory_id = ${directory.id} AND product.code = ${code}
            LIMIT 1
          `;
          const refreshExistingProduct =
            existingProduct &&
            shouldRefreshProductAsset(
              existingProduct.source_document_id,
              document.id,
            );
          let product: IdRow | undefined;
          let createdProduct = false;

          if (existingProduct) {
            product = { id: existingProduct.id };
            if (refreshExistingProduct) {
              await retryDb.sql`
                UPDATE products
                SET image_key = ${imageKey}, updated_at = NOW()
                WHERE id = ${existingProduct.id}
              `;
            } else {
              await recordIssue(
                job.id,
                pageNumber,
                `目录中已存在 ${code}，已保留原数据并等待差异校对`,
                code,
                "duplicate",
              );
            }
          } else {
            const [inserted] = await retryDb.sql<IdRow>`
              INSERT INTO products (
                directory_id, code, name, price_cents, fabric, description, image_key,
                confidence, source_meta
              ) VALUES (
                ${directory.id}, ${code}, ${resolvedName},
                ${resolvedPriceCents}, ${resolvedFabric}, ${resolvedDescription}, ${imageKey},
                ${resolvedPriceCents && resolvedFabric ? 95 : 40},
                ${JSON.stringify({ pageNumber, importJobId: job.id })}::jsonb
              )
              ON CONFLICT (directory_id, code) DO NOTHING
              RETURNING id
            `;
            if (inserted) {
              product = inserted;
              createdProduct = true;
            } else {
              const [concurrentProduct] = await retryDb.sql<IdRow>`
                SELECT id FROM products
                WHERE directory_id = ${directory.id} AND code = ${code}
              `;
              product = concurrentProduct;
              await recordIssue(
                job.id,
                pageNumber,
                `目录中已存在 ${code}，已保留原数据并等待差异校对`,
                code,
                "duplicate",
              );
            }
          }

          const colorNames =
            extractedProduct.colorNames.length > 0 &&
            extractedProduct.colorNames[0] !== "待确认颜色"
              ? extractedProduct.colorNames
              : ai.colors?.map((color) => color.name) ?? [];
          const colors = (colorNames.length ? colorNames : ["待确认颜色"]).map(
            (name, index) => ({
              name,
              box: extractedProduct.swatchBoxes[index],
              hex: ai.colors?.[index]?.hex ?? DEFAULT_SWATCH_COLORS[index % 5],
            }),
          );
          // 同一来源 PDF 重跑时刷新图片；不同 PDF 的重复商品保留原数据。
          if (createdProduct || refreshExistingProduct) {
            for (const [colorIndex, color] of colors.entries()) {
              const swatchKey = `swatches/${job.id}/${code}-${colorIndex}-${pageNumber}.webp`;
              await storeAsset(
                swatchKey,
                color.box
                  ? cropPageBox(canvas, color.box, pageWidth, pageHeight)
                  : solidSwatch(color.hex),
              );
              if (refreshExistingProduct) {
                const [existingColor] = await retryDb.sql<IdRow>`
                  SELECT id FROM product_colors
                  WHERE product_id = ${product.id} AND sort_order = ${colorIndex}
                  ORDER BY id
                  LIMIT 1
                `;
                if (existingColor) {
                  await retryDb.sql`
                    UPDATE product_colors
                    SET name = ${color.name || `颜色 ${colorIndex + 1}`},
                        swatch_key = ${swatchKey}
                    WHERE id = ${existingColor.id}
                  `;
                } else {
                  await retryDb.sql`
                    INSERT INTO product_colors (product_id, name, swatch_key, sort_order)
                    VALUES (${product.id}, ${color.name || `颜色 ${colorIndex + 1}`}, ${swatchKey}, ${colorIndex})
                  `;
                }
              } else {
                await retryDb.sql`
                  INSERT INTO product_colors (product_id, name, swatch_key, sort_order)
                  VALUES (${product.id}, ${color.name || `颜色 ${colorIndex + 1}`}, ${swatchKey}, ${colorIndex})
                `;
              }
            }
          }
        }
      }

      processed = pageNumber;
      await persistCheckpoint(nextPageCheckpoint(pageNumber));
      await retryDb.sql`
        UPDATE import_jobs SET processed_pages = ${processed}, updated_at = NOW()
        WHERE id = ${job.id}
      `;
    }

    await retryDb.sql`
      INSERT INTO look_products (look_id, product_id, sort_order)
      SELECT l.id, p.id, item.ordinality::int - 1
      FROM looks l
      CROSS JOIN LATERAL jsonb_array_elements_text(l.product_codes)
        WITH ORDINALITY AS item(code, ordinality)
      JOIN products p ON p.directory_id = l.directory_id AND p.code = item.code
      ON CONFLICT DO NOTHING
    `;

    if (endPage < pdf.numPages) {
      return continueFrom(endPage + 1, 0);
    }

    await retryDb.sql`
      UPDATE review_issues
      SET resolved = TRUE
      WHERE job_id = ${job.id} AND field = 'product' AND resolved = FALSE
    `;
    const finalLooks = await retryDb.sql<FinalLookRow>`
      SELECT page_number, product_codes
      FROM looks
      WHERE directory_id = ${directory.id} AND excluded = FALSE
    `;
    const finalProducts = await retryDb.sql<ProductCodeRow>`
      SELECT code FROM products WHERE directory_id = ${directory.id}
    `;
    const missingLookProducts = collectMissingLookProducts(
      finalLooks.map((look) => ({
        pageNumber: look.page_number,
        productCodes: look.product_codes ?? [],
      })),
      finalProducts.map((product) => product.code),
    );
    for (const missing of missingLookProducts) {
      await recordIssue(
        job.id,
        missing.pageNumber,
        `穿搭引用的货号 ${missing.code} 尚无商品详情`,
        missing.code,
        "product",
      );
    }

    await retryDb.sql`
      UPDATE import_jobs SET status = 'review', completed_at = NOW(), updated_at = NOW()
      WHERE id = ${job.id}
    `;
    await retryDb.sql`
      UPDATE directories SET status = 'review', updated_at = NOW()
      WHERE id = ${directory.id}
    `;
    return json({ status: "review", processedPages: processed });
  } catch (cause) {
    if (isBlobsTokenExpiredError(cause)) {
      const previousAttempt = Math.max(0, Number(body.blobRestartAttempt ?? 0));
      const elapsedMs = Date.now() - invocationStartedAt;
      if (shouldContinueAfterBlobExpiry(previousAttempt, elapsedMs)) {
        const nextAttempt = elapsedMs >= 30_000 ? 1 : previousAttempt + 1;
        console.warn("Blobs 凭据已过期，将从检查点启动新的后台调用", {
          page: resumePage,
          lookIndex: resumeLookIndex,
          nextAttempt,
        });
        return continueFrom(resumePage, resumeLookIndex, nextAttempt);
      }
    }
    const message = cause instanceof Error ? cause.message : "未知处理错误";
    await retryDb.sql`
      UPDATE import_jobs SET status = 'failed', error_message = ${message}, updated_at = NOW()
      WHERE id = ${job.id}
    `;
    await retryDb.sql`
      UPDATE directories SET status = 'failed', updated_at = NOW()
      WHERE id = ${directory.id}
    `;
    throw cause;
  }
}

export const config: Config = {
  path: "/api/internal/process-import",
  background: true,
  method: "POST",
};
