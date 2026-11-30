import { describe, expect, it, vi } from "vitest";
import { retryDatabaseOperation } from "./database-retry";

describe("数据库网络重试", () => {
  it("连接暂时失败后自动重试并返回结果", async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("Error connecting to database: fetch failed"))
      .mockResolvedValue("ok");

    const result = await retryDatabaseOperation(operation, {
      attempts: 3,
      delaysMs: [0, 0],
    });

    expect(result).toBe("ok");
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("能从 Failed query 外层错误继续识别底层连接失败", async () => {
    const queryError = new Error(
      "Failed query: SELECT l.id FROM looks l WHERE l.id = $1",
    );
    queryError.cause = new Error(
      "Error connecting to database: TypeError: fetch failed",
    );
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(queryError)
      .mockResolvedValue("ok");

    const result = await retryDatabaseOperation(operation, {
      attempts: 2,
      delaysMs: [0],
    });

    expect(result).toBe("ok");
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("唯一约束等业务错误不会盲目重试", async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new Error("duplicate key value violates unique constraint"));

    await expect(
      retryDatabaseOperation(operation, { attempts: 3, delaysMs: [0, 0] }),
    ).rejects.toThrow("duplicate key");
    expect(operation).toHaveBeenCalledTimes(1);
  });
});
