import { render, screen } from "@testing-library/react";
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
  it("只保留悬浮的查看已选清单入口，不重复展示系列介绍", () => {
    render(
      <MemoryRouter initialEntries={["/s/demo/look/look-01"]}>
        <Routes>
          <Route path="/s/:slug" element={<ContextRoute />}>
            <Route path="look/:lookId" element={<LookReaderPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("button", { name: "查看已选清单" })).toHaveClass(
      "reader-cart-shortcut",
    );
    expect(screen.queryByRole("heading", { name: "6B-1 新装系列" })).not.toBeInTheDocument();
    expect(screen.queryByText(demoSnapshot.description)).not.toBeInTheDocument();
  });
});
