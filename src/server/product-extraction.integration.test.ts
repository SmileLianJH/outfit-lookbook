import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractProductCodes } from "../domain/catalog";
import { extractImagePlacements } from "../domain/pdf-layout";
import { extractProductFromCell } from "../domain/product-extraction";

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

async function loadPdf() {
  const bytes = await readFile(join(process.cwd(), "参考PDF", "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf"));
  return pdfjs.getDocument({
    data: new Uint8Array(bytes),
    wasmUrl: localWasmUrl,
    BinaryDataFactory: LocalPdfWasmFactory,
    ...({ disableWorker: true } as object),
  } as never).promise;
}

async function extractCatalogPageProducts(
  document: Awaited<ReturnType<typeof loadPdf>>,
  pageNumber: number,
) {
  const page = await document.getPage(pageNumber);
  const items = (await page.getTextContent()).items.flatMap((item) => {
    if (!("str" in item) || !("transform" in item) || !item.str.trim()) {
      return [];
    }
    return [
      {
        text: item.str.trim(),
        x: item.transform[4],
        y: item.transform[5],
      },
    ];
  });
  const operationList = await page.getOperatorList();
  const names = Object.fromEntries(
    Object.entries(pdfjs.OPS).map(([name, value]) => [value, name]),
  ) as Record<number, string>;
  const operations = operationList.fnArray.map((fn, index) => ({
    name: names[fn] ?? "",
    args: (operationList.argsArray[index] ?? []) as unknown[],
  }));
  const images = extractImagePlacements(operations, 5);
  const positions = items.flatMap((item) =>
    extractProductCodes(item.text).map((code) => ({ code, x: item.x, y: item.y })),
  );
  return positions.map((position) =>
    extractProductFromCell({
      code: position,
      codes: positions,
      texts: items,
      images,
    }),
  );
}

describe("真实商品页解析", () => {
  it("一页 16 件商品都能获得价格、图片和色卡", async () => {
    const document = await loadPdf();
    const products = await extractCatalogPageProducts(document, 19);

    expect(products).toHaveLength(16);
    expect(products.every((product) => product.priceCents > 0)).toBe(true);
    expect(products.every((product) => Boolean(product.imageBox))).toBe(true);
    expect(products.every((product) => product.swatchBoxes.length > 0)).toBe(true);
  }, 30_000);

  it("第 21 页相邻商品不会跨列串图（Z66BQ8181 与 V66BL8500）", async () => {
    const document = await loadPdf();
    const products = await extractCatalogPageProducts(document, 21);

    expect(products).toHaveLength(16);
    expect(products.every((product) => Boolean(product.imageBox))).toBe(true);

    const leftNeighbor = products.find((product) => product.code === "Z66BQ8090");
    const rightTarget = products.find((product) => product.code === "Z66BQ8181");
    expect(leftNeighbor?.imageBox?.x).toBeLessThan(920);
    expect(rightTarget?.imageBox?.x).toBeGreaterThan(1040);

    const slimLeft = products.find((product) => product.code === "V66BL8500");
    const slimRight = products.find((product) => product.code === "V66BL8501");
    expect(slimLeft?.imageBox?.x).toBeLessThan(210);
    expect(slimRight?.imageBox?.x).toBeGreaterThan(310);

    const uniqueBoxes = new Set(
      products.map((product) => `${product.imageBox!.x.toFixed(1)},${product.imageBox!.y.toFixed(1)}`),
    );
    expect(uniqueBoxes.size).toBe(16);
  }, 30_000);

  it("全本 12 个商品目录页的 169 件商品均能唯一命中同列主图", async () => {
    const document = await loadPdf();
    const catalogPages = [19, 20, 21, 22, 46, 47, 48, 49, 64, 65, 66, 72];
    let totalProducts = 0;

    for (const pageNumber of catalogPages) {
      const products = await extractCatalogPageProducts(document, pageNumber);
      totalProducts += products.length;
      expect(products.every((product) => Boolean(product.imageBox))).toBe(true);

      const uniqueBoxes = new Set(
        products.map((product) => `${product.imageBox!.x.toFixed(1)},${product.imageBox!.y.toFixed(1)}`),
      );
      expect(uniqueBoxes.size).toBe(products.length);
    }

    expect(totalProducts).toBe(169);
  }, 30_000);
});
