import { describe, expect, it, vi } from "vitest";
import {
  calculateImportProgress,
  pollImportJob,
  type ImportJobStatus,
} from "./importPolling";

describe("导入任务轮询", () => {
  it("持续读取任务直到进入完成状态", async () => {
    const statuses: ImportJobStatus[] = [
      {
        id: "job-1",
        documentName: "lookbook.pdf",
        status: "processing",
        processedPages: 2,
        totalPages: 10,
        message: null,
        issues: [],
      },
      {
        id: "job-1",
        documentName: "lookbook.pdf",
        status: "review",
        processedPages: 10,
        totalPages: 10,
        message: null,
        issues: [],
      },
    ];
    const updates: ImportJobStatus[] = [];

    const result = await pollImportJob("job-1", {
      intervalMs: 0,
      load: vi.fn(async () => statuses.shift()!),
      onUpdate: (status) => updates.push(status),
    });

    expect(result.status).toBe("review");
    expect(updates.map((item) => item.processedPages)).toEqual([2, 10]);
  });

  it("按真实处理页数恢复进度而不是从零开始", () => {
    expect(
      calculateImportProgress({
        status: "processing",
        processedPages: 0,
        totalPages: 84,
      }),
    ).toBe(92);
    expect(
      calculateImportProgress({
        status: "processing",
        processedPages: 42,
        totalPages: 84,
      }),
    ).toBe(96);
    expect(
      calculateImportProgress({
        status: "review",
        processedPages: 84,
        totalPages: 84,
      }),
    ).toBe(100);
  });
});
