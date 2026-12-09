import { extractUniversalProductCodes, type DocumentSkuProfile } from "./sku";

export type PositionedCode = {
  code: string;
  x: number;
};

export type PageSignals = {
  codes: string[];
  largeImageCount: number;
  productImageCount: number;
  textCharacters: number;
};

export type PageKind = "catalog" | "look" | "cover" | "guide";

export type LayoutBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type LinkableLook = {
  id: string;
  productCodes: string[];
};

export function extractProductCodes(
  text: string,
  profile?: DocumentSkuProfile,
): string[] {
  return extractUniversalProductCodes(text, profile);
}

export function groupCodesByPageHalf(
  codes: PositionedCode[],
  pageWidth: number,
): { left: string[]; right: string[] } {
  const middle = pageWidth / 2;
  return {
    left: [...new Set(codes.filter((item) => item.x < middle).map((item) => item.code))],
    right: [...new Set(codes.filter((item) => item.x >= middle).map((item) => item.code))],
  };
}

export function classifyPdfPage(signals: PageSignals): PageKind {
  if (signals.codes.length >= 4 && signals.productImageCount >= 4) return "catalog";
  if (signals.codes.length > 0 && signals.largeImageCount > 0) return "look";
  if (signals.textCharacters < 120 && signals.largeImageCount === 0) return "cover";
  return "guide";
}

export function linkLooksToProducts<
  TLook extends LinkableLook,
  TProduct extends { code: string },
>(looks: TLook[], products: TProduct[]) {
  const productCodes = new Set(products.map((product) => product.code));
  const referencedCodes = new Set(looks.flatMap((look) => look.productCodes));

  return {
    looks: looks.map((look) => ({
      ...look,
      productCodes: look.productCodes.filter((code) => productCodes.has(code)),
    })),
    missingCodes: [...new Set(looks.flatMap((look) => look.productCodes))]
      .filter((code) => !productCodes.has(code))
      .sort(),
    detailOnlyCodes: products
      .map((product) => product.code)
      .filter((code) => !referencedCodes.has(code))
      .sort(),
  };
}

export function mergeEquivalentLooks<TLook extends {
  id: string;
  sourceDocumentId: string;
  collectionName: string;
  imageUrl: string;
  images?: { url: string; pageNumber: number }[];
  memberIds?: string[];
  pageNumber: number;
  productCodes: string[];
}>(
  looks: TLook[],
): Array<TLook & { images: { url: string; pageNumber: number }[]; memberIds: string[] }> {
  const groups = new Map<string, TLook[]>();
  for (const look of looks) {
    const key = [...look.productCodes].sort().join("|");
    groups.set(key, [...(groups.get(key) ?? []), look]);
  }

  return [...groups.values()].map((group) => {
    const first = group[0];
    const images = group.flatMap((look) =>
      look.images?.length
        ? look.images
        : [{ url: look.imageUrl, pageNumber: look.pageNumber }],
    );
    const uniqueImages = images.filter(
      (image, index) => images.findIndex((entry) => entry.url === image.url) === index,
    );
    return {
      ...first,
      images: uniqueImages,
      memberIds: [...new Set(group.flatMap((look) => look.memberIds ?? [look.id]))],
    };
  });
}

export function buildLookPanels(input: {
  codes: Array<{ code: string; x: number; y: number }>;
  images: LayoutBox[];
}): Array<{ productCodes: string[]; images: LayoutBox[] }> {
  const groups: Array<{
    codes: Array<{ code: string; x: number; y: number }>;
    x: number;
    minX: number;
    maxX: number;
  }> = [];
  for (const code of [...input.codes].sort((a, b) => a.x - b.x || b.y - a.y)) {
    const current = groups.at(-1);
    if (!current || Math.abs(current.x - code.x) > 28) {
      groups.push({ codes: [code], x: code.x, minX: code.x, maxX: code.x });
    } else {
      current.codes.push(code);
      current.x =
        current.codes.reduce((total, item) => total + item.x, 0) / current.codes.length;
      current.minX = Math.min(current.minX, code.x);
      current.maxX = Math.max(current.maxX, code.x);
    }
  }

  const imageMetrics = (image: LayoutBox, group: (typeof groups)[number]) => {
    const left = image.x;
    const right = image.x + image.width;
    const center = image.x + image.width / 2;
    const horizEdgeDist =
      group.x < left - 16
        ? left - 16 - group.x
        : group.x > right + 16
          ? group.x - (right + 16)
          : 0;
    const centerDist = Math.abs(center - group.x);
    return { horizEdgeDist, centerDist };
  };

  const compareImagesForGroup = (
    a: LayoutBox,
    b: LayoutBox,
    group: (typeof groups)[number],
  ) => {
    const ma = imageMetrics(a, group);
    const mb = imageMetrics(b, group);
    if (ma.horizEdgeDist !== mb.horizEdgeDist) return ma.horizEdgeDist - mb.horizEdgeDist;
    return ma.centerDist - mb.centerDist;
  };

  return groups
    .map((group) => {
      const orderedCodes = [...group.codes].sort((a, b) => b.y - a.y);
      const matchedImages =
        groups.length === 1
          ? [...input.images]
          : input.images.filter((image) => {
              const nearest = groups.reduce((best, candidate) => {
                const mCandidate = imageMetrics(image, candidate);
                const mBest = imageMetrics(image, best);
                if (mCandidate.horizEdgeDist !== mBest.horizEdgeDist) {
                  return mCandidate.horizEdgeDist < mBest.horizEdgeDist ? candidate : best;
                }
                return mCandidate.centerDist < mBest.centerDist ? candidate : best;
              });
              return nearest === group;
            });
      const images = matchedImages.sort((a, b) => compareImagesForGroup(a, b, group));
      return {
        productCodes: [...new Set(orderedCodes.map((item) => item.code))],
        images,
      };
    })
    .filter((group) => group.productCodes.length > 0 && group.images.length > 0);
}
