import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { demoSnapshot } from "../data/demo";
import type { PublicContext } from "./PublicLayout";
import { LookReaderPage } from "./LookReaderPage";

const context: PublicContext = {
  snapshot: demoSnapshot,
  cart: { version: 1, items: [] },
  addToCart: vi.fn(),
  openCart: vi.fn(),
  source: "demo",
};

function ContextRoute() {
  return <Outlet context={context} />;
}

describe("穿搭阅读页", () => {
  it("不重复渲染介绍与旧版购物车快捷键，支持穿搭与商品大图放大及上下套切换", async () => {
    render(
      <MemoryRouter initialEntries={["/s/demo/look/look-01"]}>
        <Routes>
          <Route path="/s/:slug" element={<ContextRoute />}>
            <Route path="look/:lookId" element={<LookReaderPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByRole("button", { name: "查看已选清单" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "6B-1 新装系列" })).not.toBeInTheDocument();
    expect(screen.queryByText(demoSnapshot.description)).not.toBeInTheDocument();

    // 点击右下角纯图标放大按钮打开大图预览并关闭
    fireEvent.click(screen.getByRole("button", { name: "放大查看穿搭图" }));
    expect(await screen.findByRole("dialog", { name: "大图预览" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "关闭大图预览" }));

    // 点击商品卡片上的放大按钮放大查看单品图
    const productZoomBtns = screen.getAllByRole("button", { name: /^放大查看 / });
    const firstProductZoom = productZoomBtns.find(
      (btn) => btn.getAttribute("aria-label") !== "放大查看穿搭图",
    );
    expect(firstProductZoom).toBeDefined();
    fireEvent.click(firstProductZoom!);
    expect(await screen.findByRole("dialog", { name: "大图预览" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "关闭大图预览" }));

    // 点击下一套切换穿搭（按钮不带 P.x 页码标记）
    const nextButton = screen.getByRole("button", { name: "下一套" });
    expect(screen.getByRole("button", { name: "上一套" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /上一套 · P\./ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /下一套 · P\./ })).not.toBeInTheDocument();
    fireEvent.click(nextButton);
    expect(screen.getByText(/LOOK \/ 02/)).toBeInTheDocument();
  });
});
