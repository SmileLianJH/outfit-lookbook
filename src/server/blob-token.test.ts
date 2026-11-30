import { describe, expect, it } from "vitest";
import {
  isBlobsTokenExpiredError,
  shouldContinueAfterBlobExpiry,
} from "./blob-token";

describe("Blobs 凭据过期续跑", () => {
  it("识别 Netlify 返回的 Blobs 凭据过期错误", () => {
    const error = new Error(
      "Netlify Blobs could not write to store 'site-media' (Failed to decode token: Token expired).",
    );

    expect(isBlobsTokenExpiredError(error)).toBe(true);
  });

  it("能识别包裹在 cause 里的 Blobs 凭据过期错误", () => {
    const error = new Error("图片保存失败", {
      cause: new Error("Failed to decode token: Token expired"),
    });

    expect(isBlobsTokenExpiredError(error)).toBe(true);
  });

  it("不会把其他 Blobs 错误误判为凭据过期", () => {
    expect(isBlobsTokenExpiredError(new Error("Blobs request timed out"))).toBe(false);
  });

  it("长时间运行后允许刷新凭据并从检查点续跑", () => {
    expect(shouldContinueAfterBlobExpiry(0, 212_000)).toBe(true);
  });

  it("新调用刚开始就连续过期时停止续跑", () => {
    expect(shouldContinueAfterBlobExpiry(2, 5_000)).toBe(false);
  });
});
