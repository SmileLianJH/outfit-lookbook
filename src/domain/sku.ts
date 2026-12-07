export type DocumentSkuProfile = {
  minLength: number;
  maxLength: number;
  shapes: string[];
};

const ANCHORED_SKU_REGEX =
  /(?:款号|货号|编号|外套|衬衫|衬衣|半裙|半身裙|裤子|牛仔裤|短裤|牛仔短裤|毛衫|毛衣|针织衫|T\s*恤|连衣裙|上衣|小衫|马甲|背心|风衣|皮衣|双面呢|羽绒服|羽绒马甲|吊带|套装|饰品|屁帘)\s*[：:\s]\s*([A-Z0-9]{7,14})(?![A-Z0-9])/gi;

const GENERAL_SKU_REGEX = /(?<![A-Z0-9\-])[A-Z0-9]{7,14}(?![A-Z0-9\-])/gi;

const NON_SKU_WORDS = new Set([
  "LOOKBOOK",
  "COLLECTION",
  "PRODUCT",
  "NEWPRODUCT",
  "GURUI2026",
  "INLIFE2026",
]);

export function tokenShape(token: string): string {
  return token
    .toUpperCase()
    .replace(/[A-Z]/g, "L")
    .replace(/[0-9]/g, "D");
}

export function isLikelyNonSku(rawToken: string): boolean {
  const token = rawToken.toUpperCase();
  if (token.length < 7 || token.length > 14) return true;
  if (NON_SKU_WORDS.has(token)) return true;
  if (/^20\d{2}[A-Z]{0,3}$/.test(token)) return true;
  if (!/[A-Z]/.test(token)) return true;
  const digitCount = (token.match(/\d/g) ?? []).length;
  if (digitCount < 3) return true;
  // Reject measurements/sizes/years with trailing units
  if (/^\d+(?:CM|MM|ML|KG|RMB|YUAN)$/i.test(token)) return true;
  return false;
}

export function extractAnchoredProductCodes(text: string): string[] {
  const codes = new Set<string>();
  for (const match of text.matchAll(ANCHORED_SKU_REGEX)) {
    const candidate = match[1]?.toUpperCase();
    if (candidate && !isLikelyNonSku(candidate)) {
      codes.add(candidate);
    }
  }
  return [...codes];
}

export function extractUniversalProductCodes(
  text: string,
  profile?: DocumentSkuProfile,
): string[] {
  const anchored = extractAnchoredProductCodes(text);
  const result = new Set<string>(anchored);
  const shapeSet = profile?.shapes.length ? new Set(profile.shapes) : null;

  for (const match of text.matchAll(GENERAL_SKU_REGEX)) {
    const candidate = match[0].toUpperCase();
    if (isLikelyNonSku(candidate)) continue;
    if (profile && shapeSet) {
      if (
        candidate.length < profile.minLength ||
        candidate.length > profile.maxLength ||
        !shapeSet.has(tokenShape(candidate))
      ) {
        continue;
      }
    }
    result.add(candidate);
  }

  return [...result];
}

export function learnDocumentSkuProfile(
  pageTexts: string[],
): DocumentSkuProfile | undefined {
  const anchoredAll = pageTexts.flatMap((text) => extractAnchoredProductCodes(text));
  const pool =
    anchoredAll.length >= 3
      ? anchoredAll
      : pageTexts.flatMap((text) => extractUniversalProductCodes(text));

  if (pool.length === 0) return undefined;

  const shapeCounts = new Map<string, number>();
  for (const code of pool) {
    const shape = tokenShape(code);
    shapeCounts.set(shape, (shapeCounts.get(shape) ?? 0) + 1);
  }

  const sortedShapes = [...shapeCounts.entries()].sort((a, b) => b[1] - a[1]);
  const frequentShapes = sortedShapes
    .filter(([, count]) => count >= 2)
    .map(([shape]) => shape);
  const selectedShapes =
    frequentShapes.length > 0 ? frequentShapes : [sortedShapes[0][0]];

  const matchingCodes = pool.filter((code) => selectedShapes.includes(tokenShape(code)));
  const lengths = matchingCodes.map((code) => code.length);
  return {
    minLength: Math.min(...lengths),
    maxLength: Math.max(...lengths),
    shapes: selectedShapes,
  };
}
