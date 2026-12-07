import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CartState } from "../domain/cart";
import type { Product } from "../domain/types";
import { CartDrawer } from "./CartDrawer";

const product: Product = {
  id: "product-v66bl8501",
  code: "V66BL8501",
  name: "垂坠长袖连衣裙",
  priceCents: 79900,
  fabric: "100% 聚酯纤维",
  description: "轻盈垂坠的秋季连衣裙。",
  imageUrl: "/demo/V66BL8501.webp",
  colors: [
    {
      id: "navy",
      name: "航海深蓝",
      swatchUrl: "/demo/V66BL8501-swatch.webp",
    },
  ],
};

const cart: CartState = {
  version: 1,
  items: [
    {
      id: "V66BL8501::航海深蓝::S",
      code: product.code,
      colorName: "航海深蓝",
      size: "S",
      priceCents: product.priceCents,
      quantity: 2,
    },
  ],
};

describe("购物清单商品信息", () => {
  it("同时显示单品图和当前颜色色卡", () => {
    render(
      <CartDrawer
        open
        title="i-nlife 2026 秋"
        cart={cart}
        products={[product]}
        onClose={vi.fn()}
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(screen.getByRole("img", { name: "V66BL8501 商品图" })).toHaveAttribute(
      "src",
      product.imageUrl,
    );
    expect(screen.getByRole("img", { name: "航海深蓝色卡" })).toHaveAttribute(
      "src",
      product.colors[0].swatchUrl,
    );
  });

  it("点击清空清单会触发 onClear 回调", () => {
    const onClear = vi.fn();
    render(
      <CartDrawer
        open
        title="i-nlife 2026 秋"
        cart={cart}
        products={[product]}
        onClose={vi.fn()}
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
        onClear={onClear}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "清空清单" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
