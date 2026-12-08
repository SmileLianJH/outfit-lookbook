import type { DocumentSkuProfile } from "./sku";
import { extractProductCodes } from "./catalog";

export type PositionedText = {
  text: string;
  x: number;
  y: number;
};

export type PositionedCode = {
  code: string;
  x: number;
  y: number;
};

export type ProductImageBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ExtractedCatalogProduct = {
  code: string;
  name: string;
  priceCents: number;
  fabric: string;
  description: string;
  colorNames: string[];
  imageBox: ProductImageBox | null;
  swatchBoxes: ProductImageBox[];
};

/**
 * Compute horizontal column boundaries for a product cell using same-row neighbor codes
 * so candidate product images cannot cross into adjacent columns.
 */
function resolveProductColumnBounds(code: PositionedCode, codes?: PositionedCode[]) {
  const sameRowNeighbors = (codes ?? []).filter(
    (other) =>
      !(other.code === code.code && Math.abs(other.x - code.x) < 1 && Math.abs(other.y - code.y) < 1) &&
      Math.abs(other.y - code.y) < 80,
  );
  const leftNeighbor = sameRowNeighbors
    .filter((other) => other.x < code.x - 20)
    .sort((a, b) => b.x - a.x)[0];
  const rightNeighbor = sameRowNeighbors
    .filter((other) => other.x > code.x + 20)
    .sort((a, b) => a.x - b.x)[0];

  const columnLeft = leftNeighbor
    ? Math.max(code.x - 10, leftNeighbor.x + Math.min(120, (code.x - leftNeighbor.x) * 0.5))
    : code.x - 10;
  const columnRight = rightNeighbor
    ? Math.min(code.x + 132, rightNeighbor.x - 6)
    : code.x + 132;
  const columnCenterX = (columnLeft + columnRight) / 2;
  const maxCenterOffset = Math.min(55, (columnRight - columnLeft) * 0.45);

  return { columnLeft, columnRight, columnCenterX, maxCenterOffset };
}

