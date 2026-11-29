import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const root = process.cwd();
const pdfPath = join(root, "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf");
const assets = JSON.parse(
  await readFile(join(root, "public/demo/generated/product-assets.json"), "utf8"),
);
const data = new Uint8Array(await readFile(pdfPath));
const document = await pdfjs.getDocument({ data, disableWorker: true }).promise;
const productPages = [22, 23, 24, 25, 51, 52, 53, 54, 72, 73, 74, 81];
const lookPages = [
  ...Array.from({ length: 19 }, (_, index) => index + 3),
  ...Array.from({ length: 23 }, (_, index) => index + 28),
  ...Array.from({ length: 15 }, (_, index) => index + 57),
  ...Array.from({ length: 5 }, (_, index) => index + 76),
];
const codePattern = /^[A-Z]\d{2}[A-Z]{2}\d{4}$/;

function textItems(items) {
  return items
    .filter((item) => "str" in item && item.str.trim())
    .map((item) => ({
      text: item.str.trim(),
      x: item.transform[4],
      y: item.transform[5],
    }));
}

async function pageItems(pageNumber) {
  const page = await document.getPage(pageNumber);
  return textItems((await page.getTextContent()).items);
}

const categories = new Map();
for (const pageNumber of lookPages) {
  const items = await pageItems(pageNumber);
  for (const code of items.filter((item) => codePattern.test(item.text))) {
    const candidates = items.filter(
      (item) =>
        !codePattern.test(item.text) &&
        Math.abs(item.x - code.x) < 40 &&
        item.y > code.y + 3 &&
        item.y < code.y + 15,
    );
    if (!candidates.length) continue;
    const nearest = candidates.sort(
      (a, b) => b.y - a.y || Math.abs(a.x - code.x) - Math.abs(b.x - code.x),
    )[0];
    if (!categories.has(code.text)) categories.set(code.text, nearest.text);
  }
}

