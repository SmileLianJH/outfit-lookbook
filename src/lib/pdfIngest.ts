import * as pdfjs from "pdfjs-dist";
import { buildLookPanels, extractProductCodes } from "../domain/catalog";
import { extractHybridSpread } from "../domain/hybrid-extraction";
import { extractImagePlacements } from "../domain/pdf-layout";
import {
  extractCategoriesByCode,
  extractProductFromCell,
  snapNormalizedBoxToPlacement,
  type ProductImageBox,
} from "../domain/product-extraction";
import { learnDocumentSkuProfile, type DocumentSkuProfile } from "../domain/sku";
import {
  classifyPageImages,
  classifyUniversalPage,
  countStructuredProductSignals,
  type UniversalPageKind,
} from "../domain/universal-layout";
import {
  analyzePageWithAi,
  finalizeImportJob,
  startImportJob,
  submitImportPage,
  uploadAsset,
  uploadPdfInChunks,
} from "./api";

if (typeof window !== "undefined" && !pdfjs.GlobalWorkerOptions.workerSrc) {
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
}

export type PdfPreflightSummary = {
  fileName: string;
  totalPages: number;
  counts: Record<UniversalPageKind, number>;
  sampleCodes: string[];
  skuProfile?: DocumentSkuProfile;
  estimatedAiPages: number;
};

type PageScan = {
  pageNumber: number;
  pageWidth: number;
  pageHeight: number;
  items: Array<{ text: string; x: number; y: number }>;
  text: string;
  images: ProductImageBox[];
  kind: UniversalPageKind;
};

const EMPTY_COUNTS: Record<UniversalPageKind, number> = {
  separate_look: 0,
  separate_catalog: 0,
  hybrid_spread: 0,
  vision_required: 0,
  cover: 0,
  guide: 0,
};

async function openBrowserPdf(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return pdfjs.getDocument({
    data: bytes,
    wasmUrl: "/pdfjs-wasm/",
  } as never).promise;
}

async function scanAllPages(document: Awaited<ReturnType<typeof openBrowserPdf>>) {
  const pages: Array<Omit<PageScan, "kind">> = [];
  const names = Object.fromEntries(
    Object.entries(pdfjs.OPS).map(([name, value]) => [value, name]),
  ) as Record<number, string>;

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = content.items.flatMap((item) => {
      if (!("str" in item) || !("transform" in item) || !item.str.trim()) return [];
      return [
        {
          text: item.str.trim(),
          x: item.transform[4],
          y: item.transform[5],
        },
      ];
    });
    const text = items.map((item) => item.text).join(" ");
    const opList = await page.getOperatorList();
    const operations = opList.fnArray.map((fn, index) => ({
      name: names[fn] ?? "",
      args: (opList.argsArray[index] ?? []) as unknown[],
    }));
    const images = extractImagePlacements(operations, 5);
    pages.push({
      pageNumber,
      pageWidth: viewport.width,
      pageHeight: viewport.height,
      items,
      text,
      images,
    });
  }

  const skuProfile = learnDocumentSkuProfile(pages.map((p) => p.text));
  const counts: Record<UniversalPageKind, number> = { ...EMPTY_COUNTS };
  const sampleCodes = new Set<string>();

  const classified: PageScan[] = pages.map((page) => {
    const codes = extractProductCodes(page.text, skuProfile);
    for (const code of codes) {
      if (sampleCodes.size < 12) sampleCodes.add(code);
    }
    const { largeImages, productImages } = classifyPageImages(
      page.images,
      page.pageWidth,
      page.pageHeight,
    );
    const kind = classifyUniversalPage({
      codes,
      largeImageCount: largeImages.length,
      productImageCount: productImages.length,
      textCharacters: page.text.length,
      structuredFieldCount: countStructuredProductSignals(page.text),
    });
    counts[kind] += 1;
    return { ...page, kind };
  });

  return {
    totalPages: document.numPages,
    counts,
    sampleCodes: [...sampleCodes],
    skuProfile,
    pages: classified,
  };
}

