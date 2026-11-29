import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function decodeMasterKey(masterKey: string): Buffer {
  const value = Buffer.from(masterKey, "base64");
  if (value.length !== 32) {
    throw new Error("AI_SECRET_ENCRYPTION_KEY 必须是 32 字节 Base64");
  }
  return value;
}

export function encryptSecret(secret: string, masterKey: string): string {
  const key = decodeMasterKey(masterKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64"), tag.toString("base64"), encrypted.toString("base64")].join(
    ".",
  );
}

export function decryptSecret(payload: string, masterKey: string): string {
  const [version, ivValue, tagValue, encryptedValue] = payload.split(".");
  if (version !== "v1" || !ivValue || !tagValue || !encryptedValue) {
    throw new Error("无法识别的密钥密文格式");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    decodeMasterKey(masterKey),
    Buffer.from(ivValue, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagValue, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export function maskSecret(secret: string): string {
  const suffix = secret.slice(-4);
  return `••••${suffix}`;
}

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

export function isSafeProviderUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (url.protocol !== "https:") return false;
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "metadata.google.internal" ||
    hostname === "metadata"
  ) {
    return false;
  }

  const ipVersion = isIP(hostname);
  if (ipVersion === 4) return !isPrivateIpv4(hostname);
  if (ipVersion === 6) {
    return !(
      hostname === "::1" ||
      hostname === "::" ||
      hostname.startsWith("fc") ||
      hostname.startsWith("fd") ||
      hostname.startsWith("fe8") ||
      hostname.startsWith("fe9") ||
      hostname.startsWith("fea") ||
      hostname.startsWith("feb")
    );
  }

  return true;
}

export function secretsEqual(first: string, second: string): boolean {
  const a = Buffer.from(first);
  const b = Buffer.from(second);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function assertSafeResolvedProviderUrl(value: string): Promise<void> {
  if (!isSafeProviderUrl(value)) {
    throw new Error("模型接口必须是安全的 HTTPS 公网地址");
  }
  const hostname = new URL(value).hostname.replace(/^\[|\]$/g, "");
  if (isIP(hostname)) return;

  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (addresses.length === 0) throw new Error("模型接口域名无法解析");

  for (const address of addresses) {
    const urlish =
      address.family === 6 ? `https://[${address.address}]` : `https://${address.address}`;
    if (!isSafeProviderUrl(urlish)) {
      throw new Error("模型接口解析到了内网地址");
    }
  }
}
