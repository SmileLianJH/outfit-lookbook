import { describe, expect, it } from "vitest";
import { resolveReprocessStart } from "./import-reprocess";

describe("PDF 重新处理起点", () => {
  it("已完成的目录重新处理时从第一页开始", () => {
    expect(
      resolveReprocessStart("review", {
        nextPageNumber: 85,
        nextLookIndex: 0,
        label: "第 84 页已完成",
      }),
    ).toEqual({
      startPage: 1,
      startLookIndex: 0,
      restartFromBeginning: true,
    });
  });

  it("失败或中断的任务仍从最后检查点继续", () => {
    expect(
      resolveReprocessStart("failed", {
        nextPageNumber: 57,
        nextLookIndex: 2,
        label: "第 57 页完成第 2 套",
      }),
    ).toEqual({
      startPage: 57,
      startLookIndex: 2,
      restartFromBeginning: false,
    });
  });
});