export async function inspectPdfPreflight(file: File): Promise<PdfPreflightSummary> {
  const document = await openBrowserPdf(file);
  try {
    const scanned = await scanAllPages(document);
    return {
      fileName: file.name,
      totalPages: scanned.totalPages,
      counts: scanned.counts,
      sampleCodes: scanned.sampleCodes,
      skuProfile: scanned.skuProfile,
      estimatedAiPages: scanned.counts.vision_required,
    };
  } finally {
    await (document as unknown as { destroy?: () => Promise<void> }).destroy?.();
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("浏览器生成图片失败"));
      },
      "image/webp",
      quality,
    );
  });
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function cropPageBoxToWebp(
  sourceCanvas: HTMLCanvasElement,
  box: ProductImageBox,
  pageWidth: number,
  pageHeight: number,
): Promise<Blob> {
  const sx = Math.max(0, Math.floor((box.x / pageWidth) * sourceCanvas.width));
  const sy = Math.max(
    0,
    Math.floor(((pageHeight - box.y - box.height) / pageHeight) * sourceCanvas.height),
  );
  const sw = Math.max(2, Math.floor((box.width / pageWidth) * sourceCanvas.width));
  const sh = Math.max(2, Math.floor((box.height / pageHeight) * sourceCanvas.height));
  const target = document.createElement("canvas");
  target.width = sw;
  target.height = sh;
  const ctx = target.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D 上下文不可用");
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return canvasToBlob(target, 0.82);
}

async function cropNormalizedToWebp(
  sourceCanvas: HTMLCanvasElement,
  box?: { x: number; y: number; width: number; height: number },
): Promise<Blob> {
  if (!box || box.width < 0.02 || box.height < 0.02) {
    return canvasToBlob(sourceCanvas, 0.78);
  }
  const x = Math.max(0, Math.min(1, box.x));
  const y = Math.max(0, Math.min(1, box.y));
  const width = Math.max(0.02, Math.min(1 - x, box.width));
  const height = Math.max(0.02, Math.min(1 - y, box.height));
  const target = document.createElement("canvas");
  target.width = Math.max(24, Math.floor(sourceCanvas.width * width));
  target.height = Math.max(24, Math.floor(sourceCanvas.height * height));
  const ctx = target.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D 上下文不可用");
  ctx.drawImage(
    sourceCanvas,
    Math.floor(sourceCanvas.width * x),
    Math.floor(sourceCanvas.height * y),
    target.width,
    target.height,
    0,
    0,
    target.width,
    target.height,
  );
  return canvasToBlob(target, 0.82);
}

async function createSolidSwatchBlob(hex = "#d6cec2"): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#d6cec2";
    ctx.fillRect(0, 0, 96, 96);
  }
  return canvasToBlob(canvas, 0.85);
}

async function createPlaceholderProductBlob(): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 600;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f4f1ec";
    ctx.fillRect(0, 0, 480, 600);
    ctx.strokeStyle = "#ded7cc";
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, 432, 552);
  }
  return canvasToBlob(canvas, 0.82);
}