export function extractProductFromCell(input: {
  code: PositionedCode;
  codes?: PositionedCode[];
  texts: PositionedText[];
  images: ProductImageBox[];
  category?: string;
}): ExtractedCatalogProduct {
  const { code, codes, texts, images } = input;
  const { columnLeft, columnRight, columnCenterX, maxCenterOffset } =
    resolveProductColumnBounds(code, codes);
  const cellLeft = Math.max(code.x - 32, columnLeft - 24);
  const cellRight = Math.min(code.x + 125, columnRight);
  const cell = texts.filter(
    (item) =>
      item.x >= cellLeft &&
      item.x < cellRight &&
      item.y < code.y - 2 &&
      item.y > code.y - 205,
  );
  const lines = new Map<number, PositionedText[]>();
  for (const item of cell) {
    const key = Math.round(item.y);
    const existing = lines.get(key) ?? [];
    if (!existing.some((entry) => entry.text === item.text && Math.abs(entry.x - item.x) < 0.2)) {
      existing.push(item);
    }
    lines.set(key, existing);
  }
  const ordered = [...lines.entries()]
    .map(([y, values]) => ({ y, values: values.sort((a, b) => a.x - b.x) }))
    .sort((a, b) => b.y - a.y);
  const findLine = (label: string) =>
    ordered.find((line) => line.values.some((item) => item.text === label));
  const valueAfter = (line: { values: PositionedText[] } | undefined, label: string) =>
    line?.values
      .filter((item) => item.text !== label)
      .map((item) => item.text)
      .join("") ?? "";

  const colorLine = findLine("颜色");
  const fabricLine = findLine("面料");
  const priceLine = findLine("价格");
  const fabLine = findLine("FAB");
  const descLine = ordered.find((line) =>
    line.values.some((item) => /^说明[：:]?/.test(item.text)),
  );
  const rawColorText = colorLine
    ? ordered
        .filter(
          (line) =>
            line.y <= colorLine.y &&
            line.y > (fabricLine?.y ?? priceLine?.y ?? colorLine.y - 24),
        )
        .map((line) => valueAfter(line, "颜色").replace(/^[：:]\s*/, ""))
        .join("\n")
        .trim()
    : "";
  const parsedColorNames = rawColorText
    ? rawColorText
        .split(/\s*[/／、,，\n]+\s*/)
        .map((name) => name.trim())
        .filter(Boolean)
    : [];
  const colorNames = parsedColorNames.length > 0 ? [...parsedColorNames] : ["待确认颜色"];
  let fabric = "";
  if (fabricLine) {
    fabric = ordered
      .filter(
        (line) =>
          line.y <= fabricLine.y && line.y > (priceLine?.y ?? fabricLine.y - 30),
      )
      .map((line) => valueAfter(line, "面料"))
      .join("")
      .trim();
  }
  const description = fabLine
    ? ordered
        .filter((line) => line.y <= fabLine.y && line.y > code.y - 175)
        .map((line) => valueAfter(line, "FAB"))
        .join("")
        .trim()
    : descLine
      ? ordered
          .filter((line) => line.y <= descLine.y && line.y > code.y - 140)
          .map((line) =>
            line.values
              .map((item) => item.text.replace(/^说明[：:]\s*/, ""))
              .join(""),
          )
          .join("")
          .trim()
      : "";

  let priceText = valueAfter(priceLine, "价格");
  let priceMatch = priceText.match(/\d+(?:\.\d+)?/);
  if (!priceMatch) {
    const labels = ordered.filter((line) =>
      line.values.some((item) => item.text === "价格"),
    );
    for (const line of labels) {
      const values = line.values.filter(
        (item) => item.text !== "价格" && /\d/.test(item.text),
      );
      const match = values.map((item) => item.text).join("").match(/\d+(?:\.\d+)?/);
      if (match) {
        priceText = values.map((item) => item.text).join("");
        priceMatch = match;
        break;
      }
    }
  }

  const hasCodeLabel = texts.some(
    (item) =>
      Math.abs(item.y - code.y) < 12 &&
      item.x >= code.x - 45 &&
      item.x <= code.x + 20 &&
      /^(?:款号|货号|编号)[：:]?$/.test(item.text),
  );
  const filterSameColumnImages = (minOffsetY: number, maxOffsetY: number) =>
    images
      .filter((image) => {
        const centerX = image.x + image.width / 2;
        return (
          image.width >= 44 &&
          image.width < 175 &&
          image.height >= 70 &&
          image.height < 190 &&
          image.y >= code.y + minOffsetY &&
          image.y < code.y + maxOffsetY &&
          image.y + image.height <= code.y + maxOffsetY + 150 &&
          centerX >= columnLeft &&
          centerX <= columnRight &&
          Math.abs(centerX - columnCenterX) <= maxCenterOffset &&
          image.x >= columnLeft - 8 &&
          image.x + image.width <= columnRight + 8
        );
      })
      .sort((a, b) => {
        const scoreA =
          Math.abs(a.x + a.width / 2 - columnCenterX) + Math.abs(a.y - (code.y + 15)) * 0.25;
        const scoreB =
          Math.abs(b.x + b.width / 2 - columnCenterX) + Math.abs(b.y - (code.y + 15)) * 0.25;
        return scoreA - scoreB;
      });

  const primaryImages = filterSameColumnImages(-4, 72);
  const labeledImages =
    primaryImages.length === 0 && hasCodeLabel ? filterSameColumnImages(50, 165) : [];
  const imageBox = (primaryImages[0] ?? labeledImages[0]) ?? null;
  const swatchBoxes = images
    .filter(
      (image) =>
        image.width >= 15 &&
        image.width <= 38 &&
        image.height >= 15 &&
        image.height <= 38 &&
        image.x >= code.x - 6 &&
        image.x < code.x + 125 &&
        image.y < code.y &&
        image.y > code.y - 55,
    )
    .sort((a, b) => a.x - b.x);
  for (let i = colorNames.length; i < swatchBoxes.length; i += 1) {
    colorNames.push(`待确认颜色 ${i + 1}`);
  }

  return {
    code: code.code,
    name: input.category || "本季单品",
    priceCents: Math.round(Number(priceMatch?.[0] ?? 0) * 100),
    fabric,
    description,
    colorNames,
    imageBox,
    swatchBoxes,
  };
}

/**
 * Snap a normalized [0..1] top-left AI bounding box onto the closest actual PDF image placement
 * when their IoU meets the threshold, yielding crisp PDF-exact crop coordinates.
 */
