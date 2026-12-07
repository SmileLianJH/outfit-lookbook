import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useCart } from "./useCart";

const SAMPLE_ITEM = {
  code: "A66BM8010",
  colorName: "米白",
  size: "M" as const,
  priceCents: 49900,
};

describe("useCart 会话隔离", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it("只写入 sessionStorage 并自动清理旧版 localStorage 购物车", () => {
    window.localStorage.setItem(
      "lookbook-cart:v2:i-nlife-autumn-2026",
      JSON.stringify({ version: 1, items: [{ ...SAMPLE_ITEM, id: "old", quantity: 1 }] }),
    );

    const { result } = renderHook(() => useCart("i-nlife-autumn-2026", 3));

    expect(result.current.cart.items).toHaveLength(0);
    expect(window.localStorage.getItem("lookbook-cart:v2:i-nlife-autumn-2026")).toBeNull();

    act(() => {
      result.current.add(SAMPLE_ITEM, 2);
    });

    expect(result.current.cart.items).toHaveLength(1);
    expect(window.sessionStorage.getItem("lookbook-cart:v3:i-nlife-autumn-2026:v3")).toContain(
      "A66BM8010",
    );
    expect(window.localStorage.length).toBe(0);
  });

  it("切换 slug 或快照版本时隔离购物车，且支持清空清单", () => {
    const { result, rerender } = renderHook(
      ({ slug, version }: { slug: string; version: number }) => useCart(slug, version),
      { initialProps: { slug: "site-a", version: 1 } },
    );

    act(() => {
      result.current.add(SAMPLE_ITEM, 1);
    });
    expect(result.current.cart.items).toHaveLength(1);

    rerender({ slug: "site-a", version: 2 });
    expect(result.current.cart.items).toHaveLength(0);

    act(() => {
      result.current.add(SAMPLE_ITEM, 1);
    });
    expect(result.current.cart.items).toHaveLength(1);

    act(() => {
      result.current.clear();
    });
    expect(result.current.cart.items).toHaveLength(0);
  });
});
