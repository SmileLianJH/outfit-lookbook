import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminImport } from "./AdminPage";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PDF 后台任务列表", () => {
  it("切换页面回来后仍显示已上传的 PDF 和失败状态", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const path = String(input);
      if (path === "/api/admin/directories/directory-1/documents") {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: "document-1",
              directoryId: "directory-1",
              fileName: "2026-秋季穿搭手册.pdf",
              byteSize: 12 * 1024 * 1024,
              pageCount: 84,
              createdAt: new Date().toISOString(),
              latestJob: {
                id: "job-1",
                status: "failed",
                processedPages: 0,
                totalPages: 84,
                message: "PDF 解析失败",
                resumePage: 8,
                resumeLookIndex: 2,
                checkpointLabel: "第 7 页完成第 2 套",
              },
            },
          ],
        } as Response;
      }
      return { ok: false, status: 404, text: async () => "Not found" } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AdminImport
        directories={[
          {
            id: "directory-1",
            name: "2026 秋季穿搭手册",
            brand: "i-nufe",
            season: "AUTUMN 2026",
            status: "failed",
            shareSlug: "share-1",
            documentCount: 1,
            updatedAt: new Date().toISOString(),
          },
        ]}
        onDirectoriesChanged={async () => undefined}
      />,
    );

    expect(await screen.findByText("2026-秋季穿搭手册.pdf")).toBeInTheDocument();
    expect(screen.getByText(/处理失败/)).toBeInTheDocument();
    expect(screen.getByText("PDF 解析失败")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "查看 PDF" })).toHaveAttribute(
      "href",
      "/api/admin/documents/document-1/file",
    );
    expect(screen.getByRole("button", { name: "重新处理" })).toBeInTheDocument();
  });

  it("删除 PDF 前先显示二次确认", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const path = String(input);
      if (path === "/api/admin/directories/directory-1/documents") {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: "document-1",
              directoryId: "directory-1",
              fileName: "待删除.pdf",
              byteSize: 1024,
              pageCount: 10,
              createdAt: new Date().toISOString(),
              latestJob: {
                id: "job-1",
                status: "failed",
                processedPages: 3,
                totalPages: 10,
                message: "处理中断",
                resumePage: 4,
                resumeLookIndex: 0,
                checkpointLabel: "第 3 页已完成",
              },
            },
          ],
        } as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AdminImport
        directories={[
          {
            id: "directory-1",
            name: "2026 秋季穿搭手册",
            brand: "i-nufe",
            season: "AUTUMN 2026",
            status: "failed",
            shareSlug: "share-1",
            documentCount: 1,
            updatedAt: new Date().toISOString(),
          },
        ]}
        onDirectoriesChanged={async () => undefined}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "删除 PDF" }));

    expect(
      screen.getByText(/删除后，这份 PDF 的穿搭、商品、校对提示和检查点都会清空/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认删除" })).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          String(input) === "/api/admin/documents/document-1" &&
          (init as RequestInit | undefined)?.method === "DELETE",
      ),
    ).toBe(false);
  });

  it("中断的 processing 记录不会锁死页面，允许直接删除 PDF 重传", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/admin/directories/directory-1/documents") {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: "document-stalled",
              directoryId: "directory-1",
              fileName: "i-nlife26秋穿搭手册.pdf",
              byteSize: 11.9 * 1024 * 1024,
              pageCount: 72,
              createdAt: new Date().toISOString(),
              latestJob: {
                id: "job-stalled",
                status: "processing",
                processedPages: 46,
                totalPages: 72,
                message: null,
                resumePage: 47,
                resumeLookIndex: 0,
                checkpointLabel: "第 46 页已完成",
              },
            },
          ],
        } as Response;
      }
      return { ok: true, status: 200, json: async () => [] } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AdminImport
        directories={[
          {
            id: "directory-1",
            name: "i-nlife26秋穿搭手册",
            brand: "i-nlife",
            season: "AUTUMN 2026",
            status: "processing",
            shareSlug: "share-1",
            documentCount: 1,
            updatedAt: new Date().toISOString(),
          },
        ]}
        onDirectoriesChanged={async () => undefined}
      />,
    );

    expect(await screen.findByText(/解析中断 46\/72 页/)).toBeInTheDocument();
    const deleteBtn = screen.getByRole("button", { name: "删除 PDF" });
    expect(deleteBtn).toBeEnabled();
  });
});
