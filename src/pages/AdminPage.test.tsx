import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoSnapshot } from "../data/demo";
import { AdminPage } from "./AdminPage";

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

function renderAdmin() {
  return render(
    <MemoryRouter>
      <AdminPage />
    </MemoryRouter>,
  );
}

describe("管理员内容入口", () => {
  it("概览穿搭和商品数量使用目录实际统计", () => {
    renderAdmin();

    expect(screen.getByRole("button", { name: "查看穿搭" })).toHaveTextContent("105");
    expect(screen.getByRole("button", { name: "查看商品" })).toHaveTextContent("169");
  });

  it("管理后台顶部不硬编码品牌 Logo，目录列表保留各自上传的品牌 Logo", () => {
    renderAdmin();

    expect(screen.queryByText("等待补充品牌说明与 PDF。")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("i-nlife")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "i-nufe 品牌 Logo" })).toBeInTheDocument();
    expect(screen.getAllByText("2026 秋季穿搭手册").length).toBeGreaterThan(0);
  });

  it("可以从穿搭统计进入穿搭校对视图", () => {
    renderAdmin();

    fireEvent.click(screen.getByRole("button", { name: "查看穿搭" }));

    expect(screen.getByRole("navigation", { name: "校对分类" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^穿搭\s*8$/ })).toBeInTheDocument();
  });

  it("可以从商品统计进入全部商品视图", () => {
    renderAdmin();

    fireEvent.click(screen.getByRole("button", { name: "查看商品" }));

    expect(screen.getByRole("heading", { name: "全部商品" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /商品/ })).toBeInTheDocument();
  });

  it("可以从待校对统计进入问题列表并定位到对应穿搭", () => {
    renderAdmin();

    fireEvent.click(screen.getByRole("button", { name: "查看待校对" }));
    expect(screen.getByRole("heading", { name: "待校对项" })).toBeInTheDocument();
    expect(screen.getByText("第 18 页 · Q66BK8138")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "去校对" })[0]);
    expect(screen.getByRole("dialog", { name: "校对商品" })).toBeInTheDocument();
    expect(screen.getByLabelText("货号")).toHaveValue("Q66BK8138");
  });

  it("编辑区提示注明对应页数与货号", async () => {
    const { container } = renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看穿搭" }));
    fireEvent.click(screen.getByRole("button", { name: /V66BB8358/ }));

    const issueArea = container.querySelector(".review-issues") as HTMLElement;
    expect(
      await within(issueArea).findByText("第 18 页 · Q66BK8138"),
    ).toBeInTheDocument();
  });

  it("演示模式进入校对时加载完整穿搭与商品目录", async () => {
    const fullSnapshot = {
      ...demoSnapshot,
      looks: Array.from({ length: 105 }, (_, index) => ({
        ...demoSnapshot.looks[0],
        id: `full-look-${index}`,
        pageNumber: index + 1,
        productCodes: [
          `FULL-${String(index === 0 ? 100 : index).padStart(4, "0")}`,
        ],
      })),
      products: Array.from({ length: 169 }, (_, index) => ({
        ...demoSnapshot.products[0],
        id: `full-product-${index}`,
        code: `FULL-${String(index).padStart(4, "0")}`,
      })),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        if (String(input).includes("/demo/generated/catalog.json")) {
          return Promise.resolve({
            ok: true,
            json: async () => fullSnapshot,
          } as Response);
        }
        return Promise.resolve({
          ok: false,
          status: 404,
          json: async () => [],
        } as Response);
      }),
    );

    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看商品" }));

    expect(await screen.findByText("169 件")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /商品/ })).toHaveTextContent("169");
    expect(screen.getByRole("button", { name: /穿搭/ })).toHaveTextContent("105");
    fireEvent.click(screen.getByRole("button", { name: /FULL-0100/ }));
    expect(screen.getByLabelText("货号")).toHaveValue("FULL-0100");
  });

  it("商品编辑框只在选中商品时出现并在保存后收起", () => {
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看商品" }));

    expect(
      screen.queryByRole("heading", { name: "编辑单品信息" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Q66BT8031/ }));
    expect(
      screen.getByRole("heading", { name: "编辑单品信息" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "保存校对" }));
    expect(
      screen.queryByRole("heading", { name: "编辑单品信息" }),
    ).not.toBeInTheDocument();
  });

  it("穿搭校对在点击关联商品后才显示编辑框", () => {
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看穿搭" }));

    expect(
      screen.queryByRole("heading", { name: "本套关联单品" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /V66BB8358/ }));
    expect(
      screen.getByRole("heading", { name: "本套关联单品" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "保存校对" }));
    expect(
      screen.queryByRole("heading", { name: "本套关联单品" }),
    ).not.toBeInTheDocument();
  });

  it("商品区可以按货号搜索", () => {
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看商品" }));

    fireEvent.change(screen.getByLabelText("按货号搜索商品"), {
      target: { value: "Q66BT8027" },
    });

    expect(screen.getByRole("button", { name: /Q66BT8027/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Q66BT8031/ })).not.toBeInTheDocument();
  });

  it("校对大图可以用方向键切换穿搭套装", () => {
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看穿搭" }));

    const swipeArea = screen.getByTestId("admin-review-swipe");
    expect(swipeArea).toHaveAttribute("data-look-id", "look-11");

    fireEvent.keyDown(swipeArea, { key: "ArrowRight" });
    expect(swipeArea).toHaveAttribute("data-look-id", "look-12");

    fireEvent.keyDown(swipeArea, { key: "ArrowLeft" });
    expect(swipeArea).toHaveAttribute("data-look-id", "look-11");
  });

  it("穿搭缩略图栏响应鼠标滚轮横向滚动", () => {
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看穿搭" }));

    const rail = screen.getByLabelText("识别出的穿搭");
    Object.defineProperty(rail, "scrollWidth", { configurable: true, value: 1200 });
    Object.defineProperty(rail, "clientWidth", { configurable: true, value: 300 });
    fireEvent.wheel(rail, { deltaY: 120 });

    expect(rail.scrollLeft).toBe(120);
  });

  it("商品编辑框显示颜色卡和颜色文字", () => {
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看商品" }));
    fireEvent.click(screen.getByRole("button", { name: /Q66BT8031/ }));

    expect(screen.getByRole("img", { name: "本白色卡" })).toBeInTheDocument();
    expect(screen.getByText("本白")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "粉笔蓝色卡" })).toBeInTheDocument();
    expect(screen.getByText("粉笔蓝")).toBeInTheDocument();
  });

  it("校对页不再显示重复的大标题", () => {
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看穿搭" }));

    expect(
      screen.queryByRole("heading", { name: "校对这次裂变" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "校对内容" })).toBeInTheDocument();
  });

  it("PDF 统计可以进入本季资料视图", () => {
    renderAdmin();

    fireEvent.click(screen.getByRole("button", { name: "查看 PDF" }));

    expect(screen.getByRole("heading", { name: "本季 PDF" })).toBeInTheDocument();
  });

  it("发布更新在待校对项完成后才会清除提示", () => {
    const firstRender = renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看待校对" }));
    expect(screen.getByRole("button", { name: "发布更新" })).toBeDisabled();

    for (const button of screen.getAllByRole("button", { name: "标记已处理" })) {
      fireEvent.click(button);
    }

    const publish = screen.getByRole("button", { name: "发布更新" });
    expect(publish).toBeEnabled();
    fireEvent.click(publish);

    expect(screen.getByText("更新已发布，校对提示已清除。")).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "标记已处理" })).toHaveLength(0);
    expect(screen.getByRole("heading", { name: "内容查看" })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "概览" })[0]);
    expect(screen.getByRole("button", { name: "查看待校对" })).toHaveTextContent("0");

    fireEvent.click(screen.getAllByRole("button", { name: "内容查看" })[0]);
    expect(screen.queryAllByRole("button", { name: "标记已处理" })).toHaveLength(0);

    firstRender.unmount();
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看待校对" }));
    expect(screen.getByRole("button", { name: /待校对\s*0/ })).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "标记已处理" })).toHaveLength(0);
  });

  it("最近任务默认折叠并可以展开", () => {
    renderAdmin();

    expect(screen.queryByText("26 秋冬补充手册.pdf")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "展开记录" }));
    expect(screen.getByText("26 秋冬补充手册.pdf")).toBeInTheDocument();
  });

  it("保存提交的 API Key 后直接用已保存配置测试连接", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.includes("/api/admin/directories")) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      if (path.includes("/api/admin/ai/providers/provider-123/test")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            model: "deepseek-flash",
            latencyMs: 32,
            message: "连接成功，测试通过",
          }),
        } as Response;
      }
      if (path.includes("/api/admin/ai/providers")) {
        if (init?.method === "POST") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: "provider-123",
              label: "DeepSeek 官方",
              kind: "deepseek",
              baseUrl: "https://api.deepseek.com",
              model: "deepseek-flash",
              fallbackModel: "deepseek-v4-pro",
              ocrMode: "deepseek",
              maxPages: 160,
              timeoutSeconds: 120,
              keyHint: "••••1234",
              enabled: true,
            }),
          } as Response;
        }
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      return { ok: false, status: 404, json: async () => [] } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAdmin();
    fireEvent.click(screen.getAllByRole("button", { name: "设置" })[0]);
    expect(screen.getByRole("heading", { name: "模型与密钥" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "修改密码" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /已登录会话/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "更新管理员密码" })).toBeInTheDocument();
    // 已登录会话默认折叠，点击后展开
    expect(screen.queryByText(/当前未连接 Worker 会话接口/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "展开会话" }));
    expect(screen.getByText(/当前未连接 Worker 会话接口/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "收起会话" })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/已保存/), {
      target: { value: "sk-development-key-1234" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));

    expect(await screen.findByText("配置已保存，可以测试连接。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "测试连接" }));
    expect(await screen.findByText("连接成功，测试通过 · 32ms")).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/ai/providers/provider-123/test",
        expect.objectContaining({ method: "POST" }),
      );
    });
    const saveCall = fetchMock.mock.calls.find(
      ([input, init]) =>
        String(input) === "/api/admin/ai/providers" && init?.method === "POST",
    );
    expect(JSON.parse(String(saveCall?.[1]?.body))).toMatchObject({
      apiKey: "sk-development-key-1234",
    });
  });

  it("点击不同目录后顶部统计、分享站入口与复制链接跟随切换", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/admin/directories") {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: "dir-1",
              name: "i-nlife 秋季手册",
              brand: "i-nlife",
              season: "AUTUMN 2026",
              status: "published",
              shareSlug: "inlife-2026",
              documentCount: 1,
              lookCount: 8,
              productCount: 19,
              reviewIssueCount: 1,
              updatedAt: new Date().toISOString(),
            },
            {
              id: "dir-2",
              name: "拉素 2026 秋季画册",
              brand: "拉素",
              season: "AUTUMN 2026",
              status: "published",
              shareSlug: "lasu-2026",
              documentCount: 2,
              lookCount: 25,
              productCount: 64,
              reviewIssueCount: 3,
              updatedAt: new Date().toISOString(),
            },
          ],
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({}) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAdmin();

    expect(
      await screen.findByRole("heading", { level: 2, name: /i-nlife 秋季手册/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "查看穿搭" })).toHaveTextContent("8");
    expect(screen.getByRole("link", { name: "进入分享站" })).toHaveAttribute(
      "href",
      "/s/inlife-2026",
    );

    const lasuRow = screen.getByRole("button", { name: /拉素 2026 秋季画册/ });
    fireEvent.click(lasuRow);

    expect(
      screen.getByRole("heading", { level: 2, name: /拉素 2026 秋季画册/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "查看穿搭" })).toHaveTextContent("25");
    expect(screen.getByRole("button", { name: "查看商品" })).toHaveTextContent("64");
    expect(screen.getByRole("button", { name: "查看 PDF" })).toHaveTextContent("2");
    expect(screen.getByRole("button", { name: "查看待校对" })).toHaveTextContent("3");
    expect(screen.getByRole("link", { name: "进入分享站" })).toHaveAttribute(
      "href",
      "/s/lasu-2026",
    );

    fireEvent.click(screen.getByRole("button", { name: "复制链接" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/s/lasu-2026`);
    });
    expect(await screen.findByRole("button", { name: "已复制链接" })).toBeInTheDocument();
  });

  it("Q67AK8089 显示双色卡并支持在编辑单品弹窗中增删颜色", () => {
    renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "查看商品" }));
    fireEvent.click(screen.getByRole("button", { name: /Q67AK8089/ }));

    expect(screen.getByRole("img", { name: "米白色卡" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "牛仔蓝色卡" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /添加颜色/ }));
    fireEvent.change(screen.getByPlaceholderText("输入颜色名称，如：牛仔蓝"), {
      target: { value: "焦糖棕" },
    });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    expect(screen.getByText("焦糖棕")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "删除颜色 米白" }));
    expect(screen.queryByText("米白")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "保存校对" }));
    fireEvent.click(screen.getByRole("button", { name: /Q67AK8089/ }));
    expect(screen.getByText("焦糖棕")).toBeInTheDocument();
    expect(screen.queryByText("米白")).not.toBeInTheDocument();
  });
});
