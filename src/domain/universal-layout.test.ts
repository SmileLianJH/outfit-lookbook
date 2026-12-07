import { describe, expect, it } from "vitest";
import {
  classifyPageImages,
  classifyUniversalPage,
  countStructuredProductSignals,
} from "./universal-layout";

describe("通用4模式版面分类", () => {
  it("忽略整页背景底图并按页面比例区分大图、单品小图与色卡", () => {
    const result = classifyPageImages(
      [
        { x: 0, y: 0, width: 1191, height: 808 }, // full-page background
        { x: 72, y: 199, width: 193, height: 523 }, // model look
        { x: 83, y: 133, width: 53, height: 75 }, // hybrid product thumb
        { x: 38, y: 551, width: 24, height: 24 }, // swatch
      ],
      1191,
      808,
    );

    expect(result.largeImages).toHaveLength(1);
    expect(result.productImages).toHaveLength(1);
    expect(result.swatchImages).toHaveLength(1);
  });

  it("能准确区分 separate_look / separate_catalog / hybrid_spread / vision_required", () => {
    expect(
      classifyUniversalPage({
        codes: [],
        largeImageCount: 2,
        productImageCount: 0,
        textCharacters: 0,
      }),
    ).toBe("vision_required");

    expect(
      classifyUniversalPage({
        codes: ["1LCJHH6087", "1LCJDH5559"],
        largeImageCount: 2,
        productImageCount: 4,
        textCharacters: 600,
        structuredFieldCount: countStructuredProductSignals("颜色：高雅黑 价格：599 颜色：高雅黑 价格：499"),
      }),
    ).toBe("hybrid_spread");

    expect(
      classifyUniversalPage({
        codes: ["A66BM8010", "V66BK8100"],
        largeImageCount: 0,
        productImageCount: 8,
        textCharacters: 1200,
      }),
    ).toBe("separate_catalog");

    expect(
      classifyUniversalPage({
        codes: ["A66BM8010", "V66BK8100"],
        largeImageCount: 2,
        productImageCount: 0,
        textCharacters: 60,
      }),
    ).toBe("separate_look");
  });
});
