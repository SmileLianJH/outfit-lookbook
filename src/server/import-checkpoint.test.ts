import { describe, expect, it } from "vitest";
import {
  lookAssetKey,
  nextLookCheckpoint,
  nextPageCheckpoint,
  shouldSkipLook,
} from "./import-checkpoint";

describe("PDF 导入检查点", () => {
  it("每完成一套穿搭就把记忆点推进到同一页的下一套", () => {
    expect(nextLookCheckpoint(12, 2)).toEqual({
      nextPageNumber: 12,
      nextLookIndex: 3,
      label: "第 12 页完成第 3 套",
    });
  });

  it("整页完成后从下一页第一套继续", () => {
    expect(nextPageCheckpoint(12)).toEqual({
      nextPageNumber: 13,
      nextLookIndex: 0,
      label: "第 12 页已完成",
    });
  });

  it("恢复时跳过当前页已经处理过的穿搭", () => {
    expect(shouldSkipLook(20, 0, 20, 2)).toBe(true);
    expect(shouldSkipLook(20, 2, 20, 2)).toBe(false);
    expect(shouldSkipLook(21, 0, 20, 2)).toBe(false);
  });

  it("穿搭图片使用文档级稳定键，重新处理不会产生新键", () => {
    expect(lookAssetKey("document-1", 8, 2, 0)).toBe(
      "looks/document-1/p8-2-0.webp",
    );
  });
});
