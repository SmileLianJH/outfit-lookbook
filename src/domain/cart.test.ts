import { describe, expect, it } from "vitest";
import {
  addCartItem,
  createCartState,
  formatCartForClipboard,
  getCartStats,
  removeCartItem,
  updateCartQuantity,
} from "./cart";
import type { CartProductInput } from "./types";

const product: CartProductInput = {
  code: "V66BB8358",
  priceCents: 93900,
  colorName: "极地浅金",
  size: "M",
};

describe("购物车", () => {
  it("按货号、颜色和尺码合并数量", () => {
    const first = addCartItem(createCartState(), product, 1);
    const second = addCartItem(first, { ...product, size: "M" }, 2);

    expect(second.items).toHaveLength(1);
    expect(second.items[0].quantity).toBe(3);
  });

  it("不同尺码作为独立购物车项", () => {
    const first = addCartItem(createCartState(), product, 1);
    const second = addCartItem(first, { ...product, size: "L" }, 1);

    expect(second.items).toHaveLength(2);
  });

  it("统计总件数和总金额", () => {
    let cart = addCartItem(createCartState(), product, 2);
    cart = addCartItem(cart, { ...product, size: "L", priceCents: 59900 }, 1);

    expect(getCartStats(cart)).toEqual({
      totalQuantity: 3,
      totalCents: 247700,
    });
  });

  it("更新数量为零时移除项目", () => {
    const cart = addCartItem(createCartState(), product, 1);
    const updated = updateCartQuantity(cart, cart.items[0].id, 0);

    expect(updated.items).toHaveLength(0);
  });

  it("按指定文本格式输出购物清单", () => {
    const cart = addCartItem(createCartState(), product, 2);
    const text = formatCartForClipboard("i-nlife 2026 秋", cart);

    expect(text).toContain("i-nlife 2026 秋");
    expect(text).toContain("V66BB8358｜极地浅金｜M｜¥939｜×2");
    expect(text).toContain("合计：¥1,878");
    expect(text).toContain("共 2 件");
  });

  it("可以移除指定项目", () => {
    const cart = addCartItem(createCartState(), product, 1);
    expect(removeCartItem(cart, cart.items[0].id).items).toHaveLength(0);
  });
});
