import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { extractProductCodes } from "../domain/catalog";
import { extractHybridSpread } from "../domain/hybrid-extraction";
import { extractImagePlacements } from "../domain/pdf-layout";
import {
  extractProductFromCell,
  snapNormalizedBoxToPlacement,
} from "../domain/product-extraction";
import { learnDocumentSkuProfile } from "../domain/sku";
import {
  classifyPageImages,
  classifyUniversalPage,
  countStructuredProductSignals,
} from "../domain/universal-layout";

const localWasmUrl = `${join(process.cwd(), "public", "pdfjs-wasm").replaceAll("\\", "/")}/`;

class LocalPdfWasmFactory {
  private readonly wasmUrl: string;

  constructor({ wasmUrl }: { wasmUrl?: string | null }) {
    this.wasmUrl = wasmUrl ?? localWasmUrl;
  }

  async fetch({ filename }: { kind: string; filename: string }) {
    return new Uint8Array(await readFile(`${this.wasmUrl}${filename}`));
  }
}

async function openBrandPdf(fileName: string) {
  const bytes = await readFile(join(process.cwd(), "参考PDF", fileName));
  return pdfjs.getDocument({
    data: new Uint8Array(bytes),
    wasmUrl: localWasmUrl,
    BinaryDataFactory: LocalPdfWasmFactory,
    ...({ disableWorker: true } as object),
  } as never).promise;
}

