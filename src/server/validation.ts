import { z } from "zod";
import { isSafeProviderUrl } from "./security";

export const directoryInputSchema = z.object({
  name: z.string().trim().min(1, "目录名称不能为空").max(120),
  brand: z.string().trim().max(80).default(""),
  season: z.string().trim().max(80).default(""),
  description: z.string().trim().max(500).default(""),
});

export const uploadInitSchema = z.object({
  directoryId: z.string().uuid(),
  fileName: z.string().trim().min(1).max(255),
  size: z
    .number()
    .int()
    .positive()
    .max(100 * 1024 * 1024, "首版单个 PDF 不能超过 100MB"),
  type: z.literal("application/pdf"),
  totalChunks: z.number().int().min(1).max(25),
});

export const providerInputSchema = z.object({
  label: z.string().trim().min(1).max(120),
  kind: z.enum(["deepseek", "openai-compatible"]),
  baseUrl: z
    .string()
    .url()
    .refine(isSafeProviderUrl, "模型接口必须是安全的 HTTPS 公网地址"),
  model: z.string().trim().min(1).max(160),
  fallbackModel: z.string().trim().max(160).optional().or(z.literal("")),
  ocrMode: z.enum(["deepseek", "vision", "disabled"]),
  maxPages: z.number().int().min(1).max(1000),
  timeoutSeconds: z.number().int().min(10).max(180),
  apiKey: z.string().max(1000).optional(),
});
