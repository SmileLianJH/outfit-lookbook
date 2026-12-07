import { formatCurrency } from "../domain/cart";
import type { Look, Product } from "../domain/types";

export type SharePosterCardRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type SharePosterLayout = {
  width: number;
  height: number;
  padding: number;
  headerHeight: number;
  heroRect: SharePosterCardRect;
  sectionTitleY: number;
  cardRects: SharePosterCardRect[];
  footerY: number;
};

export function computeSharePosterLayout(productCount: number): SharePosterLayout {
  const width = 1080;
  const padding = 44;
  const contentWidth = width - padding * 2;
  const headerHeight = 84;
  const heroY = padding + headerHeight;
  const heroHeight = 1120;
  const heroRect: SharePosterCardRect = {
    x: padding,
    y: heroY,
    width: contentWidth,
    height: heroHeight,
  };

  const sectionTitleY = heroY + heroHeight + 56;
  const gridTop = sectionTitleY + 28;
  const gap = 18;
  const cardHeight = 168;
  const cols = productCount <= 1 ? 1 : 2;
  const cardWidth =
    cols === 1 ? contentWidth : Math.floor((contentWidth - gap) / 2);

  const cardRects: SharePosterCardRect[] = [];
  for (let i = 0; i < productCount; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    cardRects.push({
      x: padding + col * (cardWidth + gap),
      y: gridTop + row * (cardHeight + gap),
      width: cardWidth,
      height: cardHeight,
    });
  }

  const rows = productCount === 0 ? 0 : Math.ceil(productCount / cols);
  const cardsBottom =
    rows > 0 ? gridTop + rows * cardHeight + (rows - 1) * gap : sectionTitleY + 24;
  const footerY = cardsBottom + 54;
  const height = footerY + 38;

  return {
    width,
    height,
    padding,
    headerHeight,
    heroRect,
    sectionTitleY,
    cardRects,
    footerY,
  };
}

export type LookSharePosterInput = {
  brand: string;
  season: string;
  logoUrl?: string;
  lookIndex: number;
  look: Look;
  products: Product[];
  showPrice: boolean;
};

