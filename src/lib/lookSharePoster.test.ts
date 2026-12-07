import { describe, expect, it } from "vitest";
import { computeSharePosterLayout } from "./lookSharePoster";

describe("穿搭分享海报排版计算", () => {
  it("1 件单品时使用单列宽卡布局", () => {
    const layout = computeSharePosterLayout(1);
    expect(layout.width).toBe(1080);
    expect(layout.cardRects).toHaveLength(1);
    expect(layout.cardRects[0].width).toBe(1080 - 44 * 2);
  });

  it("多件单品时使用两列网格并随行数自动拉高画布", () => {
    const twoItems = computeSharePosterLayout(2);
    const fourItems = computeSharePosterLayout(4);

    expect(twoItems.cardRects).toHaveLength(2);
    expect(twoItems.cardRects[0].y).toBe(twoItems.cardRects[1].y);
    expect(twoItems.cardRects[1].x).toBeGreaterThan(twoItems.cardRects[0].x);

    expect(fourItems.cardRects).toHaveLength(4);
    expect(fourItems.cardRects[2].y).toBeGreaterThan(fourItems.cardRects[0].y);
    expect(fourItems.height).toBeGreaterThan(twoItems.height);
  });
});
