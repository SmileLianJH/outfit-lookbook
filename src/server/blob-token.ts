function collectErrorMessages(error: unknown, seen = new Set<unknown>()): string[] {
  if (error === null || error === undefined || seen.has(error)) return [];
  if (typeof error === "string") return [error];
  if (typeof error !== "object") return [String(error)];
  seen.add(error);

  const record = error as Record<string, unknown>;
  return [
    record.message,
    ...collectErrorMessages(record.cause, seen),
  ].flatMap((value) => (typeof value === "string" ? [value] : []));
}

export function isBlobsTokenExpiredError(error: unknown) {
  const message = collectErrorMessages(error).join("\n");
  return /Netlify Blobs[\s\S]*Token expired|Failed to decode token:\s*Token expired/i.test(
    message,
  );
}

export function shouldContinueAfterBlobExpiry(
  previousAttempt: number,
  elapsedMs: number,
) {
  // 正常运行超过 30 秒后再次过期，说明这是新的长任务阶段，可重新计数。
  return elapsedMs >= 30_000 || previousAttempt < 2;
}
