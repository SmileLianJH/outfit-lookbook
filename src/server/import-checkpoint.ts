export type ImportCheckpoint = {
  nextPageNumber: number;
  nextLookIndex: number;
  label: string;
};

export function nextLookCheckpoint(pageNumber: number, lookIndex: number): ImportCheckpoint {
  return {
    nextPageNumber: pageNumber,
    nextLookIndex: lookIndex + 1,
    label: `第 ${pageNumber} 页完成第 ${lookIndex + 1} 套`,
  };
}

export function nextPageCheckpoint(pageNumber: number): ImportCheckpoint {
  return {
    nextPageNumber: pageNumber + 1,
    nextLookIndex: 0,
    label: `第 ${pageNumber} 页已完成`,
  };
}

export function lookAssetKey(
  sourceDocumentId: string,
  pageNumber: number,
  panelIndex: number,
  photoIndex: number,
) {
  return `looks/${sourceDocumentId}/p${pageNumber}-${panelIndex}-${photoIndex}.webp`;
}

export function shouldSkipLook(
  pageNumber: number,
  lookIndex: number,
  startPage: number,
  startLookIndex: number,
) {
  return pageNumber === startPage && lookIndex < startLookIndex;
}