const products = new Map();
for (const pageNumber of productPages) {
  const items = await pageItems(pageNumber);
  const codes = items.filter((item) => codePattern.test(item.text));
  for (const code of codes) {
    if (products.has(code.text)) continue;
    const cell = items.filter(
      (item) =>
        item.x >= code.x - 10 &&
        item.x < code.x + 125 &&
        item.y < code.y - 2 &&
        item.y > code.y - 205,
    );
    const lines = new Map();
    for (const item of cell) {
      const key = String(Math.round(item.y));
      const existing = lines.get(key) ?? [];
      if (!existing.some((entry) => entry.text === item.text && Math.abs(entry.x - item.x) < 0.2)) {
        existing.push(item);
      }
      lines.set(key, existing);
    }
    const ordered = [...lines.entries()]
      .map(([y, values]) => ({
        y: Number(y),
        values: values.sort((a, b) => a.x - b.x),
      }))
      .sort((a, b) => b.y - a.y);

    const findLine = (label) =>
      ordered.find((line) => line.values.some((item) => item.text === label));
    const colorLine = findLine("颜色");
    const fabricLine = findLine("面料");
    const priceLine = findLine("价格");
    const fabLine = findLine("FAB");
    const valuesAfterLabel = (line, label) =>
      line?.values
        .filter((item) => item.text !== label)
        .map((item) => item.text)
        .join("") ?? "";

    const readableLabels = (label, y) =>
      items.filter(
        (item) =>
          item.text === label &&
          Math.abs(item.x - code.x) < 15 &&
          Math.abs(item.y - y) < 1.5,
      );
    const colorCandidate =
      colorLine ??
      items
        .filter(
          (item) =>
            item.text === "颜色" &&
            Math.abs(item.x - code.x) < 15 &&
            item.y < code.y &&
            item.y > code.y - 210,
        )
        .sort((a, b) => b.y - a.y)[0];
    const colorNames = (
      valuesAfterLabel(colorLine, "颜色") ||
      (colorCandidate
        ? items
            .filter(
              (item) =>
                Math.abs(item.y - colorCandidate.y) < 1.5 &&
                item.x > colorCandidate.x &&
                item.x < colorCandidate.x + 95,
            )
            .sort((a, b) => a.x - b.x)
            .map((item) => item.text)
            .join("")
        : "")
    )
      .split(/\s*\/\s*/)
      .map((name) => name.trim())
      .filter(Boolean);
    const fabricParts = [];
    if (fabricLine) {
      const candidates = ordered.filter(
        (line) =>
          line.y <= fabricLine.y &&
          line.y > (priceLine?.y ?? fabricLine.y - 25),
      );
      for (const line of candidates) {
        const value = valuesAfterLabel(line, "面料");
        if (value) fabricParts.push(value);
      }
    }
    const descriptionParts = [];
    if (fabLine) {
      for (const line of ordered.filter(
        (line) => line.y <= fabLine.y && line.y > code.y - 175,
      )) {
        const value = valuesAfterLabel(line, "FAB");
        if (value) descriptionParts.push(value);
      }
    }
    let priceText = valuesAfterLabel(priceLine, "价格");
    let priceMatch = priceText.match(/\d+(?:\.\d+)?/);
    if (!priceMatch) {
      const candidates = items
        .filter(
          (item) =>
            item.text === "价格" &&
            Math.abs(item.x - code.x) < 15 &&
            item.y < code.y &&
            item.y > code.y - 220,
        )
        .sort((a, b) => b.y - a.y);
      for (const label of candidates) {
        const value = items.find(
          (item) =>
            Math.abs(item.y - label.y) < 1.5 &&
            item.x > label.x &&
            item.x < label.x + 80 &&
            /\d/.test(item.text),
        );
        if (value) {
          priceText = value.text;
          priceMatch = value.text.match(/\d+(?:\.\d+)?/);
          break;
        }
      }
    }
    const asset = assets[code.text];
    if (!asset) continue;
    const swatches = (asset.swatches ?? [asset.swatchUrl]).slice(
      0,
      Math.max(1, colorNames.length),
    );
    products.set(code.text, {
      id: `product-${code.text.toLowerCase()}`,
      code: code.text,
      name: categories.get(code.text) ?? "本季单品",
      priceCents: Math.round(Number(priceMatch?.[0] ?? 0) * 100),
      fabric: fabricParts.join("").trim(),
      description: descriptionParts.join("").trim(),
      imageUrl: asset.imageUrl,
      colors: (colorNames.length ? colorNames : ["待确认颜色"]).map((name, index) => ({
        id: `${code.text}-color-${index + 1}`,
        name,
        swatchUrl: swatches[index] ?? swatches[0] ?? "/demo/swatch-1.webp",
      })),
    });
  }
}

const output = [...products.values()].sort((a, b) => a.code.localeCompare(b.code));
const looks = JSON.parse(
  await readFile(join(root, "public/demo/generated/looks.json"), "utf8"),
);
const snapshot = {
  version: 2,
  slug: "i-nlife-autumn-2026",
  title: "2026 秋季穿搭手册",
  brand: "i-nufe",
  season: "AUTUMN 2026",
  logoUrl: "/demo/brand-logo-clean.png",
  description: "柔和的质地、安静的层次，以及可以自由组合的日常衣橱。",
  publishedAt: "2026-11-29T12:00:00.000Z",
  sizes: ["XS", "S", "M", "L", "XL", "XXL"],
  looks,
  products: output,
};
await writeFile(
  join(root, "public/demo/generated/products.json"),
  JSON.stringify(output, null, 2),
  "utf8",
);
await writeFile(
  join(root, "public/demo/generated/catalog.json"),
  JSON.stringify(snapshot, null, 2),
  "utf8",
);
console.log(
  JSON.stringify({
    looks: looks.length,
    products: output.length,
    withPrice: output.filter((product) => product.priceCents > 0).length,
    withFabric: output.filter((product) => product.fabric).length,
    named: output.filter((product) => product.name !== "本季单品").length,
  }),
);
