import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { loadPdfRuntime } from "./pdf-runtime.mts";

describe("PDF.js 运行时", () => {
  it("加载主模块和 worker 后可以读取 PDF 页面", async () => {
    const document = await PDFDocument.create();
    document.addPage([200, 300]);
    const bytes = await document.save();

    const pdfjs = await loadPdfRuntime();
    const pdf = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      ...({ disableWorker: true } as object),
    } as never).promise;

    expect(pdf.numPages).toBe(1);
  });
});
