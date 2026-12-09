import { describe, expect, it } from "vitest";
import {
  classifyPdfPage,
  extractProductCodes,
  buildLookPanels,
  groupCodesByPageHalf,
  linkLooksToProducts,
  mergeEquivalentLooks,
} from "./catalog";

describe("PDF 货号与页面识别", () => {
  it("从文本中稳定提取去重货号", () => {
    expect(
      extractProductCodes(
        "马甲 V66BB8358，连衣裙 Y66BM8395。重复 V66BB8358 和 Q66BK8138",
      ),
    ).toEqual(["V66BB8358", "Y66BM8395", "Q66BK8138"]);
  });

  it("根据坐标把货号分到左右穿搭", () => {
    const groups = groupCodesByPageHalf(
      [
        { code: "V66BB8358", x: 50 },
        { code: "Y66BM8395", x: 80 },
        { code: "Q66BK8138", x: 730 },
      ],
      1207,
    );

    expect(groups.left).toEqual(["V66BB8358", "Y66BM8395"]);
    expect(groups.right).toEqual(["Q66BK8138"]);
  });

  it("按货号和图片特征区分商品页与穿搭页", () => {
    expect(
      classifyPdfPage({
        codes: ["A", "B", "C", "D"],
        largeImageCount: 0,
        productImageCount: 12,
        textCharacters: 1800,
      }),
    ).toBe("catalog");

    expect(
      classifyPdfPage({
        codes: ["V66BB8358"],
        largeImageCount: 2,
        productImageCount: 0,
        textCharacters: 90,
      }),
    ).toBe("look");
  });

  it("通过货号建立穿搭与商品关联并报告缺失项", () => {
    const linked = linkLooksToProducts(
      [
        { id: "look-1", productCodes: ["V66BB8358", "Y66BM8395"] },
        { id: "look-2", productCodes: ["MISSING001"] },
      ],
      [
        { code: "V66BB8358" },
        { code: "Y66BM8395" },
        { code: "ONLY-DETAIL" },
      ],
    );

    expect(linked.looks[0].productCodes).toEqual(["V66BB8358", "Y66BM8395"]);
    expect(linked.missingCodes).toEqual(["MISSING001"]);
    expect(linked.detailOnlyCodes).toEqual(["ONLY-DETAIL"]);
  });

  it("相同货号组合的穿搭合并为一个并保留全部图片", () => {
    const merged = mergeEquivalentLooks([
      {
        id: "look-a",
        sourceDocumentId: "doc-1",
        collectionName: "6B-1",
        imageUrl: "/look-a.webp",
        pageNumber: 6,
        productCodes: ["Q66BT8031", "V66BM8098"],
      },
      {
        id: "look-b",
        sourceDocumentId: "doc-1",
        collectionName: "6B-1",
        imageUrl: "/look-b.webp",
        pageNumber: 7,
        productCodes: ["V66BM8098", "Q66BT8031"],
      },
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0].images?.map((image) => image.url)).toEqual([
      "/look-a.webp",
      "/look-b.webp",
    ]);
    expect(merged[0].memberIds).toEqual(["look-a", "look-b"]);
  });

  it("按图片与附近货号生成穿搭分组，多个货号只算一个 Look", () => {
    const panels = buildLookPanels({
      codes: [
        { code: "V66BM8053", x: 50, y: 80 },
        { code: "V66BL8501", x: 50, y: 70 },
        { code: "Q66BK8138", x: 900, y: 80 },
      ],
      images: [
        { x: 20, y: 100, width: 520, height: 700 },
        { x: 650, y: 100, width: 520, height: 700 },
      ],
    });

    expect(panels).toHaveLength(2);
    expect(panels[0].productCodes).toEqual(["V66BM8053", "V66BL8501"]);
    expect(panels[0].images).toEqual([{ x: 20, y: 100, width: 520, height: 700 }]);
    expect(panels[1].productCodes).toEqual(["Q66BK8138"]);
  });

  it("一个货号组合配多张图时合并为同一 Look 的多张图片", () => {
    const panels = buildLookPanels({
      codes: [{ code: "V66BB8358", x: 50, y: 80 }],
      images: [
        { x: 20, y: 100, width: 520, height: 700 },
        { x: 650, y: 100, width: 520, height: 700 },
      ],
    });

    expect(panels).toHaveLength(1);
    expect(panels[0].images).toHaveLength(2);
    expect(panels[0].images[0]).toEqual({ x: 20, y: 100, width: 520, height: 700 });
  });

  it("左侧大图无货号、右侧穿搭图下方有货号时，右侧穿搭图优先成为主图而不被左侧大图抢占", () => {
    const panels = buildLookPanels({
      codes: [
        { code: "Y59AN7037", x: 760, y: 120 },
        { code: "Y59BM7191", x: 760, y: 95 },
        { code: "Y59BK7267", x: 760, y: 70 },
      ],
      images: [
        { x: 0, y: 0, width: 680, height: 900 },
        { x: 740, y: 200, width: 320, height: 560 },
      ],
    });

    expect(panels).toHaveLength(1);
    expect(panels[0].productCodes).toEqual(["Y59AN7037", "Y59BM7191", "Y59BK7267"]);
    expect(panels[0].images[0]).toEqual({ x: 740, y: 200, width: 320, height: 560 });
  });
});
