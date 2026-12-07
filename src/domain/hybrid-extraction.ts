import { extractProductCodes } from "./catalog";
import type { ImagePlacement } from "./pdf-layout";
import type { PositionedText, ProductImageBox } from "./product-extraction";
import type { DocumentSkuProfile } from "./sku";
import { classifyPageImages } from "./universal-layout";

export type HybridProduct = {
  code: string;
  name: string;
  priceCents: number;
  fabric: string;
  description: string;
  colorNames: string[];
  imageBox: ProductImageBox | null;
  anchorX: number;
  anchorY: number;
};

export type HybridLookPanel = {
  imageBox: ImagePlacement;
  productCodes: string[];
};

export type HybridSpreadResult = {
  looks: HybridLookPanel[];
  products: HybridProduct[];
};

type CodeAnchor = {
  code: string;
  category: string;
  x: number;
  y: number;
};

function parseAnchors(texts: PositionedText[], profile?: DocumentSkuProfile): CodeAnchor[] {
  const anchors: CodeAnchor[] = [];
  for (const item of texts) {
    const codes = extractProductCodes(item.text, profile);
    if (codes.length === 0) continue;
    for (const code of codes) {
      const idx = item.text.toUpperCase().indexOf(code);
      const prefix = idx > 0 ? item.text.slice(0, idx) : "";
      const categoryMatch = prefix.match(/([^\s：:]{1,12})\s*[：:]\s*$/);
      anchors.push({
        code,
        category: categoryMatch?.[1] ?? "本季单品",
        x: item.x,
        y: item.y,
      });
    }
  }
  return anchors.sort((a, b) => a.x - b.x || b.y - a.y);
}

function resolveHybridColumnBounds(anchor: CodeAnchor, anchors: CodeAnchor[]) {
  const sameRow = anchors.filter(
    (other) =>
      other !== anchor &&
      Math.abs(other.y - anchor.y) < 40,
  );
  const left = sameRow
    .filter((other) => other.x < anchor.x - 20)
    .sort((a, b) => b.x - a.x)[0];
  const right = sameRow
    .filter((other) => other.x > anchor.x + 20)
    .sort((a, b) => a.x - b.x)[0];

  const minX = left
    ? Math.max(anchor.x - 16, (left.x + anchor.x) / 2 + 12)
    : anchor.x - 16;
  const maxX = right
    ? Math.min(anchor.x + 120, right.x - 6)
    : anchor.x + 120;

  return {
    minX: Math.min(minX, anchor.x - 4),
    maxX: Math.max(maxX, anchor.x + 48),
  };
}

function horizontalOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

export function extractHybridSpread(input: {
  pageWidth: number;
  pageHeight: number;
  texts: PositionedText[];
  images: ImagePlacement[];
  skuProfile?: DocumentSkuProfile;
}): HybridSpreadResult {
  const { largeImages, productImages } = classifyPageImages(
    input.images,
    input.pageWidth,
    input.pageHeight,
  );
  const anchors = parseAnchors(input.texts, input.skuProfile);

  const products: HybridProduct[] = anchors.map((anchor) => {
    const { minX, maxX } = resolveHybridColumnBounds(anchor, anchors);
    const columnTexts = input.texts
      .filter(
        (item) =>
          item.x >= minX - 6 &&
          item.x <= maxX &&
          item.y <= anchor.y + 6 &&
          item.y >= anchor.y - 115,
      )
      .sort((a, b) => b.y - a.y || a.x - b.x);

    let colorNames: string[] = [];
    let priceCents = 0;
    let priceLineY = anchor.y - 24;
    const descriptionParts: string[] = [];

    for (const item of columnTexts) {
      const colorMatch = item.text.match(/^颜色\s*[：:]\s*(.+)$/);
      if (colorMatch) {
        colorNames = colorMatch[1]
          .split(/\s*[/、,，]\s*|\s+/)
          .map((value) => value.trim())
          .filter(Boolean);
        continue;
      }
      const priceMatch = item.text.match(/^价格\s*[：:]\s*(\d+(?:\.\d+)?)/);
      if (priceMatch) {
        priceCents = Math.round(Number(priceMatch[1]) * 100);
        priceLineY = item.y;
        continue;
      }
      if (
        item.y < priceLineY - 2 &&
        !/^(?:外套|衬衫|衬衣|半裙|裤子|毛衫|毛衣|小衫|T\s*恤|连衣裙|风衣|LookBook)/i.test(
          item.text,
        ) &&
        !item.text.includes(anchor.code)
      ) {
        descriptionParts.push(item.text);
      }
    }

    if (colorNames.length === 0) colorNames = ["默认色"];

    const columnCenter = (minX + maxX) / 2;
    const candidates = productImages
      .filter((img) => {
        const cx = img.x + img.width / 2;
        return (
          img.y >= anchor.y - 4 &&
          img.y <= anchor.y + 70 &&
          cx >= minX &&
          cx <= maxX
        );
      })
      .sort(
        (a, b) =>
          Math.abs(a.x + a.width / 2 - columnCenter) -
          Math.abs(b.x + b.width / 2 - columnCenter),
      );

    return {
      code: anchor.code,
      name: anchor.category,
      priceCents,
      fabric: "",
      description: descriptionParts.join("").trim(),
      colorNames,
      imageBox: candidates[0] ?? null,
      anchorX: anchor.x,
      anchorY: anchor.y,
    };
  });

  const sortedLooks = [...largeImages].sort((a, b) => a.x - b.x);
  const lookBuckets = new Map<ImagePlacement, string[]>();
  for (const look of sortedLooks) {
    lookBuckets.set(look, []);
  }

  for (const product of products) {
    if (sortedLooks.length === 0) continue;
    const px = product.imageBox
      ? product.imageBox.x + product.imageBox.width / 2
      : product.anchorX + 35;
    const pLeft = product.imageBox ? product.imageBox.x : product.anchorX;
    const pRight = product.imageBox
      ? product.imageBox.x + product.imageBox.width
      : product.anchorX + 70;

    // Prefer look photos whose horizontal span overlaps the product card (and prefer narrower model cutouts over full-half backdrops)
    let bestLook: ImagePlacement | null = null;
    let bestScore = -Infinity;

    for (const look of sortedLooks) {
      const lookRight = look.x + look.width;
      const overlap = horizontalOverlap(pLeft, pRight, look.x, lookRight);
      const centerDist = Math.abs(look.x + look.width / 2 - px);
      const edgeDist =
        px < look.x ? look.x - px : px > lookRight ? px - lookRight : 0;

      if (overlap === 0 && edgeDist > 90) continue;
      // Score: overlap bonus minus distance penalty; slight preference for tighter look photos
      const score = overlap * 3 - centerDist * 0.5 - edgeDist * 2 - look.width * 0.05;
      if (score > bestScore) {
        bestScore = score;
        bestLook = look;
      }
    }

    if (bestLook) {
      const list = lookBuckets.get(bestLook)!;
      if (!list.includes(product.code)) list.push(product.code);
    }
  }

  const looks: HybridLookPanel[] = sortedLooks
    .map((imageBox) => ({
      imageBox,
      productCodes: lookBuckets.get(imageBox) ?? [],
    }))
    .filter((panel) => panel.productCodes.length > 0);

  return { looks, products };
}