async function readPageSignals(
  document: Awaited<ReturnType<typeof openBrandPdf>>,
  pageNumber: number,
) {
  const page = await document.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const items = (await page.getTextContent()).items.flatMap((item) => {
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
  const operationList = await page.getOperatorList();
  const names = Object.fromEntries(
    Object.entries(pdfjs.OPS).map(([name, value]) => [value, name]),
  ) as Record<number, string>;
  const operations = operationList.fnArray.map((fn, index) => ({
    name: names[fn] ?? "",
    args: (operationList.argsArray[index] ?? []) as unknown[],
  }));
  const images = extractImagePlacements(operations, 5);
  return {
    pageWidth: viewport.width,
    pageHeight: viewport.height,
    items,
    text,
    images,
  };
}

const inlifeWinterPath = join(process.cwd(), "参考PDF", "𝗶-𝗻𝗹𝗶𝗳𝗲25冬穿搭手册.pdf");
const inlifeSpringPath = join(process.cwd(), "参考PDF", "𝗶-𝗻𝗹𝗶𝗳𝗲26春穿搭手册.pdf");
const lasuPath = join(process.cwd(), "参考PDF", "拉素2026秋季画册.pdf");
const guruiPath = join(process.cwd(), "参考PDF", "GURUI古芮2026春搭配手册.pdf");

describe("多品牌真实 PDF 通用解析与匹配", () => {
  describe.runIf(existsSync(inlifeWinterPath))("i-nlife 25冬（85页）", () => {
    it("自学习货号模板并提取 9/10 位货号且目录页无跨列重复主图", async () => {
      const document = await openBrandPdf("𝗶-𝗻𝗹𝗶𝗳𝗲25冬穿搭手册.pdf");
      const pageTexts: string[] = [];
      const catalogPages: number[] = [];

      for (let p = 1; p <= document.numPages; p += 1) {
        const signals = await readPageSignals(document, p);
        pageTexts.push(signals.text);
        const { largeImages, productImages } = classifyPageImages(
          signals.images,
          signals.pageWidth,
          signals.pageHeight,
        );
        const kind = classifyUniversalPage({
          codes: extractProductCodes(signals.text),
          largeImageCount: largeImages.length,
          productImageCount: productImages.length,
          textCharacters: signals.text.length,
          structuredFieldCount: countStructuredProductSignals(signals.text),
        });
        if (kind === "separate_catalog") catalogPages.push(p);
      }

      const profile = learnDocumentSkuProfile(pageTexts);
      const uniqueCodes = new Set(
        pageTexts.flatMap((text) => extractProductCodes(text, profile)),
      );
      expect(uniqueCodes.size).toBeGreaterThanOrEqual(230);
      expect(uniqueCodes.has("Q510AN7161")).toBe(true);
      expect(catalogPages.length).toBeGreaterThanOrEqual(8);

      // Verify first catalog page has no duplicate imageBox across columns
      const firstCatalog = await readPageSignals(document, catalogPages[0]);
      const positions = firstCatalog.items.flatMap((item) =>
        extractProductCodes(item.text, profile).map((code) => ({
          code,
          x: item.x,
          y: item.y,
        })),
      );
      const products = positions.map((pos) =>
        extractProductFromCell({
          code: pos,
          codes: positions,
          texts: firstCatalog.items,
          images: firstCatalog.images,
        }),
      );
      const matchedBoxes = products
        .filter((product) => Boolean(product.imageBox))
        .map(
          (product) =>
            `${product.imageBox!.x.toFixed(1)},${product.imageBox!.y.toFixed(1)}`,
        );
      expect(new Set(matchedBoxes).size).toBe(matchedBoxes.length);
    }, 60_000);
  });

  describe.runIf(existsSync(inlifeSpringPath))("i-nlife 26春（77页）", () => {
    it("提取 9/10 位货号并区分独立穿搭页与目录页", async () => {
      const document = await openBrandPdf("𝗶-𝗻𝗹𝗶𝗳𝗲26春穿搭手册.pdf");
      const pageTexts: string[] = [];
      let lookCount = 0;
      let catalogCount = 0;

      for (let p = 1; p <= document.numPages; p += 1) {
        const signals = await readPageSignals(document, p);
        pageTexts.push(signals.text);
        const { largeImages, productImages } = classifyPageImages(
          signals.images,
          signals.pageWidth,
          signals.pageHeight,
        );
        const kind = classifyUniversalPage({
          codes: extractProductCodes(signals.text),
          largeImageCount: largeImages.length,
          productImageCount: productImages.length,
          textCharacters: signals.text.length,
          structuredFieldCount: countStructuredProductSignals(signals.text),
        });
        if (kind === "separate_look") lookCount += 1;
        if (kind === "separate_catalog") catalogCount += 1;
      }

      const profile = learnDocumentSkuProfile(pageTexts);
      const uniqueCodes = new Set(
        pageTexts.flatMap((text) => extractProductCodes(text, profile)),
      );
      expect(uniqueCodes.size).toBeGreaterThanOrEqual(175);
      expect(uniqueCodes.has("Y612B2030")).toBe(true);
      expect(uniqueCodes.has("M612BK2221")).toBe(true);
      expect(lookCount).toBeGreaterThanOrEqual(50);
      expect(catalogCount).toBeGreaterThanOrEqual(8);
    }, 60_000);
  });

  describe.runIf(existsSync(lasuPath))("拉素 26秋（25页同页混排）", () => {
    it("全册识别为 hybrid_spread 并完成模特穿搭与下方单品空间归属", async () => {
      const document = await openBrandPdf("拉素2026秋季画册.pdf");
      const pageSignals = [];
      for (let p = 1; p <= document.numPages; p += 1) {
        pageSignals.push(await readPageSignals(document, p));
      }
      const profile = learnDocumentSkuProfile(pageSignals.map((s) => s.text));

      let hybridPages = 0;
      let totalLooks = 0;
      let totalProducts = 0;
      let withPriceAndImage = 0;
      const uniqueCodes = new Set<string>();

      for (const signals of pageSignals) {
        const { largeImages, productImages } = classifyPageImages(
          signals.images,
          signals.pageWidth,
          signals.pageHeight,
        );
        const kind = classifyUniversalPage({
          codes: extractProductCodes(signals.text, profile),
          largeImageCount: largeImages.length,
          productImageCount: productImages.length,
          textCharacters: signals.text.length,
          structuredFieldCount: countStructuredProductSignals(signals.text),
        });
        if (kind === "hybrid_spread") hybridPages += 1;

        const spread = extractHybridSpread({
          pageWidth: signals.pageWidth,
          pageHeight: signals.pageHeight,
          texts: signals.items,
          images: signals.images,
          skuProfile: profile,
        });
        totalLooks += spread.looks.length;
        totalProducts += spread.products.length;
        for (const product of spread.products) {
          uniqueCodes.add(product.code);
          if (product.priceCents > 0 && product.imageBox) {
            withPriceAndImage += 1;
          }
        }
        const linkedCodes = new Set(
          spread.looks.flatMap((look) => look.productCodes),
        );
        expect(spread.products.every((p) => linkedCodes.has(p.code))).toBe(true);
      }

      expect(hybridPages).toBe(25);
      expect(totalLooks).toBeGreaterThanOrEqual(65);
      expect(uniqueCodes.size).toBeGreaterThanOrEqual(115);
      expect(uniqueCodes.has("1LCJHH6087")).toBe(true);
      expect(withPriceAndImage / Math.max(1, totalProducts)).toBeGreaterThanOrEqual(0.95);
    }, 60_000);
  });

  describe.runIf(existsSync(guruiPath))("GURUI古芮 26春（41页曲转文字/纯图）", () => {
    it("区分 40 页需视觉识别页面与第 40 页文本目录并支持图框 IoU 吸附", async () => {
      const document = await openBrandPdf("GURUI古芮2026春搭配手册.pdf");
      let visionRequiredCount = 0;
      let catalogCount = 0;

      for (let p = 1; p <= document.numPages; p += 1) {
        const signals = await readPageSignals(document, p);
        const { largeImages, productImages } = classifyPageImages(
          signals.images,
          signals.pageWidth,
          signals.pageHeight,
        );
        const kind = classifyUniversalPage({
          codes: extractProductCodes(signals.text),
          largeImageCount: largeImages.length,
          productImageCount: productImages.length,
          textCharacters: signals.text.length,
          structuredFieldCount: countStructuredProductSignals(signals.text),
        });
        if (kind === "vision_required") visionRequiredCount += 1;
        if (kind === "separate_catalog") catalogCount += 1;
      }

      expect(visionRequiredCount).toBe(40);
      expect(catalogCount).toBe(1);

      const page40 = await readPageSignals(document, 40);
      const positions = page40.items.flatMap((item) =>
        extractProductCodes(item.text).map((code) => ({
          code,
          x: item.x,
          y: item.y,
        })),
      );
      expect(positions.length).toBeGreaterThanOrEqual(12);
      const products = positions.map((pos) =>
        extractProductFromCell({
          code: pos,
          codes: positions,
          texts: page40.items,
          images: page40.images,
        }),
      );
      const matched = products.filter((p) => Boolean(p.imageBox));
      expect(matched.length).toBeGreaterThanOrEqual(12);
      const uniqueBoxes = new Set(
        matched.map(
          (p) => `${p.imageBox!.x.toFixed(1)},${p.imageBox!.y.toFixed(1)}`,
        ),
      );
      expect(uniqueBoxes.size).toBe(matched.length);

      // Verify Vision AI normalized box snaps cleanly onto p40 PDF placement
      const firstImg = products.find((p) => p.code === "G61XM0077R")?.imageBox;
      expect(firstImg).toBeTruthy();
      const normalizedFromPdf = {
        x: firstImg!.x / page40.pageWidth + 0.002,
        y:
          (page40.pageHeight - firstImg!.y - firstImg!.height) /
            page40.pageHeight -
          0.002,
        width: firstImg!.width / page40.pageWidth,
        height: firstImg!.height / page40.pageHeight,
      };
      const snapped = snapNormalizedBoxToPlacement(
        normalizedFromPdf,
        page40.images,
        page40.pageWidth,
        page40.pageHeight,
      );
      expect(snapped).toEqual(firstImg);
    }, 60_000);
  });
});