function loadImage(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawContainedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
) {
  const naturalW = img.naturalWidth || img.width || 1;
  const naturalH = img.naturalHeight || img.height || 1;
  const scale = Math.min(boxW / naturalW, boxH / naturalH);
  const drawW = naturalW * scale;
  const drawH = naturalH * scale;
  const dx = boxX + (boxW - drawW) / 2;
  const dy = boxY + (boxH - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

export async function renderLookSharePoster(
  input: LookSharePosterInput,
): Promise<{ dataUrl: string; blob: Blob | null }> {
  const layout = computeSharePosterLayout(input.products.length);
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("当前浏览器不支持生成分享图片");
  }

  const [logoImg, lookImg, ...productImgs] = await Promise.all([
    loadImage(input.logoUrl),
    loadImage(input.look.imageUrl),
    ...input.products.map((product) => loadImage(product.imageUrl)),
  ]);

  // 1. 纸感底色
  ctx.fillStyle = "#f4f5f0";
  ctx.fillRect(0, 0, layout.width, layout.height);

  // 2. 顶部轻标识栏
  const headerTop = layout.padding;
  const headerCenterY = headerTop + 26;
  let brandRightX = layout.padding;

  if (logoImg) {
    const logoMaxH = 38;
    const logoScale = Math.min(180 / (logoImg.naturalWidth || 1), logoMaxH / (logoImg.naturalHeight || 1));
    const logoW = (logoImg.naturalWidth || 1) * logoScale;
    const logoH = (logoImg.naturalHeight || 1) * logoScale;
    ctx.drawImage(logoImg, layout.padding, headerCenterY - logoH / 2, logoW, logoH);
    brandRightX = layout.padding + logoW + 18;
  } else {
    ctx.fillStyle = "#171918";
    ctx.font = '600 32px Georgia, "Noto Serif SC", "PingFang SC", serif';
    ctx.textBaseline = "middle";
    const brandText = input.brand || "LOOKBOOK";
    ctx.fillText(brandText, layout.padding, headerCenterY);
    brandRightX = layout.padding + ctx.measureText(brandText).width + 18;
  }

  if (input.season) {
    ctx.fillStyle = "#6b706c";
    ctx.font = '600 20px "Avenir Next", "PingFang SC", sans-serif';
    ctx.textBaseline = "middle";
    ctx.fillText(input.season, brandRightX, headerCenterY + 1);
  }

  // 右侧 LOOK 编号胶囊
  const lookLabel = `LOOK ${String(input.lookIndex + 1).padStart(2, "0")}`;
  ctx.font = '600 20px "Avenir Next", "PingFang SC", sans-serif';
  const pillTextW = ctx.measureText(lookLabel).width;
  const pillW = pillTextW + 32;
  const pillH = 38;
  const pillX = layout.width - layout.padding - pillW;
  const pillY = headerCenterY - pillH / 2;
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 19);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#d9dcd5";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#171918";
  ctx.textBaseline = "middle";
  ctx.fillText(lookLabel, pillX + 16, headerCenterY);

  // 3. 主穿搭圆角白卡
  const { heroRect } = layout;
  drawRoundedRect(ctx, heroRect.x, heroRect.y, heroRect.width, heroRect.height, 24);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#e2e4de";
  ctx.lineWidth = 2;
  ctx.stroke();

  if (lookImg) {
    const innerPad = 24;
    drawContainedImage(
      ctx,
      lookImg,
      heroRect.x + innerPad,
      heroRect.y + innerPad,
      heroRect.width - innerPad * 2,
      heroRect.height - innerPad * 2,
    );
  }

  // 4. 下半部分标题
  ctx.fillStyle = "#171918";
  ctx.font = '600 28px "PingFang SC", "Microsoft YaHei UI", sans-serif';
  ctx.textBaseline = "middle";
  ctx.fillText("本套配套单品", layout.padding, layout.sectionTitleY);

  const countText = `${input.products.length} 件`;
  ctx.fillStyle = "#6b706c";
  ctx.font = '500 24px "PingFang SC", "Microsoft YaHei UI", sans-serif';
  const countW = ctx.measureText(countText).width;
  ctx.fillText(countText, layout.width - layout.padding - countW, layout.sectionTitleY);

  // 5. 单品网格卡片
  input.products.forEach((product, index) => {
    const rect = layout.cardRects[index];
    if (!rect) return;
    drawRoundedRect(ctx, rect.x, rect.y, rect.width, rect.height, 18);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#e2e4de";
    ctx.lineWidth = 2;
    ctx.stroke();

    const thumbBox = { x: rect.x + 16, y: rect.y + 16, w: 112, h: rect.height - 32 };
    drawRoundedRect(ctx, thumbBox.x, thumbBox.y, thumbBox.w, thumbBox.h, 12);
    ctx.fillStyle = "#f1f2ee";
    ctx.fill();

    const pImg = productImgs[index];
    if (pImg) {
      drawContainedImage(ctx, pImg, thumbBox.x + 6, thumbBox.y + 6, thumbBox.w - 12, thumbBox.h - 12);
    }

    const textX = thumbBox.x + thumbBox.w + 18;
    const textMaxW = rect.x + rect.width - 18 - textX;

    ctx.fillStyle = "#171918";
    ctx.font = '700 24px "Avenir Next", "PingFang SC", sans-serif';
    ctx.textBaseline = "top";
    ctx.fillText(fitText(ctx, product.code, textMaxW), textX, rect.y + 30);

    ctx.fillStyle = "#414542";
    ctx.font = '400 22px "PingFang SC", "Microsoft YaHei UI", sans-serif';
    ctx.fillText(fitText(ctx, product.name || "本季单品", textMaxW), textX, rect.y + 68);

    const subParts: string[] = [];
    if (input.showPrice && product.priceCents > 0) {
      subParts.push(formatCurrency(product.priceCents));
    }
    if (product.colors.length > 0) {
      subParts.push(`${product.colors.length} 个颜色`);
    }
    if (subParts.length > 0) {
      ctx.fillStyle = input.showPrice ? "#171918" : "#6b706c";
      ctx.font = input.showPrice
        ? '600 22px "Avenir Next", "PingFang SC", sans-serif'
        : '400 20px "PingFang SC", "Microsoft YaHei UI", sans-serif';
      ctx.fillText(fitText(ctx, subParts.join(" · "), textMaxW), textX, rect.y + 108);
    }
  });

  // 6. 底部注脚
  ctx.fillStyle = "#7a7f7b";
  ctx.font = '400 20px "PingFang SC", "Microsoft YaHei UI", sans-serif';
  ctx.textBaseline = "middle";
  const footerText = `${input.brand} · ${input.season || "穿搭手册"}`;
  const footerW = ctx.measureText(footerText).width;
  ctx.fillText(footerText, (layout.width - footerW) / 2, layout.footerY);

  const dataUrl = canvas.toDataURL("image/png");
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), "image/png");
  });
  return { dataUrl, blob };
}
