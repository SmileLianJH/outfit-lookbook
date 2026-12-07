import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Look } from "../domain/types";
import { LookDeck } from "./LookDeck";

const looks: Look[] = [
  {
    id: "look-1",
    sourceDocumentId: "doc",
    collectionName: "6B-1",
    imageUrl: "/look-1.webp",
    pageNumber: 6,
    productCodes: ["Q66BT8031"],
  },
  {
    id: "look-2",
    sourceDocumentId: "doc",
    collectionName: "6B-1",
    imageUrl: "/look-2.webp",
    pageNumber: 7,
    productCodes: ["V66BM8098"],
  },
];

describe("穿搭卡操作", () => {
  it("卡册底部显示‘左右滑动切换’，不显示展示与选品说明", () => {
    render(<LookDeck looks={looks} onOpen={vi.fn()} />);

    expect(screen.getByText("左右滑动切换")).toBeInTheDocument();
    expect(screen.queryByText("左右轻扫")).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        "此链接仅用于穿搭展示无付款组件 选品完成后请在购物车一键复制后联系我哦 给你专享折扣",
      ),
    ).not.toBeInTheDocument();
  });

  it("点击对钩进入当前穿搭选购页", () => {
    const onOpen = vi.fn();
    render(<LookDeck looks={looks} onOpen={onOpen} />);

    fireEvent.click(screen.getByRole("button", { name: "进入这套穿搭选购" }));

    expect(onOpen).toHaveBeenCalledWith(looks[0], 0);
  });

  it("点击穿搭大图即可直接进入当前穿搭选购页", () => {
    const onOpen = vi.fn();
    render(<LookDeck looks={looks} onOpen={onOpen} />);

    fireEvent.click(screen.getByRole("button", { name: "点击查看第 6 页穿搭单品" }));

    expect(onOpen).toHaveBeenCalledWith(looks[0], 0);
  });

  it("点击拔叉自动切换到下一页", () => {
    render(<LookDeck looks={looks} onOpen={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "跳过这套穿搭" }));

    expect(screen.getByAltText("第 7 页穿搭")).toBeInTheDocument();
  });

  it("合并后的穿搭可以在图片区域切换多张图片，且点击圆点不误触发进页", () => {
    const onOpen = vi.fn();
    const mergedLook: Look = {
      ...looks[0],
      images: [
        { url: "/look-1.webp", pageNumber: 6 },
        { url: "/look-2.webp", pageNumber: 7 },
      ],
      memberIds: ["look-1", "look-2"],
    };
    render(<LookDeck looks={[mergedLook]} onOpen={onOpen} />);

    fireEvent.click(screen.getByRole("button", { name: "查看第 7 页穿搭图片" }));

    expect(screen.getByAltText("第 7 页穿搭")).toBeInTheDocument();
    expect(onOpen).not.toHaveBeenCalled();
  });
});
