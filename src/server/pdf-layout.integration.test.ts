import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  buildLookPanels,
  classifyPdfPage,
  extractProductCodes,
} from "../domain/catalog";
import { extractImagePlacements } from "../domain/pdf-layout";

async function inspectPage(document: Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>, pageNumber: number) {
  const page = await document.getPage(pageNumber);
  const items = (await page.getTextContent()).items.filter(
    (item) => "str" in item && Boolean(item.str.trim()),
  ) as Array<{ str: string; transform: number[] }>;
  const operationList = await page.getOperatorList();
  const names = Object.fromEntries(
    Object.entries(pdfjs.OPS).map(([name, value]) => [value, name]),
  ) as Record<number, string>;
  const operations = operationList.fnArray.map((fn, index) => ({
    name: names[fn] ?? "",
    args: (operationList.argsArray[index] ?? []) as unknown[],
  }));
  const codes = items.flatMap((item) =>
    extractProductCodes(item.str).map((code) => ({
      code,
      x: item.transform[4],
      y: item.transform[5],
    })),
  );
  return buildLookPanels({
    codes,
    images: extractImagePlacements(operations, 100),
  });
}

describe("真实 PDF 穿搭与图片分组", () => {
  it("四图四货号页面生成四个 Look，每套货号不串位", async () => {
    const bytes = await readFile(join(process.cwd(), "参考PDF", "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf"));
    const document = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      ...({ disableWorker: true } as object),
    } as never).promise;
    const panels = await inspectPage(document, 35);

    expect(panels).toHaveLength(4);
    expect(panels.every((panel) => panel.images.length === 1)).toBe(true);
  }, 30_000);

  it("同一穿搭的两张图片合并在一个 Look 内", async () => {
    const bytes = await readFile(join(process.cwd(), "参考PDF", "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf"));
    const document = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      ...({ disableWorker: true } as object),
    } as never).promise;
    const panels = await inspectPage(document, 10);

    expect(panels).toHaveLength(1);
    expect(panels[0].images).toHaveLength(2);
    expect(panels[0].productCodes).toEqual([
      "V66BB8358",
      "Y66BM8395",
      "V66BL8252",
      "Q66BK8138",
    ]);
  }, 30_000);

  it("四图八货号页面识别为穿搭页而不是商品目录", async () => {
    const bytes = await readFile(join(process.cwd(), "参考PDF", "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf"));
    const document = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      ...({ disableWorker: true } as object),
    } as never).promise;
    const page = await document.getPage(35);
    const items = (await page.getTextContent()).items.filter(
      (item) => "str" in item && Boolean(item.str.trim()),
    );
    const text = items.map((item) => ("str" in item ? item.str : "")).join(" ");
    const codes = extractProductCodes(text);
    const operationList = await page.getOperatorList();
    const names = Object.fromEntries(
      Object.entries(pdfjs.OPS).map(([name, value]) => [value, name]),
    ) as Record<number, string>;
    const operations = operationList.fnArray.map((fn, index) => ({
      name: names[fn] ?? "",
      args: (operationList.argsArray[index] ?? []) as unknown[],
    }));
    const images = extractImagePlacements(operations, 5);
    const productImages = images.filter(
      (image) => image.width >= 80 && image.width < 175 && image.height >= 90,
    );
    const largeImages = images.filter((image) => image.width >= 250);

    expect(
      classifyPdfPage({
        codes,
        productImageCount: productImages.length,
        largeImageCount: largeImages.length,
        textCharacters: text.length,
      }),
    ).toBe("look");
  }, 30_000);

  it("整本手册解析出 105 套穿搭和 158 个关联货号", async () => {
    const bytes = await readFile(join(process.cwd(), "参考PDF", "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf"));
    const document = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      ...({ disableWorker: true } as object),
    } as never).promise;
    const lookPages = [
      ...Array.from({ length: 19 }, (_, index) => index + 3),
      ...Array.from({ length: 23 }, (_, index) => index + 28),
      ...Array.from({ length: 15 }, (_, index) => index + 57),
      ...Array.from({ length: 5 }, (_, index) => index + 76),
    ];
    const panels = (
      await Promise.all(lookPages.map((pageNumber) => inspectPage(document, pageNumber)))
    ).flat();

    expect(panels).toHaveLength(105);
    expect(new Set(panels.flatMap((panel) => panel.productCodes)).size).toBe(158);
    expect(panels.every((panel) => panel.images.length > 0)).toBe(true);
  }, 30_000);
});
