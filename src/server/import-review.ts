export type LookProductReference = {
  pageNumber: number;
  productCodes: string[];
};

export type MissingLookProduct = {
  pageNumber: number;
  code: string;
};

export function collectMissingLookProducts(
  looks: LookProductReference[],
  availableCodes: Iterable<string>,
) {
  const available = new Set(
    Array.from(availableCodes, (code) => code.trim().toUpperCase()).filter(Boolean),
  );
  const seen = new Set<string>();
  const missing: MissingLookProduct[] = [];

  for (const look of looks) {
    for (const rawCode of look.productCodes) {
      const code = rawCode.trim().toUpperCase();
      if (!code || available.has(code)) continue;
      const key = `${look.pageNumber}:${code}`;
      if (seen.has(key)) continue;
      seen.add(key);
      missing.push({ pageNumber: look.pageNumber, code });
    }
  }

  return missing;
}

export function shouldRefreshProductAsset(
  existingSourceDocumentId: string | null,
  currentSourceDocumentId: string,
) {
  return existingSourceDocumentId === currentSourceDocumentId;
}

export function shouldUseCatalogAi(
  refreshAssetsOnly: boolean,
  allProductsExist: boolean,
  extractedFieldsIncomplete: boolean,
) {
  if (!extractedFieldsIncomplete) return false;
  return !(refreshAssetsOnly && allProductsExist);
}
