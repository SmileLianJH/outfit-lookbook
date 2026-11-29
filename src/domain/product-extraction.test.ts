import { describe, expect, it } from "vitest";
import { extractProductFromCell } from "./product-extraction";

describe("商品单元格解析", () => {
  it("从货号附近颜色、面料、价格与说明生成商品字段", () => {
    const product = extractProductFromCell({
      code: { code: "Q66BB8125", x: 36.8, y: 582.8 },
      category: "吊带",
      texts: [
        { text: "颜色", x: 36.9, y: 529.4 },
        { text: "米白 / 黑茶褐", x: 61.6, y: 529.4 },
        { text: "面料", x: 36.9, y: 509.4 },
        { text: "61% 天丝 39% 人丝", x: 59.4, y: 509.4 },
        { text: "价格", x: 36.9, y: 489.4 },
        { text: "559", x: 61.6, y: 489.4 },
        { text: "FAB", x: 36.9, y: 469.4 },
        { text: "天丝人丝材质，轻盈柔滑。", x: 59, y: 469.4 },
      ],
      images: [
        { x: 38.8, y: 597.7, width: 112, height: 133 },
        { x: 38.8, y: 551.8, width: 24, height: 24 },
        { x: 68.9, y: 551.8, width: 24, height: 24 },
      ],
    });

    expect(product).toMatchObject({
      code: "Q66BB8125",
      name: "吊带",
      priceCents: 55900,
      fabric: "61% 天丝 39% 人丝",
      description: "天丝人丝材质，轻盈柔滑。",
    });
    expect(product.imageBox).toEqual({ x: 38.8, y: 597.7, width: 112, height: 133 });
    expect(product.swatchBoxes).toHaveLength(2);
  });
});
