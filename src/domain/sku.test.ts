import { describe, expect, it } from "vitest";
import {
  extractAnchoredProductCodes,
  extractUniversalProductCodes,
  learnDocumentSkuProfile,
} from "./sku";

describe("多品牌通用货号识别", () => {
  it("支持 i-nlife 9/10位、拉素数字开头、GURUI 尾字母 R 货号", () => {
    const text = [
      "毛衫 A66BM8010 牛仔裤 V66BK8100",
      "双面呢 Q510AN7161 外套 Y612B2030 裤子 M612BK2221",
      "外套：1LCJHH6087 颜色：高雅黑 价格：599",
      "款号：G61XM0077R 2026S LOOKBOOK 12B-1 6B-1",
    ].join("\n");

    const codes = extractUniversalProductCodes(text);

    expect(codes).toEqual(
      expect.arrayContaining([
        "A66BM8010",
        "V66BK8100",
        "Q510AN7161",
        "Y612B2030",
        "M612BK2221",
        "1LCJHH6087",
        "G61XM0077R",
      ]),
    );
    expect(codes).not.toContain("2026S");
    expect(codes).not.toContain("LOOKBOOK");
    expect(codes).not.toContain("12B-1");
  });

  it("能从锚定货号自学习文档货号模板并过滤噪音", () => {
    const pages = [
      "外套：1LCJHH6087 半裙：1LCJDH5559 裤子：1LCJHY4079",
      "衬衫：1LCJDC3562 2026AW ABC123456789",
    ];
    const profile = learnDocumentSkuProfile(pages);

    expect(profile).toEqual({
      minLength: 10,
      maxLength: 10,
      shapes: ["DLLLLLDDDD"],
    });
    expect(extractAnchoredProductCodes(pages[0])).toEqual([
      "1LCJHH6087",
      "1LCJDH5559",
      "1LCJHY4079",
    ]);
    expect(extractUniversalProductCodes("1LCJWC4002 ABC123456789", profile)).toEqual([
      "1LCJWC4002",
    ]);
  });
});
