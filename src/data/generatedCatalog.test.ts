import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PublishedSnapshot } from "../domain/types";

describe("完整 PDF 演示目录", () => {
  it("覆盖整本手册的 105 套穿搭和 169 件商品", async () => {
    const snapshot = JSON.parse(
      await readFile(join(process.cwd(), "public/demo/generated/catalog.json"), "utf8"),
    ) as PublishedSnapshot;

    expect(snapshot.looks).toHaveLength(105);
    expect(snapshot.products).toHaveLength(169);
    expect(snapshot.looks.reduce((total, look) => total + (look.images?.length ?? 1), 0)).toBe(
      113,
    );
  });

  it("每个 Look 关联的商品数量与货号数量完全一致", async () => {
    const snapshot = JSON.parse(
      await readFile(join(process.cwd(), "public/demo/generated/catalog.json"), "utf8"),
    ) as PublishedSnapshot;
    const productCodes = new Set(snapshot.products.map((product) => product.code));

    for (const look of snapshot.looks) {
      expect(look.productCodes.length, `${look.id} 至少应关联一个商品`).toBeGreaterThan(0);
      expect(
        look.productCodes.filter((code) => productCodes.has(code)),
        `${look.id} 的货号未全部生成商品`,
      ).toHaveLength(look.productCodes.length);
    }
  });

  it("用户提供的双货号穿搭被完整保留", async () => {
    const snapshot = JSON.parse(
      await readFile(join(process.cwd(), "public/demo/generated/catalog.json"), "utf8"),
    ) as PublishedSnapshot;
    const look = snapshot.looks.find((item) =>
      item.productCodes.includes("V66BM8053") && item.productCodes.includes("V66BL8501"),
    );

    expect(look?.productCodes).toEqual(["V66BM8053", "V66BL8501"]);
  });
});
