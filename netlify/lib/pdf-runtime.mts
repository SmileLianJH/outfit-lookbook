import { join } from "node:path";

type PdfWorkerModule = {
  WorkerMessageHandler: unknown;
};

let runtimePromise: Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | null = null;

export function getPdfWasmUrl(baseUrl?: string | URL) {
  if (baseUrl) return new URL("/pdfjs-wasm/", baseUrl).href;
  return `${join(process.cwd(), "public", "pdfjs-wasm").replaceAll("\\", "/")}/`;
}

export function loadPdfRuntime() {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const [pdfjs, workerModule] = await Promise.all([
        import("pdfjs-dist/legacy/build/pdf.mjs"),
        import("pdfjs-dist/legacy/build/pdf.worker.mjs"),
      ]);

      // PDF.js 在 Node.js 中会使用 fake worker；显式注册可避免部署后缺失 worker 文件。
      (globalThis as typeof globalThis & { pdfjsWorker?: unknown }).pdfjsWorker =
        workerModule satisfies PdfWorkerModule;
      return pdfjs;
    })();
  }

  return runtimePromise;
}
