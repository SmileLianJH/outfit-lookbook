function collectErrorDetails(error: unknown, seen = new Set<unknown>()): string[] {
  if (error === null || error === undefined || seen.has(error)) return [];
  if (typeof error === "string") return [error];
  if (typeof error !== "object") return [String(error)];
  seen.add(error);

  const record = error as Record<string, unknown>;
  return [
    record.name,
    record.message,
    record.code,
    ...collectErrorDetails(record.cause, seen),
  ].flatMap((value) => (typeof value === "string" ? [value] : []));
}

function isTransientDatabaseError(error: unknown) {
  const details = collectErrorDetails(error).join("\n");
  return /fetch failed|error connecting to database|connection terminated|econnreset|etimedout|econnrefused|enotfound|eai_again|socket hang up|network (?:error|connection)|timeout/i.test(
    details,
  );
}

export async function retryDatabaseOperation<T>(
  operation: () => Promise<T>,
  options: { attempts?: number; delaysMs?: number[] } = {},
) {
  const attempts = Math.max(1, options.attempts ?? 4);
  const delaysMs = options.delaysMs ?? [250, 750, 1500];
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isTransientDatabaseError(error) || attempt === attempts - 1) throw error;
      const delay = delaysMs[Math.min(attempt, delaysMs.length - 1)] ?? 0;
      if (delay > 0) {
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError;
}
