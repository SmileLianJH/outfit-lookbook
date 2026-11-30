import fs from "node:fs";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { extractProductCodes } from "../../src/domain/catalog";
import { extractImagePlacements } from "../../src/domain/pdf-layout";
import { extractProductFromCell } from "../../src/domain/product-extraction";
import { getPdfWasmUrl, loadPdfRuntime } from "./pdf-runtime.mts";

describe("PDF.js 运行时", () => {
  it("后台函数通过站点静态路径加载 WASM", () => {
    expect(
      getPdfWasmUrl("https://outfit-lookbook.netlify.app/api/internal/process-import"),
    ).toBe("https://outfit-lookbook.netlify.app/pdfjs-wasm/");
  });

  it("加载主模块和 worker 后可以读取 PDF 页面", async () => {
    const document = await PDFDocument.create();
    document.addPage([200, 300]);
    const bytes = await document.save();

    const pdfjs = await loadPdfRuntime();
    const pdf = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      wasmUrl: getPdfWasmUrl(),
      ...({ disableWorker: true } as object),
    } as never).promise;

    expect(pdf.numPages).toBe(1);
  });

  it("使用 OpenJPEG WASM 解码 PDF 中的 JPEG2000 商品图", async () => {
    const sourcePath = path.join(process.cwd(), "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf");
    const bytes = new Uint8Array(fs.readFileSync(sourcePath));
    const pdfjs = await loadPdfRuntime();
    const pdf = await pdfjs.getDocument({
      data: bytes,
      disableWorker: true,
      wasmUrl: getPdfWasmUrl(),
    } as never).promise;
    const page = await pdf.getPage(23);
    const textContent = await page.getTextContent();
    const items = textContent.items
      .filter((item) => "str" in item)
      .map((item) => ({
        text: item.str.trim(),
        x: item.transform[4],
        y: item.transform[5],
      }));
    const opList = await page.getOperatorList();
    const opNames = Object.fromEntries(
      Object.entries(pdfjs.OPS).map(([name, value]) => [value, name]),
    ) as Record<number, string>;
    const images = extractImagePlacements(
      opList.fnArray.map((fn, index) => ({
        name: opNames[fn] ?? "",
        args: (opList.argsArray[index] ?? []) as unknown[],
      })),
      5,
    );
    const code = items
      .flatMap((item) =>
        extractProductCodes(item.text).map((value) => ({
          code: value,
          x: item.x,
          y: item.y,
        })),
      )
      .find((item) => item.code === "A66BM8005");
    expect(code).toBeDefined();
    const product = extractProductFromCell({
      code: code!,
      texts: items,
      images,
    });
    expect(product.imageBox).not.toBeNull();

    const viewport = page.getViewport({ scale: 1.6 });
    const canvas = createCanvas(
      Math.round(viewport.width),
      Math.round(viewport.height),
    );
    await page.render({
      canvasContext: canvas.getContext("2d"),
      viewport,
      canvas: canvas as never,
    }).promise;
    const sourcePage = page.getViewport({ scale: 1 });
    const box = product.imageBox!;
    const sx = Math.floor((box.x / sourcePage.width) * canvas.width);
    const sy = Math.floor(
      ((sourcePage.height - box.y - box.height) / sourcePage.height) *
        canvas.height,
    );
    const sw = Math.max(1, Math.floor((box.width / sourcePage.width) * canvas.width));
    const sh = Math.max(
      1,
      Math.floor((box.height / sourcePage.height) * canvas.height),
    );
    const crop = createCanvas(sw, sh);
    crop.getContext("2d").drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    const pixels = crop.getContext("2d").getImageData(0, 0, sw, sh).data;
    let visiblePixels = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const luminance =
        pixels[index] * 0.299 +
        pixels[index + 1] * 0.587 +
        pixels[index + 2] * 0.114;
      if (pixels[index + 3] > 16 && luminance < 235) visiblePixels += 1;
    }
    expect(visiblePixels).toBeGreaterThan(500);
  });
});
