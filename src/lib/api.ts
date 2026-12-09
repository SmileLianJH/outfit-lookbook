import type { Look, Product, PublishedSnapshot } from "../domain/types";
import type { ImportJobStatus } from "./importPolling";

export type DirectorySummary = {
  id: string;
  name: string;
  brand: string;
  logoUrl?: string;
  coverImageUrl?: string;
  season: string;
  lookCount?: number;
  productCount?: number;
  reviewIssueCount?: number;
  description?: string;
  status: "draft" | "processing" | "review" | "published" | "failed";
  shareSlug: string;
  documentCount: number;
  updatedAt: string;
};

export type ImportJobSummary = {
  id: string;
  documentName: string;
  status: "queued" | "processing" | "review" | "failed";
  processedPages: number;
  totalPages: number;
  message?: string;
};

export type SourceDocumentSummary = {
  id: string;
  directoryId: string;
  fileName: string;
  byteSize: number;
  pageCount: number;
  createdAt: string;
  latestJob: {
    id: string;
    status: "queued" | "processing" | "review" | "failed" | string;
    processedPages: number;
    totalPages: number;
    message: string | null;
    resumePage: number;
    resumeLookIndex: number;
    checkpointLabel: string;
  } | null;
};

export type AiProviderInput = {
  id?: string;
  label: string;
  kind: "deepseek" | "openai-compatible";
  baseUrl: string;
  model: string;
  fallbackModel?: string;
  ocrMode: "deepseek" | "vision" | "disabled";
  maxPages: number;
  timeoutSeconds: number;
  apiKey?: string;
};

export type AiProviderView = Omit<AiProviderInput, "apiKey"> & {
  keyHint: string | null;
  enabled: boolean;
  lastTestedAt?: string;
};

export type ReviewIssue = {
  id: string;
  pageNumber: number;
  productCode: string | null;
  field: string;
  severity: string;
  message: string;
  resolved: boolean;
};

