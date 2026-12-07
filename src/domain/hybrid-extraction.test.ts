import { describe, expect, it } from "vitest";
import { extractHybridSpread } from "./hybrid-extraction";

describe("同页混合式版面提取（如拉素画册）", () => {
  it("能在同一跨页中提取模特穿搭与下方单品图并完成空间归属", () => {
    const result = extractHybridSpread({
      pageWidth: 1191,
      pageHeight: 780,
      images: [
        { x: -1, y: -2, width: 604, height: 783 }, // editorial left backdrop (no products underneath)
        { x: 658, y: 200, width: 236, height: 541 }, // look 1
        { x: 877, y: 211, width: 223, height: 532 }, // look 2
        { x: 681, y: 132, width: 60, height: 81 }, // product 1 thumb
        { x: 778, y: 136, width: 60, height: 77 }, // product 2 thumb
        { x: 923, y: 134, width: 71, height: 85 }, // product 3 thumb
        { x: 1023, y: 131, width: 79, height: 79 }, // product 4 thumb
      ],
      texts: [
        { text: "衬衫：1LCJDY3560", x: 676, y: 124 },
        { text: "颜色：云白色", x: 676, y: 114 },
        { text: "价格：769", x: 676, y: 107 },
        { text: "两件套女神版衬衫", x: 676, y: 95 },
        { text: "半裙：1LCJHH5588", x: 781, y: 124 },
        { text: "颜色：高雅黑", x: 781, y: 114 },
        { text: "价格：599", x: 781, y: 107 },
        { text: "异材拼接醋酸半裙", x: 782, y: 95 },
        { text: "毛衫：1LCJWS1085", x: 930, y: 124 },
        { text: "颜色：午夜蓝条", x: 930, y: 114 },
        { text: "价格：599", x: 930, y: 107 },
        { text: "半裙：1LCJHH5587", x: 1035, y: 124 },
        { text: "颜色：高雅黑", x: 1035, y: 114 },
        { text: "价格：539", x: 1035, y: 107 },
      ],
    });

    expect(result.products).toHaveLength(4);
    expect(result.products.every((p) => p.priceCents > 0 && p.imageBox !== null)).toBe(true);
    expect(result.products[0]).toMatchObject({
      code: "1LCJDY3560",
      name: "衬衫",
      priceCents: 76900,
      colorNames: ["云白色"],
    });

    expect(result.looks).toHaveLength(2);
    expect(result.looks[0].productCodes).toEqual(["1LCJDY3560", "1LCJHH5588"]);
    expect(result.looks[1].productCodes).toEqual(["1LCJWS1085", "1LCJHH5587"]);
  });
});