export async function ingestPdfInBrowser(input: {
  file: File;
  directoryId: string;
  onProgress: (info: {
    percent: number;
    message: string;
    pageNumber?: number;
    totalPages?: number;
  }) => void;
  signal?: AbortSignal;
}) {
  const documentHandle = await openBrowserPdf(input.file);
  try {
    input.onProgress({ percent: 4, message: "正在扫描 PDF 版式与货号特征…" });
    const scan = await scanAllPages(documentHandle);
    const categoryByCode = extractCategoriesByCode(scan.pages, scan.skuProfile);
    const preflight: PdfPreflightSummary = {
      fileName: input.file.name,
      totalPages: scan.totalPages,
      counts: scan.counts,
      sampleCodes: scan.sampleCodes,
      skuProfile: scan.skuProfile,
      estimatedAiPages: scan.counts.vision_required,
    };

    input.onProgress({ percent: 8, message: "正在归档原始 PDF 到 Cloudflare R2…" });
    const uploaded = await uploadPdfInChunks(input.file, input.directoryId, (pct) => {
      input.onProgress({
        percent: 8 + Math.round(pct * 0.22),
        message: "正在分片归档原版 PDF…",
      });
    });

    const started = await startImportJob({
      directoryId: input.directoryId,
      sourceDocumentId: uploaded.sourceDocumentId,
      totalPages: scan.totalPages,
      brandProfile: scan.skuProfile
        ? {
            skuProfile: scan.skuProfile,
            counts: scan.counts,
          }
        : { counts: scan.counts },
    });

    const jobId = started.jobId;
    const renderCanvas = document.createElement("canvas");

    for (let pageNumber = started.resumePage; pageNumber <= scan.totalPages; pageNumber += 1) {
      if (input.signal?.aborted) throw new Error("已取消导入");
      const pageMeta = scan.pages[pageNumber - 1];
      const page = await documentHandle.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1.6 });
      renderCanvas.width = Math.max(1, Math.round(viewport.width));
      renderCanvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = renderCanvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D 上下文不可用");
      await page.render({
        canvasContext: ctx,
        viewport,
        canvas: renderCanvas,
      }).promise;

      const looks: Array<{
        collectionName: string;
        imageKey: string;
        productCodes: string[];
        matchSource: "spatial" | "code" | "vision" | "manual";
        sortOrder: number;
      }> = [];
      const products: Array<{
        code: string;
        name: string;
        priceCents: number;
        fabric: string;
        description: string;
        imageKey: string;
        confidence: number;
        colors: Array<{ name: string; swatchKey: string }>;
      }> = [];
      const issues: Array<{
        productCode?: string | null;
        field: string;
        severity: "blocker" | "warning" | "info";
        message: string;
      }> = [];

      if (pageMeta.kind === "separate_look") {
        const codePositions = pageMeta.items.flatMap((item) =>
          extractProductCodes(item.text, scan.skuProfile).map((code) => ({
            code,
            x: item.x,
            y: item.y,
          })),
        );
        const { largeImages } = classifyPageImages(
          pageMeta.images,
          pageMeta.pageWidth,
          pageMeta.pageHeight,
        );
        const panels = buildLookPanels({ codes: codePositions, images: largeImages });
        for (let idx = 0; idx < panels.length; idx += 1) {
          const panel = panels[idx];
          const blob = await cropPageBoxToWebp(
            renderCanvas,
            panel.images[0],
            pageMeta.pageWidth,
            pageMeta.pageHeight,
          );
          const imageKey = `looks/${jobId}/p${pageNumber}-${idx}.webp`;
          await uploadAsset(imageKey, blob, "image/webp");
          looks.push({
            collectionName: "",
            imageKey,
            productCodes: panel.productCodes,
            matchSource: "code",
            sortOrder: pageNumber * 10 + idx,
          });
        }
      } else if (pageMeta.kind === "separate_catalog") {
        const positions = pageMeta.items.flatMap((item) =>
          extractProductCodes(item.text, scan.skuProfile).map((code) => ({
            code,
            x: item.x,
            y: item.y,
          })),
        );
        for (const pos of positions) {
          const extracted = extractProductFromCell({
            code: pos,
            codes: positions,
            texts: pageMeta.items,
            images: pageMeta.images,
            category: categoryByCode.get(pos.code),
          });
          const imageKey = `products/${jobId}/${extracted.code}-${pageNumber}.webp`;
          const prodBlob = extracted.imageBox
            ? await cropPageBoxToWebp(
                renderCanvas,
                extracted.imageBox,
                pageMeta.pageWidth,
                pageMeta.pageHeight,
              )
            : await createPlaceholderProductBlob();
          await uploadAsset(imageKey, prodBlob, "image/webp");
          if (!extracted.imageBox) {
            issues.push({
              productCode: extracted.code,
              field: "image",
              severity: "warning",
              message: `${extracted.code} 未在同列命中商品图，已使用占位图，请手动替换`,
            });
          }

          const colors: Array<{ name: string; swatchKey: string }> = [];
          for (let ci = 0; ci < extracted.colorNames.length; ci += 1) {
            const swatchBox = extracted.swatchBoxes[ci];
            const swatchKey = `swatches/${jobId}/${extracted.code}-${ci}.webp`;
            const swatchBlob = swatchBox
              ? await cropPageBoxToWebp(
                  renderCanvas,
                  swatchBox,
                  pageMeta.pageWidth,
                  pageMeta.pageHeight,
                )
              : await createSolidSwatchBlob();
            await uploadAsset(swatchKey, swatchBlob, "image/webp");
            colors.push({ name: extracted.colorNames[ci], swatchKey });
          }

          products.push({
            code: extracted.code,
            name: extracted.name,
            priceCents: extracted.priceCents,
            fabric: extracted.fabric,
            description: extracted.description,
            imageKey,
            confidence: extracted.imageBox && extracted.priceCents > 0 ? 100 : 75,
            colors,
          });
        }
      } else if (pageMeta.kind === "hybrid_spread") {
        const spread = extractHybridSpread({
          pageWidth: pageMeta.pageWidth,
          pageHeight: pageMeta.pageHeight,
          texts: pageMeta.items,
          images: pageMeta.images,
          skuProfile: scan.skuProfile,
        });
        for (let idx = 0; idx < spread.looks.length; idx += 1) {
          const look = spread.looks[idx];
          const blob = await cropPageBoxToWebp(
            renderCanvas,
            look.imageBox,
            pageMeta.pageWidth,
            pageMeta.pageHeight,
          );
          const imageKey = `looks/${jobId}/p${pageNumber}-${idx}.webp`;
          await uploadAsset(imageKey, blob, "image/webp");
          looks.push({
            collectionName: "",
            imageKey,
            productCodes: look.productCodes,
            matchSource: "spatial",
            sortOrder: pageNumber * 10 + idx,
          });
        }
        for (const prod of spread.products) {
          const imageKey = `products/${jobId}/${prod.code}-${pageNumber}.webp`;
          const prodBlob = prod.imageBox
            ? await cropPageBoxToWebp(
                renderCanvas,
                prod.imageBox,
                pageMeta.pageWidth,
                pageMeta.pageHeight,
              )
            : await createPlaceholderProductBlob();
          await uploadAsset(imageKey, prodBlob, "image/webp");
          const colors: Array<{ name: string; swatchKey: string }> = [];
          for (let ci = 0; ci < prod.colorNames.length; ci += 1) {
            const swatchKey = `swatches/${jobId}/${prod.code}-${ci}.webp`;
            await uploadAsset(swatchKey, await createSolidSwatchBlob(), "image/webp");
            colors.push({ name: prod.colorNames[ci], swatchKey });
          }
          products.push({
            code: prod.code,
            name: prod.name,
            priceCents: prod.priceCents,
            fabric: prod.fabric,
            description: prod.description,
            imageKey,
            confidence: prod.imageBox ? 95 : 75,
            colors,
          });
        }
      } else if (pageMeta.kind === "vision_required") {
        const pageBlob = await canvasToBlob(renderCanvas, 0.72);
        const imageBase64 = await blobToBase64(pageBlob);
        const aiResult = await analyzePageWithAi({
          imageBase64,
          mimeType: "image/webp",
          pageNumber,
          knownCodes: scan.sampleCodes,
        }).catch(() => ({
          ok: false,
          provider: "none" as const,
          looks: [],
          products: [],
        }));

        if (aiResult.ok && (aiResult.looks.length > 0 || aiResult.products.length > 0)) {
          for (let idx = 0; idx < aiResult.looks.length; idx += 1) {
            const aiLook = aiResult.looks[idx];
            const snapped = aiLook.box
              ? snapNormalizedBoxToPlacement(
                  aiLook.box,
                  pageMeta.images,
                  pageMeta.pageWidth,
                  pageMeta.pageHeight,
                )
              : null;
            const blob = snapped
              ? await cropPageBoxToWebp(
                  renderCanvas,
                  snapped,
                  pageMeta.pageWidth,
                  pageMeta.pageHeight,
                )
              : await cropNormalizedToWebp(renderCanvas, aiLook.box);
            const imageKey = `looks/${jobId}/p${pageNumber}-${idx}.webp`;
            await uploadAsset(imageKey, blob, "image/webp");
            looks.push({
              collectionName: "",
              imageKey,
              productCodes: aiLook.productCodes,
              matchSource: "vision",
              sortOrder: pageNumber * 10 + idx,
            });
          }

          for (const aiProd of aiResult.products) {
            if (!aiProd.code) continue;
            const snapped = aiProd.imageBox
              ? snapNormalizedBoxToPlacement(
                  aiProd.imageBox,
                  pageMeta.images,
                  pageMeta.pageWidth,
                  pageMeta.pageHeight,
                )
              : null;
            const blob = snapped
              ? await cropPageBoxToWebp(
                  renderCanvas,
                  snapped,
                  pageMeta.pageWidth,
                  pageMeta.pageHeight,
                )
              : await cropNormalizedToWebp(renderCanvas, aiProd.imageBox);
            const imageKey = `products/${jobId}/${aiProd.code}-${pageNumber}.webp`;
            await uploadAsset(imageKey, blob, "image/webp");
            const colorList = aiProd.colors?.length
              ? aiProd.colors
              : [{ name: "待确认颜色", hex: "#d6cec2" }];
            const colors: Array<{ name: string; swatchKey: string }> = [];
            for (let ci = 0; ci < colorList.length; ci += 1) {
              const swatchKey = `swatches/${jobId}/${aiProd.code}-${ci}.webp`;
              await uploadAsset(
                swatchKey,
                await createSolidSwatchBlob(colorList[ci].hex),
                "image/webp",
              );
              colors.push({ name: colorList[ci].name, swatchKey });
            }
            products.push({
              code: aiProd.code,
              name: aiProd.name || "本季单品",
              priceCents: Math.max(0, Math.round(Number(aiProd.price ?? 0) * 100)),
              fabric: aiProd.fabric || "",
              description: aiProd.description || "",
              imageKey,
              confidence: 70,
              colors,
            });
          }
        } else {
          const { largeImages } = classifyPageImages(
            pageMeta.images,
            pageMeta.pageWidth,
            pageMeta.pageHeight,
          );
          for (let idx = 0; idx < largeImages.length; idx += 1) {
            const blob = await cropPageBoxToWebp(
              renderCanvas,
              largeImages[idx],
              pageMeta.pageWidth,
              pageMeta.pageHeight,
            );
            const imageKey = `looks/${jobId}/p${pageNumber}-${idx}.webp`;
            await uploadAsset(imageKey, blob, "image/webp");
            looks.push({
              collectionName: "",
              imageKey,
              productCodes: [],
              matchSource: "manual",
              sortOrder: pageNumber * 10 + idx,
            });
          }
          if (largeImages.length > 0) {
            issues.push({
              field: "link",
              severity: "warning",
              message: `第 ${pageNumber} 页为纯图页且未提取到货号，请在后台校对台手动勾选关联单品`,
            });
          }
        }
      }

      await submitImportPage(jobId, pageNumber, { looks, products, issues });
      const pct = 30 + Math.round((pageNumber / scan.totalPages) * 65);
      input.onProgress({
        percent: pct,
        pageNumber,
        totalPages: scan.totalPages,
        message: `已完成 ${pageNumber} / ${scan.totalPages} 页`,
      });
    }

    input.onProgress({ percent: 97, message: "正在关联全册穿搭与单品货号…" });
    await finalizeImportJob(jobId);
    input.onProgress({ percent: 100, message: "导入完成，请进入校对台核对并发布" });

    return { jobId, sourceDocumentId: uploaded.sourceDocumentId, preflight };
  } finally {
    await (documentHandle as unknown as { destroy?: () => Promise<void> }).destroy?.();
  }
}
