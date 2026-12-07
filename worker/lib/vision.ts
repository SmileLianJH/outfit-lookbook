import { assertSafeProviderUrl, decryptSecret } from "./security";
import type { WorkerEnv } from "./types";

export type VisionAnalysisInput = {
  imageBase64: string;
  mimeType?: string;
  pageNumber: number;
  knownCodes?: string[];
  pageHint?: string;
};

export type VisionLookBox = {
  productCodes: string[];
  box?: { x: number; y: number; width: number; height: number };
};

export type VisionProductItem = {
  code: string;
  name?: string;
  price?: number;
  fabric?: string;
  description?: string;
  colors?: Array<{
    name: string;
    hex?: string;
    swatchBox?: { x: number; y: number; width: number; height: number };
  }>;
  imageBox?: { x: number; y: number; width: number; height: number };
};

export type VisionAnalysisResult = {
  ok: boolean;
  provider: "external" | "workers-ai" | "none";
  pageKind?: "look" | "catalog" | "hybrid" | "other";
  looks: VisionLookBox[];
  products: VisionProductItem[];
  error?: string;
};

type ProviderRow = {
  id: string;
  label: string;
  base_url: string;
  model: string;
  ocr_mode: string;
  timeout_seconds: number;
  encrypted_api_key: string;
};

function parseJsonPayload(content: string): {
  pageKind?: "look" | "catalog" | "hybrid" | "other";
  looks?: VisionLookBox[];
  products?: VisionProductItem[];
} {
  const trimmed = content.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return {};
  try {
    return JSON.parse(trimmed.slice(start, end + 1)) as {
      pageKind?: "look" | "catalog" | "hybrid" | "other";
      looks?: VisionLookBox[];
      products?: VisionProductItem[];
    };
  } catch {
    return {};
  }
}

function buildVisionPrompt(input: VisionAnalysisInput): string {
  const hints = input.knownCodes?.length
    ? `本页或本册已知参考货号：${input.knownCodes.join("、")}。`
    : "";
  return [
    "你是服装品牌画册/穿搭手册的结构化识图助手，请只返回严格 JSON，不要输出 markdown 代码块或解释文字。",
    hints,
    input.pageHint ? `页面提示：${input.pageHint}` : "",
    '返回格式：{"pageKind":"look|catalog|hybrid|other","looks":[{"productCodes":["货号"],"box":{"x":0,"y":0,"width":0,"height":0}}],"products":[{"code":"货号","name":"品类或名称","price":数字人民币,"fabric":"面料成分","description":"版型与卖点说明","colors":[{"name":"颜色名","hex":"#RRGGBB"}],"imageBox":{"x":0,"y":0,"width":0,"height":0}}]}。',
    "所有 box/imageBox 坐标均为整页归一化比例 0-1（左上角为原点）。无法确定数字填 0，无法确定文本填空字符串。",
  ]
    .filter(Boolean)
    .join("\n");
}

function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

export async function analyzePageWithVision(
  env: WorkerEnv,
  input: VisionAnalysisInput,
): Promise<VisionAnalysisResult> {
  const mimeType = input.mimeType || "image/webp";
  const dataUrl = `data:${mimeType};base64,${input.imageBase64}`;
  const prompt = buildVisionPrompt(input);

  // 1. Prefer user-configured external vision provider if enabled & encryption key exists
  const provider = await env.DB.prepare(
    `SELECT id, label, base_url, model, ocr_mode, timeout_seconds, encrypted_api_key
     FROM ai_providers
     WHERE enabled = 1 AND ocr_mode = 'vision'
     ORDER BY is_default DESC, updated_at DESC
     LIMIT 1`,
  ).first<ProviderRow>();

  if (provider && env.AI_SECRET_ENCRYPTION_KEY) {
    try {
      assertSafeProviderUrl(provider.base_url);
      const apiKey = await decryptSecret(
        provider.encrypted_api_key,
        env.AI_SECRET_ENCRYPTION_KEY,
      );
      const response = await fetch(endpoint(provider.base_url, "chat/completions"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: provider.model,
          response_format: { type: "json_object" },
          temperature: 0,
          max_tokens: 2200,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
              ],
            },
          ],
        }),
        redirect: "error",
        signal: AbortSignal.timeout(Math.min(provider.timeout_seconds || 60, 90) * 1000),
      });
      if (response.ok) {
        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const parsed = parseJsonPayload(payload.choices?.[0]?.message?.content ?? "");
        return {
          ok: true,
          provider: "external",
          pageKind: parsed.pageKind,
          looks: parsed.looks ?? [],
          products: parsed.products ?? [],
        };
      }
    } catch (cause) {
      console.error(
        JSON.stringify({
          message: "external vision provider failed",
          pageNumber: input.pageNumber,
          error: cause instanceof Error ? cause.message : String(cause),
        }),
      );
    }
  }

  // 2. Fall back to Cloudflare Workers AI built-in vision model (Free Tier friendly)
  if (env.AI) {
    try {
      const response = (await env.AI.run(
        "@cf/meta/llama-3.2-11b-vision-instruct" as keyof AiModels,
        {
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "image_url", image_url: { url: dataUrl } },
              ],
            },
          ],
          max_tokens: 2000,
        } as never,
      )) as { response?: string } | undefined;
      const parsed = parseJsonPayload(response?.response ?? "");
      return {
        ok: true,
        provider: "workers-ai",
        pageKind: parsed.pageKind,
        looks: parsed.looks ?? [],
        products: parsed.products ?? [],
      };
    } catch (cause) {
      return {
        ok: false,
        provider: "workers-ai",
        looks: [],
        products: [],
        error: cause instanceof Error ? cause.message : "Workers AI 识图失败",
      };
    }
  }

  return {
    ok: false,
    provider: "none",
    looks: [],
    products: [],
    error: "未配置可用视觉模型",
  };
}
