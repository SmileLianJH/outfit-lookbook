import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Product } from "../domain/types";
import { ProductSheet } from "./ProductSheet";

const product: Product = {
  id: "product-1",
  code: "Q66BT8031",
  name: "简洁圆领 T 恤",
  priceCents: 39900,
  fabric: "100% 棉",
  description: "柔软亲肤的圆领 T 恤。",
  imageUrl: "/demo/Q66BT8031.webp",
  colors: [
    { id: "ivory", name: "本白", swatchUrl: "/demo/swatch-1.webp" },
    { id: "taupe", name: "栗茶褐", swatchUrl: "/demo/swatch-2.webp" },
  ],
};

describe("商品颜色选择", () => {
  it("打开商品选择时默认选中第一个颜色", () => {
    render(
      <ProductSheet
        product={product}
        open
        onClose={vi.fn()}
        onAdd={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "本白" })).toHaveClass("is-selected");
  });
});
