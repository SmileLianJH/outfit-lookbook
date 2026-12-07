import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("多设备管理员登录流程", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_DEMO_MODE", "false");
    window.history.replaceState({}, "", "/admin");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    window.history.replaceState({}, "", "/");
  });

  it("未登录访问 /admin 时跳转至 /admin/login，提交账号密码后进入工作台", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === "/api/admin/auth/me") {
        return { ok: false, status: 401, text: async () => "Unauthorized" } as Response;
      }
      if (path === "/api/admin/auth/login" && init?.method === "POST") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            authenticated: true,
            user: {
              id: "admin-1",
              email: "admin@example.com",
              displayName: "Admin",
              role: "admin",
              sessionId: "sess-1",
            },
          }),
        } as Response;
      }
      if (path === "/api/admin/directories") {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      return { ok: false, status: 404, text: async () => "Not found" } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const { App } = await import("./App");
    render(<App />);

    expect(await screen.findByRole("heading", { name: "进入内容工作台" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/admin/login");

    fireEvent.change(screen.getByLabelText("邮箱"), {
      target: { value: "admin@example.com" },
    });
    fireEvent.change(screen.getByLabelText("密码"), {
      target: { value: "password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登录" }));

    await waitFor(() => {
      expect(window.location.pathname).toBe("/admin");
    });
  });

  it("已登录状态刷新 /admin 可直接保留会话进入后台", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/admin/auth/me") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            authenticated: true,
            user: {
              id: "admin-1",
              email: "admin@example.com",
              displayName: "Admin",
              role: "admin",
              sessionId: "sess-1",
            },
          }),
        } as Response;
      }
      if (path === "/api/admin/directories") {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      return { ok: false, status: 404, text: async () => "Not found" } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const { App } = await import("./App");
    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe("/admin");
    });
    expect(screen.queryByRole("heading", { name: "进入内容工作台" })).not.toBeInTheDocument();
  });
});
