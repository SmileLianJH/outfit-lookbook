import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CartState } from "../domain/cart";
import { CartBubble } from "./CartBubble";

const cart: CartState = {
  version: 1,
  items: [
    {
      id: "Q66BT8031::米白::M",
      code: "Q66BT8031",
      priceCents: 69900,
      colorName: "米白",
      size: "M",
      quantity: 3,
    },
  ],
};

describe("购物车气泡", () => {
  it("空购物车时常驻显示浅色气泡并可点击打开", () => {
    const onClick = vi.fn();
    render(<CartBubble cart={{ version: 1, items: [] }} onClick={onClick} />);

    const bubble = screen.getByRole("button", { name: "打开购物车" });
    expect(bubble).toHaveClass("cart-bubble--empty");
    expect(bubble).toHaveTextContent("购物清单");
    expect(bubble).toHaveTextContent("0 件");

    fireEvent.click(bubble);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("标明金额为吊牌价", () => {
    render(<CartBubble cart={cart} onClick={vi.fn()} />);

    expect(screen.getByRole("button", { name: "打开购物车" })).toHaveTextContent(
      "吊牌价：¥2,097",
    );
  });
});
