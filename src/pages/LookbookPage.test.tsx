import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { demoSnapshot } from "../data/demo";
import { LookbookPage } from "./LookbookPage";
import { LookReaderPage } from "./LookReaderPage";
import { PublicLayout } from "./PublicLayout";
import { PublicProductsPage } from "./PublicProductsPage";

const mockRenderPoster = vi.fn(async () => ({
  dataUrl: "data:image/png;base64,iVBORw0KGgo=",
  blob: new Blob(["png"], { type: "image/png" }),
}));

vi.mock("../lib/lookSharePoster", () => ({
  renderLookSharePoster: (...args: unknown[]) => mockRenderPoster(...(args as [])),
}));

const mockSnapshot = {
  ...demoSnapshot,
  brand: "拉素",
  logoUrl: undefined,
  looks: [
    {
      id: "lasu-1",
      sourceDocumentId: "doc-1",
      collectionName: "秋季",
      imageUrl: "/media/looks/lasu-1.webp",
      pageNumber: 1,
      productCodes: ["1LCJHH6087"],
    },
    {
      id: "lasu-2",
      sourceDocumentId: "doc-1",
      collectionName: "秋季",
      imageUrl: "/media/looks/lasu-2.webp",
      pageNumber: 2,
      productCodes: ["Q66BT8031"],
    },
  ],
  products: [
    {
      id: "p-lasu-1",
      code: "1LCJHH6087",
      name: "H版背心马甲",
      priceCents: 59900,
      fabric: "TR混纺",
      description: "立体剪裁",
      imageUrl: "/media/products/1LCJHH6087.webp",
      colors: [{ id: "blk", name: "高雅黑", swatchUrl: "/media/swatches/blk.webp" }],
    },
    ...demoSnapshot.products,
  ],
};

vi.mock("../hooks/usePublicSnapshot", () => ({
  usePublicSnapshot: () => ({
    snapshot: mockSnapshot,
    loading: false,
    error: null,
    source: "api",
  }),
}));

describe("公开分享页与全部商品搜索", () => {
  it("分享页首页空态即显示底部购物车气泡，且点击穿搭图片直达选购页", async () => {
    window.sessionStorage.clear();
    render(
      <MemoryRouter initialEntries={["/s/lasu-autumn-2026"]}>
        <Routes>
          <Route path="/s/:slug" element={<PublicLayout />}>
            <Route index element={<LookbookPage />} />
            <Route path="look/:lookId" element={<LookReaderPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    const bubble = screen.getByRole("button", { name: "打开购物车" });
    expect(bubble).toHaveClass("cart-bubble--empty");

    // 点击首页穿搭大图进入对应单套穿搭选购页
    fireEvent.click(screen.getByRole("button", { name: "点击查看第 1 页穿搭单品" }));
    expect(await screen.findByRole("heading", { name: "这一套，可以这样穿" })).toBeInTheDocument();

    // 打开单品选款并加入清单后，弹出轻量提示而非强制打开整个购物车抽屉
    fireEvent.click(screen.getByRole("button", { name: /选择 H版背心马甲/ }));
    fireEvent.click(screen.getByRole("button", { name: "S" }));
    fireEvent.click(screen.getByRole("button", { name: "加入购物清单" }));

    expect(await screen.findByText(/已加入清单 · 1LCJHH6087/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "购物清单" })).not.toBeInTheDocument();

    // 点击轻提示中的“去查看”打开购物清单
    fireEvent.click(screen.getByRole("button", { name: "去查看" }));
    expect(await screen.findByRole("dialog", { name: "购物清单" })).toBeInTheDocument();
  });

  it("卡册页顶部无内联搜索栏，顶部搜索小标可进入全部商品页搜索并选购", () => {
    window.sessionStorage.clear();
    render(
      <MemoryRouter initialEntries={["/s/lasu-autumn-2026"]}>
        <Routes>
          <Route path="/s/:slug" element={<PublicLayout />}>
            <Route index element={<LookbookPage />} />
            <Route path="products" element={<PublicProductsPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    // 穿搭卡册首页不再有内联搜索框
    expect(screen.queryByLabelText("输入货号搜索")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("搜索货号或款式")).not.toBeInTheDocument();

    // 顶部季节旁出现搜索小标
    const searchLink = screen.getByRole("link", { name: "搜索全部商品" });
    expect(searchLink).toHaveAttribute("href", "/s/lasu-autumn-2026/products");

    fireEvent.click(searchLink);

    expect(screen.getByRole("heading", { name: "全部商品" })).toBeInTheDocument();
    const searchInput = screen.getByLabelText("输入货号搜索");
    expect(searchInput).toHaveAttribute("type", "text");
    expect(searchInput).toHaveAttribute("placeholder", expect.stringContaining("1LCJHH6087"));

    fireEvent.change(searchInput, { target: { value: "TR混纺" } });
    expect(screen.getByText(/1 \/ \d+ 件/)).toBeInTheDocument();
    const clearButton = screen.getByRole("button", { name: "清空搜索" });
    fireEvent.click(clearButton);
    expect(searchInput).toHaveValue("");
    expect(screen.queryByRole("button", { name: "清空搜索" })).not.toBeInTheDocument();

    // 点击商品卡片打开选款抽屉
    fireEvent.click(screen.getByRole("button", { name: /1LCJHH6087/ }));
    expect(screen.getByRole("button", { name: "加入购物清单" })).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "NOT_EXIST_999" } });
    expect(screen.getByText(/未找到匹配/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "显示全部商品" }));
    expect(screen.queryByText(/未找到匹配/)).not.toBeInTheDocument();
  });

  it("卡册首页支持分享当前穿搭与配套单品并可切换价格显示", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(
      <MemoryRouter initialEntries={["/s/lasu-autumn-2026"]}>
        <Routes>
          <Route path="/s/:slug" element={<PublicLayout />}>
            <Route index element={<LookbookPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "分享这套穿搭" }));
    expect(await screen.findByRole("dialog", { name: "分享这套穿搭" })).toBeInTheDocument();

    const priceToggle = screen.getByLabelText("分享图显示单品价格");
    expect(priceToggle).toBeChecked();
    await waitFor(() => {
      expect(mockRenderPoster).toHaveBeenCalledWith(
        expect.objectContaining({ showPrice: true }),
      );
    });

    fireEvent.click(priceToggle);
    expect(priceToggle).not.toBeChecked();
    await waitFor(() => {
      expect(mockRenderPoster).toHaveBeenCalledWith(
        expect.objectContaining({ showPrice: false }),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "复制穿搭链接" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        `${window.location.origin}/s/lasu-autumn-2026/look/lasu-1`,
      );
    });
  });

  it("单套穿搭详情页支持点击分享这套弹出分享预览", async () => {
    render(
      <MemoryRouter initialEntries={["/s/lasu-autumn-2026/look/lasu-1"]}>
        <Routes>
          <Route path="/s/:slug" element={<PublicLayout />}>
            <Route path="look/:lookId" element={<LookReaderPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "分享这套" }));
    expect(await screen.findByRole("dialog", { name: "分享这套穿搭" })).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: "穿搭与配套单品分享图" })).toBeInTheDocument();
  });
});
