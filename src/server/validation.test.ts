import { describe, expect, it } from "vitest";
import {
  directoryInputSchema,
  providerInputSchema,
  uploadInitSchema,
} from "./validation";

describe("接口输入校验", () => {
  it("拒绝空白目录名称", () => {
    expect(() => directoryInputSchema.parse({ name: "  ", brand: "", season: "" })).toThrow();
  });

  it("接受不超过 100MB 的 PDF 分片任务", () => {
    expect(
      uploadInitSchema.parse({
        directoryId: "5a6205a3-2d1f-4b9d-9cf1-0f31af77fdb5",
        fileName: "lookbook.pdf",
        size: 100 * 1024 * 1024,
        type: "application/pdf",
        totalChunks: 25,
      }).totalChunks,
    ).toBe(25);
  });

  it("拒绝超过 100MB 的 PDF", () => {
    expect(() =>
      uploadInitSchema.parse({
        directoryId: "5a6205a3-2d1f-4b9d-9cf1-0f31af77fdb5",
        fileName: "lookbook.pdf",
        size: 101 * 1024 * 1024,
        type: "application/pdf",
        totalChunks: 26,
      }),
    ).toThrow();
  });

  it("拒绝不安全的模型接口地址", () => {
    expect(() =>
      providerInputSchema.parse({
        label: "本机",
        kind: "openai-compatible",
        baseUrl: "https://127.0.0.1/v1",
        model: "vision-model",
        ocrMode: "vision",
        maxPages: 100,
        timeoutSeconds: 60,
        apiKey: "test-key",
      }),
    ).toThrow();
  });
});
