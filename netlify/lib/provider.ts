import { decryptSecret, encryptSecret, isSafeProviderUrl, maskSecret } from "../../src/server/security";

export type StoredProvider = {
  id: string;
  label: string;
  kind: "deepseek" | "openai-compatible";
  base_url: string;
  model: string;
  fallback_model: string | null;
  ocr_mode: "deepseek" | "vision" | "disabled";
  max_pages: number;
  timeout_seconds: number;
  encrypted_api_key: string;
  key_hint: string;
  enabled: boolean;
  is_default: boolean;
  last_tested_at: string | null;
};

export type ProviderSecret = Omit<StoredProvider, "apiKey"> & {
  apiKey: string;
};

export function readMasterKey() {
  const key = process.env.AI_SECRET_ENCRYPTION_KEY;
  if (!key) throw new Error("尚未配置 AI_SECRET_ENCRYPTION_KEY");
  return key;
}

export function encryptProviderKey(apiKey: string) {
  return encryptSecret(apiKey, readMasterKey());
}

export function decryptProviderKey(provider: StoredProvider): ProviderSecret {
  if (!isSafeProviderUrl(provider.base_url)) {
    throw new Error("模型接口地址不安全");
  }
  return {
    ...provider,
    apiKey: decryptSecret(provider.encrypted_api_key, readMasterKey()),
  };
}

export function providerView(provider: StoredProvider) {
  const { encrypted_api_key: _, ...safe } = provider;
  return {
    id: safe.id,
    label: safe.label,
    kind: safe.kind,
    baseUrl: safe.base_url,
    model: safe.model,
    fallbackModel: safe.fallback_model ?? "",
    ocrMode: safe.ocr_mode,
    maxPages: safe.max_pages,
    timeoutSeconds: safe.timeout_seconds,
    keyHint: safe.key_hint || maskSecret("unknown"),
    enabled: safe.enabled,
    isDefault: safe.is_default,
    lastTestedAt: safe.last_tested_at,
  };
}
