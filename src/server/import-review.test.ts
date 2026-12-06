import { describe, expect, it } from "vitest";
import {
  collectMissingLookProducts,
  shouldUseCatalogAi,
  shouldRefreshProductAsset,
} from "./import-review";

describe("导入校对结果整理", () => {
  it("只在全部商品处理结束后返回真正缺失的穿搭货号", () => {
    const missing = collectMissingLookProducts(
      [
        { pageNumber: 3, productCodes: ["A66BM8010", "MISSING01", "MISSING01"] },
        { pageNumber: 14, productCodes: ["Q66BK8122", "missing01"] },
      ],
      ["A66BM8010", "Q66BK8122"],
    );

    expect(missing).toEqual([
      { pageNumber: 3, code: "MISSING01" },
      { pageNumber: 14, code: "MISSING01" },
    ]);
  });

  it("只有同一来源 PDF 重新处理时才替换商品图片", () => {
    expect(shouldRefreshProductAsset("document-a", "document-a")).toBe(true);
    expect(shouldRefreshProductAsset("document-a", "document-b")).toBe(false);
  });

  it("已完成 PDF 重建图片时跳过已有商品的视觉模型调用", () => {
    expect(shouldUseCatalogAi(true, true, true)).toBe(false);
  });

  it("新商品或新 PDF 仍需要使用视觉模型补全资料", () => {
    expect(shouldUseCatalogAi(false, true, true)).toBe(true);
    expect(shouldUseCatalogAi(true, false, true)).toBe(true);
    expect(shouldUseCatalogAi(true, true, false)).toBe(false);
  });
});
