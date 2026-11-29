import { describe, expect, it } from "vitest";
import { demoSnapshot } from "./demo";

describe("演示穿搭关联", () => {
  it("每个 Look 的每个货号都有独立商品，不丢关联", () => {
    const availableCodes = new Set(demoSnapshot.products.map((product) => product.code));

    for (const look of demoSnapshot.looks) {
      const matched = look.productCodes.filter((code) => availableCodes.has(code));
      expect(matched, `${look.id} 存在未关联商品`).toHaveLength(look.productCodes.length);
    }
  });

  it("至少一套穿搭包含三件以上单品", () => {
    expect(demoSnapshot.looks.some((look) => look.productCodes.length >= 3)).toBe(true);
  });
});