export function snapNormalizedBoxToPlacement(
  box: { x: number; y: number; width: number; height: number },
  placements: ProductImageBox[],
  pageWidth: number,
  pageHeight: number,
  minIoU = 0.45,
): ProductImageBox | null {
  if (placements.length === 0 || pageWidth <= 0 || pageHeight <= 0) return null;
  const targetLeft = box.x * pageWidth;
  const targetWidth = box.width * pageWidth;
  const targetHeight = box.height * pageHeight;
  const targetBottom = pageHeight - (box.y + box.height) * pageHeight;
  const targetRight = targetLeft + targetWidth;
  const targetTop = targetBottom + targetHeight;
  const targetArea = Math.max(1, targetWidth * targetHeight);

  let best: ProductImageBox | null = null;
  let bestIoU = minIoU;

  for (const placement of placements) {
    const interW = Math.max(
      0,
      Math.min(targetRight, placement.x + placement.width) - Math.max(targetLeft, placement.x),
    );
    const interH = Math.max(
      0,
      Math.min(targetTop, placement.y + placement.height) - Math.max(targetBottom, placement.y),
    );
    const interArea = interW * interH;
    if (interArea <= 0) continue;
    const unionArea = targetArea + placement.width * placement.height - interArea;
    const iou = interArea / Math.max(1, unionArea);
    if (iou >= bestIoU) {
      bestIoU = iou;
      best = placement;
    }
  }

  return best;
}

const IGNORED_CATEGORY_LABELS = /^(?:款号|货号|编号|颜色|面料|价格|说明|FAB|尺码|系列|目录)[：:]?$/i;

function cleanCategoryCandidate(raw: string): string | null {
  const cleaned = raw.replace(/[：:]\s*$/, "").trim();
  if (!cleaned || cleaned.length > 16) return null;
  if (IGNORED_CATEGORY_LABELS.test(cleaned)) return null;
  if (/^[\d.,¥￥/%+\-\s]+$/.test(cleaned)) return null;
  return cleaned;
}

/**
 * Build a map from product code to garment category/name by scanning look/spread pages
 * for inline prefixes (e.g. "外套：1LCJHH6087") or labels placed directly above the code
 * (e.g. "毛衣" above "A66BM8005" on i-nlife look pages).
 */
export function extractCategoriesByCode(
  pages: Array<{ items: PositionedText[]; kind?: string }>,
  skuProfile?: DocumentSkuProfile,
): Map<string, string> {
  const categoryByCode = new Map<string, string>();
  const prioritized = [
    ...pages.filter((p) => p.kind === "separate_look" || p.kind === "hybrid_spread"),
    ...pages.filter((p) => p.kind !== "separate_look" && p.kind !== "hybrid_spread"),
  ];

  for (const page of prioritized) {
    const items = page.items.filter((item) => item.text.trim().length > 0);
    for (const item of items) {
      const codes = extractProductCodes(item.text, skuProfile);
      for (const code of codes) {
        if (categoryByCode.has(code)) continue;

        const idx = item.text.toUpperCase().indexOf(code);
        if (idx > 0) {
          const prefix = item.text.slice(0, idx);
          const inlineMatch = prefix.match(/([^\s：:]{1,12})\s*[：:]\s*$/);
          const cleanedInline = inlineMatch ? cleanCategoryCandidate(inlineMatch[1]) : null;
          if (cleanedInline) {
            categoryByCode.set(code, cleanedInline);
            continue;
          }
        }

        const above = items
          .filter((entry) => {
            if (extractProductCodes(entry.text, skuProfile).length > 0) return false;
            const dy = entry.y - item.y;
            const dx = Math.abs(entry.x - item.x);
            return dy > 3 && dy < 22 && dx < 45 && cleanCategoryCandidate(entry.text) !== null;
          })
          .sort(
            (a, b) =>
              Math.abs(a.x - item.x) +
              (a.y - item.y) * 0.5 -
              (Math.abs(b.x - item.x) + (b.y - item.y) * 0.5),
          )[0];

        const cleanedAbove = above ? cleanCategoryCandidate(above.text) : null;
        if (cleanedAbove) {
          categoryByCode.set(code, cleanedAbove);
        }
      }
    }
  }

  return categoryByCode;
}
