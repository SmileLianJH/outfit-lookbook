import { readFile } from "node:fs/promises";
import { join } from "node:path";

type PdfWorkerModule = {
  WorkerMessageHandler: unknown;
};

let runtimePromise: Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | null = null;

type BinaryDataRequest = {
  kind: "cMapUrl" | "standardFontDataUrl" | "wasmUrl";
  filename: string;
};

export function getPdfWasmUrl(baseUrl?: string | URL) {
  if (baseUrl) return new URL("/pdfjs-wasm/", baseUrl).href;
  return `${join(process.cwd(), "public", "pdfjs-wasm").replaceAll("\\", "/")}/`;
}

export class PdfWasmBinaryDataFactory {
  private readonly wasmUrl: string;

  constructor({ wasmUrl }: { wasmUrl?: string | null }) {
    if (!wasmUrl) throw new Error("PDF.js 缺少 WASM 资源地址");
    this.wasmUrl = wasmUrl;
  }

  async fetch({ kind, filename }: BinaryDataRequest) {
    if (kind !== "wasmUrl") throw new Error(`不支持的 PDF.js 二进制资源：${kind}`);
    const url = `${this.wasmUrl}${filename}`;
    if (/^https?:\/\//i.test(url)) {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`WASM 资源加载失败：${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    }
    return new Uint8Array(await readFile(url));
  }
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
