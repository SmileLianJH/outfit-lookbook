export type PositionedText = {
  text: string;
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

export function extractProductFromCell(input: {
  code: { code: string; x: number; y: number };
  texts: PositionedText[];
  images: ProductImageBox[];
  category?: string;
}): ExtractedCatalogProduct {
  const { code, texts, images } = input;
  const cell = texts.filter(
    (item) =>
      item.x >= code.x - 10 &&
      item.x < code.x + 125 &&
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
  const colorNames = (valueAfter(colorLine, "颜色") || "待确认颜色")
    .split(/\s*\/\s*/)
    .map((name) => name.trim())
    .filter(Boolean);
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

  const productImages = images
    .filter(
      (image) =>
        image.width >= 80 &&
        image.width < 175 &&
        image.height >= 90 &&
        image.height < 190 &&
        image.y >= code.y - 4 &&
        image.y < code.y + 32,
    )
    .sort((a, b) => {
      const distanceA = Math.abs(a.x + a.width / 2 - (code.x + 60));
      const distanceB = Math.abs(b.x + b.width / 2 - (code.x + 60));
      return distanceA - distanceB;
    });
  const imageBox =
    productImages[0] ??
    (code.code
      ? {
          x: code.x + 2,
          y: code.y + 6,
          width: 118,
          height: 133,
        }
      : null);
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
    .sort((a, b) => a.x - b.x)
    .slice(0, Math.max(1, colorNames.length));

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
