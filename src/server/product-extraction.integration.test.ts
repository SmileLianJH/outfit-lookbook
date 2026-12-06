import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractProductCodes } from "../domain/catalog";
import { extractImagePlacements } from "../domain/pdf-layout";
import { extractProductFromCell } from "../domain/product-extraction";

async function loadPdf() {
  const bytes = await readFile(join(process.cwd(), "参考PDF", "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf"));
  return pdfjs.getDocument({
    data: new Uint8Array(bytes),
    ...({ disableWorker: true } as object),
  } as never).promise;
}

describe("真实商品页解析", () => {
  it("一页 16 件商品都能获得价格、图片和色卡", async () => {
    const document = await loadPdf();
    const page = await document.getPage(22);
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
    const products = positions.map((position) =>
      extractProductFromCell({ code: position, texts: items, images }),
    );

    expect(products).toHaveLength(16);
    expect(products.every((product) => product.priceCents > 0)).toBe(true);
    expect(products.every((product) => Boolean(product.imageBox))).toBe(true);
    expect(products.every((product) => product.swatchBoxes.length > 0)).toBe(true);
  }, 30_000);
});
