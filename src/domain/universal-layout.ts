import type { ImagePlacement } from "./pdf-layout";

export type UniversalPageKind =
  | "separate_look"
  | "separate_catalog"
  | "hybrid_spread"
  | "vision_required"
  | "cover"
  | "guide";

export type ClassifiedPageImages = {
  largeImages: ImagePlacement[];
  productImages: ImagePlacement[];
  swatchImages: ImagePlacement[];
};

export type UniversalPageSignals = {
  codes: string[];
  largeImageCount: number;
  productImageCount: number;
  textCharacters: number;
  structuredFieldCount?: number;
};

export type BrandLayoutStrategy = {
  mode: Extract<
    UniversalPageKind,
    "separate_look" | "separate_catalog" | "hybrid_spread" | "vision_required"
  >;
  label: string;
  requiresVision: boolean;
};

export const UNIVERSAL_STRATEGIES: Record<BrandLayoutStrategy["mode"], BrandLayoutStrategy> = {
  separate_look: {
    mode: "separate_look",
    label: "独立穿搭页（需跨页关联）",
    requiresVision: false,
  },
  separate_catalog: {
    mode: "separate_catalog",
    label: "独立单品目录页",
    requiresVision: false,
  },
  hybrid_spread: {
    mode: "hybrid_spread",
    label: "同页混排穿搭与单品",
    requiresVision: false,
  },
  vision_required: {
    mode: "vision_required",
    label: "无文本层/曲转文字页（需视觉识别）",
    requiresVision: true,
  },
};

export function classifyPageImages(
  images: ImagePlacement[],
  pageWidth: number,
  pageHeight: number,
): ClassifiedPageImages {
  const safeWidth = Math.max(1, pageWidth);
  const safeHeight = Math.max(1, pageHeight);
  const nonBackground = images.filter(
    (img) => !(img.width >= safeWidth * 0.92 && img.height >= safeHeight * 0.92),
  );

  const largeImages = nonBackground.filter(
    (img) => img.height >= safeHeight * 0.42 && img.width >= safeWidth * 0.12,
  );
  const productImages = nonBackground.filter(
    (img) =>
      img.width >= safeWidth * 0.022 &&
      img.width <= safeWidth * 0.16 &&
      img.height >= safeHeight * 0.065 &&
      img.height <= safeHeight * 0.25,
  );
  const swatchImages = nonBackground.filter(
    (img) =>
      img.width >= 14 &&
      img.width <= 42 &&
      img.height >= 14 &&
      img.height <= 42 &&
      Math.abs(img.width - img.height) <= 12,
  );

  return { largeImages, productImages, swatchImages };
}

export function countStructuredProductSignals(text: string): number {
  const matches = text.match(/(?:颜色|面料|价格|款号|货号|说明|FAB)\s*[：:]/g);
  const plainLabels = text.match(/\b(?:颜色|面料|价格|FAB)\b/g);
  return (matches?.length ?? 0) + (plainLabels?.length ?? 0);
}

export function classifyUniversalPage(signals: UniversalPageSignals): UniversalPageKind {
  if (
    signals.textCharacters < 20 &&
    (signals.largeImageCount > 0 || signals.productImageCount > 0)
  ) {
    return "vision_required";
  }
  if (
    signals.largeImageCount >= 1 &&
    signals.productImageCount >= 2 &&
    signals.codes.length >= 2 &&
    (signals.structuredFieldCount ?? 0) >= 2
  ) {
    return "hybrid_spread";
  }
  if (
    signals.codes.length >= 2 &&
    signals.productImageCount >= 2 &&
    signals.largeImageCount === 0
  ) {
    return "separate_catalog";
  }
  if (signals.codes.length >= 1 && signals.largeImageCount >= 1) {
    return "separate_look";
  }
  if (signals.textCharacters < 120 && signals.largeImageCount === 0) {
    return "cover";
  }
  return "guide";
}
