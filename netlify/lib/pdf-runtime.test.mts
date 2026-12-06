import fs from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it } from "vitest";
import { extractProductCodes } from "../../src/domain/catalog";
import { extractImagePlacements } from "../../src/domain/pdf-layout";
import { extractProductFromCell } from "../../src/domain/product-extraction";
import {
  getPdfWasmUrl,
  loadPdfRuntime,
  PdfWasmBinaryDataFactory,
} from "./pdf-runtime.mts";

let wasmServer: Server | null = null;

afterEach(async () => {
  if (!wasmServer) return;
  await new Promise<void>((resolve) => wasmServer?.close(() => resolve()));
  wasmServer = null;
});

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
    const wasmDirectory = path.join(process.cwd(), "public", "pdfjs-wasm");
    wasmServer = createServer(async (request, response) => {
      const filename = decodeURIComponent(
        new URL(request.url ?? "/", "http://localhost").pathname.split("/").pop() ?? "",
      );
      if (!filename || filename.includes("..")) {
        response.writeHead(404).end();
        return;
      }
      try {
        const bytes = await fs.promises.readFile(path.join(wasmDirectory, filename));
        response.setHeader(
          "Content-Type",
          filename.endsWith(".wasm") ? "application/wasm" : "text/javascript",
        );
        response.end(bytes);
      } catch {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => wasmServer?.listen(0, "127.0.0.1", resolve));
    const address = wasmServer.address();
    if (!address || typeof address === "string") throw new Error("WASM 测试服务启动失败");
    const wasmUrl = `http://127.0.0.1:${address.port}/`;

    const sourcePath = path.join(process.cwd(), "参考PDF", "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf");
    const bytes = new Uint8Array(fs.readFileSync(sourcePath));
    const pdfjs = await loadPdfRuntime();
    const pdf = await pdfjs.getDocument({
      data: bytes,
      disableWorker: true,
      wasmUrl,
      BinaryDataFactory: PdfWasmBinaryDataFactory,
    } as never).promise;
    const page = await pdf.getPage(19);
    const items = (await page.getTextContent()).items
      .filter((item) => "str" in item)
      .map((item) => ({
        text: item.str.trim(),
        x: item.transform[4],
        y: item.transform[5],
      }));
    const code = items
      .flatMap((item) =>
        extractProductCodes(item.text).map((value) => ({
          code: value,
          x: item.x,
          y: item.y,
        })),
      )
      .find((item) => item.code === "A66BM8010");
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

    expect(product.swatchBoxes.length).toBeGreaterThan(0);
    const swatchBox = product.swatchBoxes[0];
    const swatchX = Math.floor((swatchBox.x / sourcePage.width) * canvas.width);
    const swatchY = Math.floor(
      ((sourcePage.height - swatchBox.y - swatchBox.height) / sourcePage.height) *
        canvas.height,
    );
    const swatchWidth = Math.max(
      1,
      Math.floor((swatchBox.width / sourcePage.width) * canvas.width),
    );
    const swatchHeight = Math.max(
      1,
      Math.floor((swatchBox.height / sourcePage.height) * canvas.height),
    );
    const swatch = createCanvas(swatchWidth, swatchHeight);
    swatch
      .getContext("2d")
      .drawImage(
        canvas,
        swatchX,
        swatchY,
        swatchWidth,
        swatchHeight,
        0,
        0,
        swatchWidth,
        swatchHeight,
      );
    const swatchPixels = swatch
      .getContext("2d")
      .getImageData(0, 0, swatchWidth, swatchHeight).data;
    let visibleSwatchPixels = 0;
    for (let index = 0; index < swatchPixels.length; index += 4) {
      if (swatchPixels[index + 3] > 16) visibleSwatchPixels += 1;
    }
    expect(visibleSwatchPixels).toBeGreaterThan(10);
  });
});
