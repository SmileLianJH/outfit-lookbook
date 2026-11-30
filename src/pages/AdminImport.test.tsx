import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminImport } from "./AdminPage";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PDF 后台任务列表", () => {
  it("切换页面回来后仍显示已上传的 PDF 和失败状态", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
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
});
