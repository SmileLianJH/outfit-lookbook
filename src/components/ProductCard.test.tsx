import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Product } from "../domain/types";
import { ProductCard } from "./ProductCard";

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

describe("商品卡信息", () => {
  it("在每个色卡下直接显示颜色名称", () => {
    render(<ProductCard product={product} onSelect={vi.fn()} />);

    expect(screen.getByText("本白")).toBeInTheDocument();
    expect(screen.getByText("栗茶褐")).toBeInTheDocument();
  });

  it("使用加号作为新增操作标记", () => {
    const { container } = render(<ProductCard product={product} onSelect={vi.fn()} />);

    expect(container.querySelector('[data-action-icon="plus"]')).toBeInTheDocument();
  });
});
