import { describe, expect, it } from "vitest";
import {
  extractCategoriesByCode,
  extractProductFromCell,
  snapNormalizedBoxToPlacement,
} from "./product-extraction";

describe("商品单元格解析", () => {
  it("从货号附近颜色、面料、价格与说明生成商品字段", () => {
    const product = extractProductFromCell({
      code: { code: "Q66BB8125", x: 36.8, y: 582.8 },
      category: "吊带",
      texts: [
        { text: "颜色", x: 36.9, y: 529.4 },
        { text: "米白 / 黑茶褐", x: 61.6, y: 529.4 },
        { text: "面料", x: 36.9, y: 509.4 },
        { text: "61% 天丝 39% 人丝", x: 59.4, y: 509.4 },
        { text: "价格", x: 36.9, y: 489.4 },
        { text: "559", x: 61.6, y: 489.4 },
        { text: "FAB", x: 36.9, y: 469.4 },
        { text: "天丝人丝材质，轻盈柔滑。", x: 59, y: 469.4 },
      ],
      images: [
        { x: 38.8, y: 597.7, width: 112, height: 133 },
        { x: 38.8, y: 551.8, width: 24, height: 24 },
        { x: 68.9, y: 551.8, width: 24, height: 24 },
      ],
    });

    expect(product).toMatchObject({
      code: "Q66BB8125",
      name: "吊带",
      priceCents: 55900,
      fabric: "61% 天丝 39% 人丝",
      description: "天丝人丝材质，轻盈柔滑。",
    });
    expect(product.imageBox).toEqual({ x: 38.8, y: 597.7, width: 112, height: 133 });
    expect(product.swatchBoxes).toHaveLength(2);
  });

  it("两列商品图高度不一致时不跨列误匹配（Z66BQ8090 与 Z66BQ8181）", () => {
    const codes = [
      { code: "Z66BQ8090", x: 907.8, y: 222 },
      { code: "Z66BQ8181", x: 1046.7, y: 222 },
    ];
    const images = [
      { x: 909.8, y: 239.5, width: 118.1, height: 129.8 },
      { x: 1048.8, y: 254.6, width: 118, height: 112.4 },
    ];

    const left = extractProductFromCell({ code: codes[0], codes, texts: [], images });
    const right = extractProductFromCell({ code: codes[1], codes, texts: [], images });

    expect(left.imageBox).toEqual(images[0]);
    expect(right.imageBox).toEqual(images[1]);
  });

  it("窄版单品图在同列内命中，不跳向右列（V66BL8500 与 V66BL8501）", () => {
    const codes = [
      { code: "V66BL8500", x: 175.8, y: 222.1 },
      { code: "V66BL8501", x: 314.7, y: 222.1 },
    ];
    const images = [
      { x: 195.6, y: 237, width: 73.8, height: 130.1 },
      { x: 329.5, y: 236.3, width: 80.1, height: 133.1 },
    ];

    const left = extractProductFromCell({ code: codes[0], codes, texts: [], images });
    const right = extractProductFromCell({ code: codes[1], codes, texts: [], images });

    expect(left.imageBox).toEqual(images[0]);
    expect(right.imageBox).toEqual(images[1]);
  });

  it("单侧商品图缺失时返回 null，不借用相邻列图片", () => {
    const codes = [
      { code: "Z66BQ8090", x: 907.8, y: 222 },
      { code: "Z66BQ8181", x: 1046.7, y: 222 },
    ];
    const images = [{ x: 909.8, y: 239.5, width: 118.1, height: 129.8 }];

    const rightWithCodes = extractProductFromCell({
      code: codes[1],
      codes,
      texts: [],
      images,
    });
    const rightWithoutCodes = extractProductFromCell({
      code: codes[1],
      texts: [],
      images,
    });

    expect(rightWithCodes.imageBox).toBeNull();
    expect(rightWithoutCodes.imageBox).toBeNull();
  });

  it("紧密列排布时拒绝跨列偏移图片", () => {
    const codes = [
      { code: "A66BM8001", x: 100, y: 220 },
      { code: "A66BM8002", x: 200, y: 220 },
    ];
    const images = [{ x: 205, y: 238, width: 85, height: 120 }];

    const left = extractProductFromCell({ code: codes[0], codes, texts: [], images });
    const right = extractProductFromCell({ code: codes[1], codes, texts: [], images });

    expect(left.imageBox).toBeNull();
    expect(right.imageBox).toEqual(images[0]);
  });

  it("支持款号/说明式目录页垂直窗口提取与 AI 框 IoU 吸附", () => {
    const product = extractProductFromCell({
      code: { code: "G61XM0077R", x: 62, y: 496 },
      texts: [
        { text: "款号：", x: 42, y: 496 },
        { text: "说明：马甲面料表面的特殊涂层处理赋予了面料挺括感。", x: 36, y: 460 },
      ],
      images: [
        { x: 54, y: 611, width: 84, height: 121 },
        { x: 182, y: 607, width: 101, height: 126 },
      ],
    });

    expect(product.imageBox).toEqual({ x: 54, y: 611, width: 84, height: 121 });
    expect(product.description).toContain("马甲面料表面的特殊涂层处理");

    const snapped = snapNormalizedBoxToPlacement(
      { x: 0.044, y: 0.09, width: 0.072, height: 0.15 },
      [
        { x: 54, y: 611, width: 84, height: 121 },
        { x: 182, y: 607, width: 101, height: 126 },
      ],
      1191,
      808,
    );
    expect(snapped).toEqual({ x: 54, y: 611, width: 84, height: 121 });
  });

  it("支持多分隔符与多行颜色文本解析", () => {
    const product = extractProductFromCell({
      code: { code: "Q67AK8089", x: 36.8, y: 582.8 },
      category: "长裤",
      texts: [
        { text: "颜色", x: 36.9, y: 529.4 },
        { text: "：米白、牛仔蓝", x: 61.6, y: 529.4 },
        { text: "粉笔蓝／黑茶褐，深红棕", x: 61.6, y: 519.4 },
        { text: "面料", x: 36.9, y: 500.4 },
        { text: "100% 棉", x: 59.4, y: 500.4 },
      ],
      images: [],
    });

    expect(product.colorNames).toEqual(["米白", "牛仔蓝", "粉笔蓝", "黑茶褐", "深红棕"]);
  });

  it("检测到的色卡数量多于识别颜色名时保留全部色卡并补齐占位名称", () => {
    const product = extractProductFromCell({
      code: { code: "Q67AK8089", x: 36.8, y: 582.8 },
      category: "长裤",
      texts: [
        { text: "颜色", x: 36.9, y: 529.4 },
        { text: "牛仔蓝", x: 61.6, y: 529.4 },
        { text: "面料", x: 36.9, y: 509.4 },
        { text: "100% 棉", x: 59.4, y: 509.4 },
      ],
      images: [
        { x: 38.8, y: 551.8, width: 24, height: 24 },
        { x: 68.9, y: 551.8, width: 24, height: 24 },
      ],
    });

    expect(product.swatchBoxes).toHaveLength(2);
    expect(product.colorNames).toEqual(["牛仔蓝", "待确认颜色 2"]);
  });

  it("从穿搭页提取货号正上方或同行前缀的品类名称并忽略字段标签", () => {
    const map = extractCategoriesByCode([
      {
        kind: "separate_look",
        items: [
          { text: "毛衣", x: 120, y: 210 },
          { text: "A66BM8005", x: 120, y: 198 },
          { text: "马甲", x: 120, y: 180 },
          { text: "V66BB8358", x: 120, y: 168 },
          { text: "外套：Q67AK8089", x: 300, y: 198 },
        ],
      },
      {
        kind: "separate_catalog",
        items: [
          { text: "款号", x: 100, y: 510 },
          { text: "A66BM8010", x: 100, y: 498 },
        ],
      },
    ]);

    expect(map.get("A66BM8005")).toBe("毛衣");
    expect(map.get("V66BB8358")).toBe("马甲");
    expect(map.get("Q67AK8089")).toBe("外套");
    expect(map.get("A66BM8010")).toBeUndefined();
  });

  it("FAB 在上方或标签带冒号合并时，颜色/面料/价格各自正确拆分而不被吞进 FAB", () => {
    const product = extractProductFromCell({
      code: { code: "Y59AN7037", x: 100, y: 400 },
      texts: [
        { text: "FAB：经典宽松廓形，挺括有型", x: 96, y: 380 },
        { text: "颜色：驼色/米白", x: 96, y: 360 },
        { text: "面料：100%绵羊毛", x: 96, y: 342 },
        { text: "价格：¥1999", x: 96, y: 324 },
      ],
      images: [],
    });

    expect(product.description).toBe("经典宽松廓形，挺括有型");
    expect(product.colorNames).toEqual(["驼色", "米白"]);
    expect(product.fabric).toBe("100%绵羊毛");
    expect(product.priceCents).toBe(199900);
  });

  it("颜色/面料/价格内嵌在同一段 FAB 文本里时，自动剥离并回填对应字段", () => {
    const product = extractProductFromCell({
      code: { code: "Y59BM7191", x: 100, y: 400 },
      texts: [
        { text: "FAB", x: 96, y: 380 },
        { text: "柔软亲肤针织 颜色：焦糖色/米色 面料：羊毛混纺 价格：899", x: 118, y: 380 },
      ],
      images: [],
    });

    expect(product.description).toBe("柔软亲肤针织");
    expect(product.colorNames).toEqual(["焦糖色", "米色"]);
    expect(product.fabric).toBe("羊毛混纺");
    expect(product.priceCents).toBe(89900);
  });
});
