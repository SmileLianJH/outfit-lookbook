export type ImportJobState = "queued" | "processing" | "review" | "failed";

export type ImportJobStatus = {
  id: string;
  documentName: string;
  status: ImportJobState;
  processedPages: number;
  totalPages: number;
  message: string | null;
  issues: unknown[];
  resumePage?: number;
  resumeLookIndex?: number;
  checkpointLabel?: string;
};

type PollOptions = {
  load?: (id: string) => Promise<ImportJobStatus>;
  onUpdate?: (status: ImportJobStatus) => void;
  intervalMs?: number;
  signal?: AbortSignal;
};

export function calculateImportProgress(status: {
  status: ImportJobState;
  processedPages: number;
  totalPages: number;
}) {
  if (status.status === "review") return 100;
  const ratio =
    status.totalPages > 0
      ? Math.min(1, Math.max(0, status.processedPages / status.totalPages))
      : 0;
  return Math.min(99, 92 + Math.round(ratio * 8));
}

function wait(intervalMs: number, signal?: AbortSignal) {
  if (intervalMs <= 0) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, intervalMs);
    signal?.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        reject(new DOMException("导入任务轮询已取消", "AbortError"));
      },
      { once: true },
    );
  });
}

export async function pollImportJob(
  jobId: string,
  options: PollOptions = {},
) {
  const load = options.load;
  if (!load) throw new Error("缺少导入任务读取函数");
  const intervalMs = options.intervalMs ?? 2000;

  while (true) {
    if (options.signal?.aborted) {
      throw new DOMException("导入任务轮询已取消", "AbortError");
    }

    const status = await load(jobId);
    options.onUpdate?.(status);
    if (status.status === "review" || status.status === "failed") return status;

    await wait(intervalMs, options.signal);
  }
}
