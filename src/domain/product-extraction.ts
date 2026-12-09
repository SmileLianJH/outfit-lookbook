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
    .map(([y, values]) => {
      const sorted = values.sort((a, b) => a.x - b.x);
      return { y, values: sorted, text: sorted.map((item) => item.text).join("").trim() };
    })
    .sort((a, b) => b.y - a.y);

  type FieldKind = "color" | "fabric" | "price" | "fab" | "desc";
  const FIELD_PATTERNS: Record<FieldKind, RegExp> = {
    color: /^颜色(?:\s*[：:]\s*|\s+|$)/,
    fabric: /^(?:面料|成分)(?:\s*[：:]\s*|\s+|$)/,
    price: /^(?:价格|吊牌价|售价|零售价)(?:\s*[：:]\s*|\s+|$)/,
    fab: /^(?:FAB|卖点|特点)(?:\s*[：:]\s*|\s+|$)/i,
    desc: /^说明(?:\s*[：:]\s*|\s+|$)/,
  };
  const detectFieldKind = (line: { values: PositionedText[]; text: string }): FieldKind | null => {
    for (const kind of ["color", "fabric", "price", "fab", "desc"] as const) {
      if (
        FIELD_PATTERNS[kind].test(line.text) ||
        line.values.some((item) => FIELD_PATTERNS[kind].test(item.text.trim()))
      ) {
        return kind;
      }
    }
    return null;
  };
  const stripFieldLabel = (text: string, kind: FieldKind) =>
    text.replace(FIELD_PATTERNS[kind], "").replace(/^[：:]\s*/, "").trim();
  const valueForLine = (line: { values: PositionedText[]; text: string }, kind: FieldKind) => {
    if (FIELD_PATTERNS[kind].test(line.text)) {
      return stripFieldLabel(line.text, kind);
    }
    return line.values
      .map((item) => {
        const trimmed = item.text.trim();
        return FIELD_PATTERNS[kind].test(trimmed) ? stripFieldLabel(trimmed, kind) : item.text;
      })
      .join("")
      .replace(/^[：:]\s*/, "")
      .trim();
  };

  const labeledLines = ordered
    .map((line) => ({ line, kind: detectFieldKind(line) }))
    .filter((entry): entry is { line: (typeof ordered)[number]; kind: FieldKind } => entry.kind !== null);
  const findSectionLine = (kind: FieldKind) =>
    labeledLines.find((entry) => entry.kind === kind)?.line;
  const nextSectionYBelow = (y: number, fallbackMinY: number) => {
    const below = labeledLines
      .map((entry) => entry.line.y)
      .filter((candidateY) => candidateY < y - 0.5);
    return below.length > 0 ? Math.max(...below) : fallbackMinY;
  };

  const colorLine = findSectionLine("color");
  const fabricLine = findSectionLine("fabric");
  const priceLine = findSectionLine("price");
  const fabLine = findSectionLine("fab");
  const descLine = findSectionLine("desc");

  let rawColorText = colorLine
    ? ordered
        .filter(
          (line) =>
            line.y <= colorLine.y &&
            line.y > nextSectionYBelow(colorLine.y, colorLine.y - 28),
        )
        .map((line) => (line === colorLine ? valueForLine(line, "color") : line.text))
        .filter(Boolean)
        .join("\n")
        .trim()
    : "";

  let fabric = fabricLine
    ? ordered
        .filter(
          (line) =>
            line.y <= fabricLine.y &&
            line.y > nextSectionYBelow(fabricLine.y, fabricLine.y - 36),
        )
        .map((line) => (line === fabricLine ? valueForLine(line, "fabric") : line.text))
        .filter(Boolean)
        .join("")
        .trim()
    : "";

  let description = fabLine
    ? ordered
        .filter(
          (line) =>
            line.y <= fabLine.y &&
            line.y > Math.max(code.y - 175, nextSectionYBelow(fabLine.y, code.y - 175)),
        )
        .map((line) => (line === fabLine ? valueForLine(line, "fab") : line.text))
        .filter(Boolean)
        .join("")
        .trim()
    : descLine
      ? ordered
          .filter(
            (line) =>
              line.y <= descLine.y &&
              line.y > Math.max(code.y - 140, nextSectionYBelow(descLine.y, code.y - 140)),
          )
          .map((line) => (line === descLine ? valueForLine(line, "desc") : line.text))
          .filter(Boolean)
          .join("")
          .trim()
      : "";

  let priceText = priceLine
    ? ordered
        .filter(
          (line) =>
            line.y <= priceLine.y &&
            line.y > nextSectionYBelow(priceLine.y, priceLine.y - 20),
        )
        .map((line) => (line === priceLine ? valueForLine(line, "price") : line.text))
        .join("")
    : "";
  let priceMatch = priceText.match(/\d+(?:\.\d+)?/);
  if (!priceMatch) {
    const labels = labeledLines
      .filter((entry) => entry.kind === "price")
      .map((entry) => entry.line);
    for (const line of labels) {
      const candidate = valueForLine(line, "price");
      const match = candidate.match(/\d+(?:\.\d+)?/);
      if (match) {
        priceText = candidate;
        priceMatch = match;
        break;
      }
    }
  }

  // Secondary cleanup: if color/fabric/price were embedded inside FAB/description text,
  // extract them into their respective fields and strip them from FAB.
  const embeddedFieldRegex =
    /(颜色|面料|成分|价格|吊牌价|售价|零售价|FAB|卖点|特点|说明)\s*[：:]\s*/gi;
  if (description && embeddedFieldRegex.test(description)) {
    embeddedFieldRegex.lastIndex = 0;
    const matches = [...description.matchAll(embeddedFieldRegex)];
    if (matches.length > 0) {
      const prefix = description.slice(0, matches[0].index).trim();
      const keptFabParts: string[] = prefix ? [prefix] : [];
      for (let i = 0; i < matches.length; i += 1) {
        const current = matches[i];
        const label = current[1];
        const valueStart = (current.index ?? 0) + current[0].length;
        const valueEnd = i + 1 < matches.length ? (matches[i + 1].index ?? description.length) : description.length;
        const val = description.slice(valueStart, valueEnd).trim();
        if (!val) continue;
        if (/^颜色$/.test(label)) {
          if (!rawColorText) rawColorText = val;
        } else if (/^(?:面料|成分)$/.test(label)) {
          if (!fabric) fabric = val;
        } else if (/^(?:价格|吊牌价|售价|零售价)$/.test(label)) {
          if (!priceMatch) {
            const m = val.match(/\d+(?:\.\d+)?/);
            if (m) {
              priceText = val;
              priceMatch = m;
            }
          }
        } else {
          keptFabParts.push(val);
        }
      }
      description = keptFabParts.join(" ").trim();
    }
  }

  const parsedColorNames = rawColorText
    ? rawColorText
        .split(/\s*[/／、,，\n]+\s*/)
        .map((name) => name.trim())
        .filter(Boolean)
    : [];
  const colorNames = parsedColorNames.length > 0 ? [...parsedColorNames] : ["待确认颜色"];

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
