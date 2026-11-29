import { describe, expect, it } from "vitest";
import { extractImagePlacements } from "./pdf-layout";

describe("PDF 图片坐标", () => {
  it("按变换矩阵提取图片区域并过滤小图标", () => {
    const images = extractImagePlacements(
      [
        { name: "save", args: [] },
        { name: "transform", args: [100, 0, 0, 200, 30, 40] },
        { name: "paintImageXObject", args: ["large", 500, 700] },
        { name: "restore", args: [] },
        { name: "transform", args: [10, 0, 0, 10, 5, 5] },
        { name: "paintImageXObject", args: ["small", 50, 50] },
      ],
      40,
    );

    expect(images).toEqual([{ x: 30, y: 40, width: 100, height: 200 }]);
  });
});
