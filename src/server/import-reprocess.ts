import type { ImportCheckpoint } from "./import-checkpoint";

export function resolveReprocessStart(
  latestJobStatus: string | null,
  checkpoint: ImportCheckpoint,
) {
  if (latestJobStatus === "review") {
    return {
      startPage: 1,
      startLookIndex: 0,
      restartFromBeginning: true,
    };
  }

  return {
    startPage: checkpoint.nextPageNumber,
    startLookIndex: checkpoint.nextLookIndex,
    restartFromBeginning: false,
  };
}