export type DirectoryReviewData = {
  directory: {
    id: string;
    name: string;
    brand: string;
    season: string;
    description: string;
    status: string;
  };
  looks: Look[];
  products: Product[];
  issues: ReviewIssue[];
};

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const originalMethod = (init?.method ?? "GET").toUpperCase();
  const shouldOverride =
    originalMethod === "PATCH" || originalMethod === "DELETE" || originalMethod === "PUT";
  const response = await fetch(path, {
    credentials: "include",
    ...init,
    method: shouldOverride ? "POST" : originalMethod,
    headers: {
      Accept: "application/json",
      ...(init?.headers ?? {}),
      ...(shouldOverride ? { "X-HTTP-Method-Override": originalMethod } : {}),
    },
  });
  if (!response.ok) {
    const message = await response.text().catch(() => "");
    throw new Error(message || `请求失败：${response.status}`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function getPublicSnapshot(slug: string) {
  return apiFetch<PublishedSnapshot>(`/api/public/sites/${encodeURIComponent(slug)}/snapshot`);
}

export function listDirectories() {
  return apiFetch<DirectorySummary[]>("/api/admin/directories");
}

export function createDirectory(input: {
  name: string;
  brand: string;
  season: string;
  description?: string;
}) {
  return apiFetch<DirectorySummary>("/api/admin/directories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function updateDirectory(id: string, input: Partial<DirectorySummary>) {
  return apiFetch<DirectorySummary>(`/api/admin/directories/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function uploadDirectoryLogo(directoryId: string, file: File) {
  return apiFetch<DirectorySummary>(`/api/admin/directories/${directoryId}/logo`, {
    method: "POST",
    headers: { "Content-Type": file.type || "image/png" },
    body: file,
  });
}

export function deleteDirectoryLogo(directoryId: string) {
  return apiFetch<DirectorySummary>(`/api/admin/directories/${directoryId}/logo`, {
    method: "DELETE",
  });
}

export function publishDirectory(id: string) {
  return apiFetch<{ slug: string; version: number }>(`/api/admin/directories/${id}/publish`, {
    method: "POST",
  });
}

export function rotateShareLink(id: string) {
  return apiFetch<{ slug: string }>(`/api/admin/directories/${id}/share/rotate`, {
    method: "POST",
  });
}

export function getImportStatus(id: string) {
  return apiFetch<ImportJobStatus>(`/api/admin/imports/${id}`);
}

export function listSourceDocuments(directoryId: string) {
  return apiFetch<SourceDocumentSummary[]>(`/api/admin/directories/${directoryId}/documents`);
}

export function reprocessSourceDocument(id: string) {
  return apiFetch<{
    jobId: string;
    status: string;
    resumePage?: number;
    resumeLookIndex?: number;
    checkpointLabel?: string;
  }>(`/api/admin/documents/${id}/reprocess`, { method: "POST" });
}

export function deleteSourceDocument(id: string) {
  return apiFetch<{
    deleted: boolean;
    documentId: string;
    fileName: string;
    remainingDocuments: number;
    cleanupWarnings: string[];
  }>(`/api/admin/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function sourceDocumentFileUrl(id: string) {
  return `/api/admin/documents/${encodeURIComponent(id)}/file`;
}

export function getDirectoryReview(id: string) {
  return apiFetch<DirectoryReviewData>(`/api/admin/directories/${id}/review`);
}

export function updateProduct(
  id: string,
  input: Pick<Product, "name" | "priceCents" | "fabric" | "description"> & {
    colors?: Array<{
      id?: string;
      name: string;
      swatchKey?: string;
      swatchUrl?: string;
    }>;
  },
) {
  return apiFetch<Product>(`/api/admin/products/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function uploadProductSwatch(id: string, file: Blob) {
  return apiFetch<{ swatchKey: string; swatchUrl: string }>(
    `/api/admin/products/${encodeURIComponent(id)}/swatch`,
    {
      method: "POST",
      headers: { "Content-Type": file.type || "image/png" },
      body: file,
    },
  );
}

export function resolveReviewIssue(id: string) {
  return apiFetch<{ id: string; resolved: boolean }>(`/api/admin/review-issues/${id}`, {
    method: "PATCH",
  });
}

export function listAiProviders() {
  return apiFetch<AiProviderView[]>("/api/admin/ai/providers");
}

export function saveAiProvider(input: AiProviderInput) {
  const path = input.id ? `/api/admin/ai/providers/${input.id}` : "/api/admin/ai/providers";
  return apiFetch<AiProviderView>(path, {
    method: input.id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function testAiProvider(id: string) {
  return apiFetch<{ ok: boolean; model: string; latencyMs: number; message: string }>(
    `/api/admin/ai/providers/${id}/test`,
    { method: "POST" },
  );
}

export type AdminUser = {
  id: string;
  email: string;
  displayName: string;
  role: string;
  sessionId: string;
};

export type AdminSessionItem = {
  id: string;
  userAgent: string;
  ipHint: string;
  expiresAt: string;
  lastSeenAt: string;
  createdAt: string;
  current: boolean;
};

export function adminLogin(email: string, password: string) {
  return apiFetch<{ authenticated: boolean; user: AdminUser }>("/api/admin/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

export function adminLogout() {
  return apiFetch<{ ok: boolean }>("/api/admin/auth/logout", {
    method: "POST",
  });
}

export function getAdminSession() {
  return apiFetch<{ authenticated: boolean; user: AdminUser }>("/api/admin/auth/me");
}

export function changeAdminPassword(input: {
  currentPassword: string;
  newPassword: string;
  revokeOtherSessions?: boolean;
}) {
  return apiFetch<{ ok: boolean }>("/api/admin/auth/change-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function listAdminSessions() {
  return apiFetch<AdminSessionItem[]>("/api/admin/auth/sessions");
}

export function revokeAdminSession(id: string) {
  return apiFetch<{ ok: boolean }>(`/api/admin/auth/sessions/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function createAdminUser(input: {
  email: string;
  displayName?: string;
  password: string;
}) {
  return apiFetch<{ id: string; email: string; displayName: string; role: string }>(
    "/api/admin/auth/users",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export function exportDirectoryUrl(id: string) {
  return `/api/admin/directories/${encodeURIComponent(id)}/export`;
}

export function updateLook(
  id: string,
  input: {
    collectionName?: string;
    productCodes?: string[];
    excluded?: boolean;
    sortOrder?: number;
  },
) {
  return apiFetch<{ id: string; productCodes: string[] }>(
    `/api/admin/looks/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export function replaceLookImage(id: string, file: Blob) {
  return apiFetch<{ id: string; imageKey: string; imageUrl: string }>(
    `/api/admin/looks/${encodeURIComponent(id)}/image`,
    {
      method: "POST",
      headers: { "Content-Type": file.type || "image/webp" },
      body: file,
    },
  );
}

export function createLook(
  directoryId: string,
  input: {
    image: Blob;
    collectionName?: string;
    productCodes: string[];
  },
) {
  const form = new FormData();
  form.append("image", input.image, "look.webp");
  if (input.collectionName) form.append("collectionName", input.collectionName);
  form.append("productCodes", JSON.stringify(input.productCodes));
  return apiFetch<Look>(
    `/api/admin/directories/${encodeURIComponent(directoryId)}/looks`,
    {
      method: "POST",
      body: form,
    },
  );
}

export function deleteLook(id: string) {
  return apiFetch<{ ok: boolean; id: string }>(
    `/api/admin/looks/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
  );
}

export function replaceProductImage(id: string, file: Blob) {
  return apiFetch<{ id: string; imageKey: string; imageUrl: string }>(
    `/api/admin/products/${encodeURIComponent(id)}/image`,
    {
      method: "POST",
      headers: { "Content-Type": file.type || "image/webp" },
      body: file,
    },
  );
}

async function retryTransient<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 800,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      // Do not retry auth or validation errors (400/401/403/404)
      if (/请求失败：40[0134]/.test(msg) || /未登录|无权限|不存在/.test(msg)) {
        throw error;
      }
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt));
      }
    }
  }
  throw lastError;
}

export function uploadAsset(key: string, blob: Blob, contentType = "image/webp") {
  return retryTransient(() =>
    apiFetch<{ key: string; url: string }>(
      `/api/admin/assets/${key.split("/").map(encodeURIComponent).join("/")}`,
      {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: blob,
      },
    ),
  );
}

export function startImportJob(input: {
  directoryId: string;
  sourceDocumentId: string;
  totalPages: number;
  brandProfile?: Record<string, unknown>;
}) {
  return retryTransient(() =>
    apiFetch<{ jobId: string; resumePage: number; totalPages: number }>(
      "/api/admin/imports/start",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    ),
  );
}

export function submitImportPage(jobId: string, pageNumber: number, payload: unknown) {
  return retryTransient(() =>
    apiFetch<{ ok: boolean; pageNumber: number; nextPage: number }>(
      `/api/admin/imports/${encodeURIComponent(jobId)}/pages/${pageNumber}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    ),
  );
}

export function finalizeImportJob(jobId: string) {
  return retryTransient(() =>
    apiFetch<{
      ok: boolean;
      status: string;
      looksCount: number;
      productsCount: number;
      missingCodes: string[];
    }>(`/api/admin/imports/${encodeURIComponent(jobId)}/finalize`, {
      method: "POST",
    }),
  );
}

export function analyzePageWithAi(input: {
  imageBase64: string;
  mimeType?: string;
  pageNumber: number;
  knownCodes?: string[];
  pageHint?: string;
}) {
  return apiFetch<{
    ok: boolean;
    provider: "external" | "workers-ai" | "none";
    pageKind?: "look" | "catalog" | "hybrid" | "other";
    looks: Array<{
      productCodes: string[];
      box?: { x: number; y: number; width: number; height: number };
    }>;
    products: Array<{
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
    }>;
    error?: string;
  }>("/api/admin/ai/analyze-page", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function uploadPdfInChunks(
  file: File,
  directoryId: string,
  onProgress: (progress: number) => void,
): Promise<{ uploadId: string; sourceDocumentId: string; jobId: string }> {
  const chunkSize = 4 * 1024 * 1024;
  const totalChunks = Math.ceil(file.size / chunkSize);
  const init = await apiFetch<{ uploadId: string }>("/api/admin/uploads/init", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      directoryId,
      fileName: file.name,
      size: file.size,
      type: file.type || "application/pdf",
      totalChunks,
    }),
  });

  for (let index = 0; index < totalChunks; index += 1) {
    const chunk = file.slice(index * chunkSize, (index + 1) * chunkSize);
    await retryTransient(() =>
      apiFetch<{ received: number }>(
        `/api/admin/uploads/${init.uploadId}/chunks/${index}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/octet-stream" },
          body: chunk,
        },
      ),
    );
    onProgress(Math.round(((index + 1) / totalChunks) * 82));
  }

  const completed = await apiFetch<{ sourceDocumentId: string; jobId: string }>(
    `/api/admin/uploads/${init.uploadId}/complete`,
    { method: "POST" },
  );
  onProgress(88);
  return {
    uploadId: init.uploadId,
    sourceDocumentId: completed.sourceDocumentId,
    jobId: completed.jobId,
  };
}
