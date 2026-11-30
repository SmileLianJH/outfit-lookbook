import type { Look, Product, PublishedSnapshot } from "../domain/types";
import type { ImportJobStatus } from "./importPolling";

export type DirectorySummary = {
  id: string;
  name: string;
  brand: string;
  logoUrl?: string;
  season: string;
  lookCount?: number;
  productCount?: number;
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
  const response = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.headers ?? {}),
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
  input: Pick<Product, "name" | "priceCents" | "fabric" | "description">,
) {
  return apiFetch<Product>(`/api/admin/products/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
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

export async function uploadPdfInChunks(
  file: File,
  directoryId: string,
  onProgress: (progress: number) => void,
): Promise<{ uploadId: string; jobId: string }> {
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
    await apiFetch<{ received: number }>(
      `/api/admin/uploads/${init.uploadId}/chunks/${index}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: chunk,
      },
    );
    onProgress(Math.round(((index + 1) / totalChunks) * 82));
  }

  const completed = await apiFetch<{ jobId: string }>(
    `/api/admin/uploads/${init.uploadId}/complete`,
    { method: "POST" },
  );
  onProgress(88);
  return { uploadId: init.uploadId, jobId: completed.jobId };
}
