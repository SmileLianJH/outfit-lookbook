import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  isSafeProviderUrl,
  maskSecret,
} from "./security";

describe("模型配置安全", () => {
  it("加密后的 Key 可以解密且密文不包含明文", () => {
    const masterKey = Buffer.alloc(32, 7).toString("base64");
    const encrypted = encryptSecret("sk-sensitive-value", masterKey);

    expect(encrypted).not.toContain("sk-sensitive-value");
    expect(decryptSecret(encrypted, masterKey)).toBe("sk-sensitive-value");
  });

  it("仅返回 Key 末四位", () => {
    expect(maskSecret("sk-12345678")).toBe("••••5678");
  });

  it("拒绝本机和私网模型地址", () => {
    expect(isSafeProviderUrl("https://api.deepseek.com")).toBe(true);
    expect(isSafeProviderUrl("http://api.deepseek.com")).toBe(false);
    expect(isSafeProviderUrl("https://127.0.0.1/v1")).toBe(false);
    expect(isSafeProviderUrl("https://192.168.1.4/v1")).toBe(false);
    expect(isSafeProviderUrl("https://169.254.169.254/latest")).toBe(false);
  });
});
