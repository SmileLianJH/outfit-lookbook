import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractProductCodes } from "../domain/catalog";

describe("参考手册 PDF 集成解析", () => {
  it("能从全部 72 页中提取 169 个唯一货号", async () => {
    const bytes = await readFile(join(process.cwd(), "参考PDF", "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf"));
    const document = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      ...({ disableWorker: true } as object),
    } as never).promise;
    const codes = new Set<string>();

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .filter((item) => "str" in item)
        .map((item) => item.str)
        .join(" ");
      for (const code of extractProductCodes(text)) codes.add(code);
    }

    expect(document.numPages).toBe(72);
    expect(codes.size).toBe(169);
  }, 30_000);
});
