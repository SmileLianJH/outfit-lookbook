import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const identityMocks = vi.hoisted(() => ({
  acceptInvite: vi.fn(),
  getUser: vi.fn(),
  handleAuthCallback: vi.fn(),
  login: vi.fn(),
  updateUser: vi.fn(),
}));

vi.mock("@netlify/identity", () => identityMocks);

describe("管理员邀请回调", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_DEMO_MODE", "false");
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/#invite_token=invite-test-token");

    identityMocks.getUser.mockResolvedValue(null);
    identityMocks.handleAuthCallback.mockImplementation(async () => {
      if (!window.location.hash.includes("invite_token=")) return null;
      return {
        type: "invite",
        token: "invite-test-token",
        user: null,
      };
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("在路由跳转前保留邀请令牌并显示密码设置页", async () => {
    const { App } = await import("./App");

    render(<App />);

    expect(screen.getByText("正在验证登录链接…")).toBeInTheDocument();

    await waitFor(() => {
      expect(identityMocks.handleAuthCallback).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(window.location.pathname).toBe("/admin/login");
    });

    expect(window.location.hash).toBe("");
    expect(await screen.findByRole("heading", { name: "设置管理员密码" })).toBeInTheDocument();
  });

  it("恢复链接进入新密码设置页并更新密码", async () => {
    window.history.replaceState({}, "", "/#recovery_token=recovery-test-token");
    identityMocks.getUser.mockResolvedValue({
      id: "admin-1",
      email: "smilelianjh@gmail.com",
      roles: ["admin"],
    });
    identityMocks.handleAuthCallback.mockResolvedValue({
      type: "recovery",
      user: {
        id: "admin-1",
        email: "smilelianjh@gmail.com",
        roles: ["admin"],
      },
    });
    identityMocks.updateUser.mockResolvedValue({
      id: "admin-1",
      email: "smilelianjh@gmail.com",
      roles: ["admin"],
    });
    const { App } = await import("./App");

    render(<App />);

    expect(screen.getByText("正在验证登录链接…")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "设置新密码" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("密码"), {
      target: { value: "new-password-123" },
    });
    fireEvent.change(screen.getByLabelText("确认密码"), {
      target: { value: "new-password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "完成设置" }));

    await waitFor(() => {
      expect(identityMocks.updateUser).toHaveBeenCalledWith({
        password: "new-password-123",
      });
    });
    await waitFor(() => {
      expect(window.location.pathname).toBe("/admin");
    });
  });
});
