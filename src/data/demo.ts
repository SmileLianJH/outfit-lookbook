import type { Product, PublishedSnapshot } from "../domain/types";

const products: Product[] = [
  {
    id: "p-v66bb8358",
    code: "V66BB8358",
    name: "亚麻马甲",
    priceCents: 93900,
    fabric: "97.7% 亚麻 2.3% 聚酯纤维（含聚酯薄膜纤维）",
    description:
      "定织金丝麻料，阔版大气马甲，不规则扣子细节，可帅气可通勤，百搭不挑人。",
    imageUrl: "/demo/product-linen.webp",
    colors: [
      { id: "linen", name: "极地浅金", swatchUrl: "/demo/V66BB8358-swatch-1.webp" },
    ],
  },
  {
    id: "p-q66bt8031",
    code: "Q66BT8031",
    name: "简洁圆领 T 恤",
    priceCents: 39900,
    fabric: "100% 棉",
    description:
      "秀场款，内叠背心，可自由造型。极简标签，单穿或叠穿都有高级感，低调有品位。",
    imageUrl: "/demo/Q66BT8031.webp",
    colors: [
      { id: "ivory", name: "本白", swatchUrl: "/demo/Q66BT8031-swatch-1.webp" },
      { id: "kraft", name: "黑茶褐", swatchUrl: "/demo/Q66BT8031-swatch-2.webp" },
      { id: "blue", name: "粉笔蓝", swatchUrl: "/demo/Q66BT8031-swatch-3.webp" },
    ],
  },
  {
    id: "p-q66bt8027",
    code: "Q66BT8027",
    name: "撞色长袖 T 恤",
    priceCents: 49900,
    fabric: "100% 棉，配料 100% 聚酯纤维",
    description:
      "进口绣线工艺，大胆撞色。假两件结构设计，层次自然，松弛随性，男女同款。",
    imageUrl: "/demo/Q66BT8027.webp",
    colors: [
      { id: "blue", name: "粉笔蓝", swatchUrl: "/demo/Q66BT8027-swatch-1.webp" },
      { id: "navy", name: "航海深蓝", swatchUrl: "/demo/Q66BT8027-swatch-2.webp" },
    ],
  },
  {
    id: "p-q66bt8217",
    code: "Q66BT8217",
    name: "马年限定印花 T 恤",
    priceCents: 53900,
    fabric: "67.9% 棉 32.1% 聚酯纤维，白色：64.4% 棉 35.6% 聚酯纤维",
    description:
      "马年限定印花，复古俏皮。宽松直筒版型，高支棉手感细腻，单穿叠搭都轻松。",
    imageUrl: "/demo/Q66BT8217.webp",
    colors: [
      { id: "taupe", name: "糖杏仁", swatchUrl: "/demo/Q66BT8217-swatch-1.webp" },
      { id: "ivory", name: "本白", swatchUrl: "/demo/Q66BT8217-swatch-2.webp" },
    ],
  },
  {
    id: "p-q66bt8260",
    code: "Q66BT8260",
    name: "羊绒质感短袖",
    priceCents: 48900,
    fabric: "90.3% 莱赛尔 9.7% 山羊绒",
    description:
      "基础耐看的 T 恤，手感细腻柔软。深灰印花工艺呈现旧日质感，松弛而有细节。",
    imageUrl: "/demo/Q66BT8260.webp",
    colors: [
      { id: "charcoal", name: "黑茶褐", swatchUrl: "/demo/Q66BT8260-swatch-1.webp" },
      { id: "grey", name: "大气灰", swatchUrl: "/demo/Q66BT8260-swatch-2.webp" },
    ],
  },
  {
    id: "p-q66bt8375",
    code: "Q66BT8375",
    name: "午夜蓝短袖",
    priceCents: 43900,
    fabric: "100% 棉",
    description:
      "宽松轮廓与刺绣线条结合，营造复古手工感。简单之上加入图形层次，日常易搭。",
    imageUrl: "/demo/Q66BT8375.webp",
    colors: [
      { id: "navy", name: "航海深蓝", swatchUrl: "/demo/Q66BT8375-swatch-1.webp" },
      { id: "ivory", name: "本白", swatchUrl: "/demo/Q66BT8375-swatch-2.webp" },
    ],
  },
  {
    id: "p-y66bs8067",
    code: "Y66BS8067",
    name: "轻做旧运动短袖",
    priceCents: 49900,
    fabric: "100% 再生纤维素纤维",
    description:
      "再生纤维面料清爽透气，细节做旧处理。轻松穿出运动与复古叠合的城市感。",
    imageUrl: "/demo/Y66BS8067.webp",
    colors: [
      { id: "grey", name: "大气灰", swatchUrl: "/demo/Y66BS8067-swatch-1.webp" },
      { id: "ivory", name: "本白", swatchUrl: "/demo/Y66BS8067-swatch-2.webp" },
    ],
  },
  {
    id: "p-y66bs8072",
    code: "Y66BS8072",
    name: "轻盈印花上衣",
    priceCents: 29900,
    fabric: "100% 聚酯纤维",
    description:
      "轻盈面料与不规则纹理组合，适合多层次搭配。薄透但不单薄，简洁耐看。",
    imageUrl: "/demo/Y66BS8072.webp",
    colors: [
      { id: "ink", name: "黑茶褐", swatchUrl: "/demo/Y66BS8072-swatch-1.webp" },
      { id: "white", name: "白色", swatchUrl: "/demo/Y66BS8072-swatch-2.webp" },
    ],
  },
  {
    id: "p-v66bm8098",
    code: "V66BM8098",
    name: "豆豆纱针织吊带",
    priceCents: 43900,
    fabric: "绿：73.8% 腈纶 26.2% 绵羊毛；红棕：75.7% 腈纶 24.3% 绵羊毛；耀眼蓝：76.4% 腈纶 23.6% 绵羊毛",
    description:
      "羊毛混纺豆豆纱，简约吊带，前后两穿。适合作为秋季叠穿内搭，颜色层次轻巧而有温度。",
    imageUrl: "/demo/V66BM8098.webp",
    colors: [
      {
        id: "olive",
        name: "野酸橙",
        swatchUrl: "/demo/V66BM8098-swatch-1.webp",
      },
      {
        id: "rust",
        name: "深红棕",
        swatchUrl: "/demo/V66BM8098-swatch-2.webp",
      },
      {
        id: "royal",
        name: "耀眼蓝",
        swatchUrl: "/demo/V66BM8098-swatch-3.webp",
      },
    ],
  },
  {
    id: "p-q66bk8261",
    code: "Q66BK8261",
    name: "满钻牛仔中裤",
    priceCents: 79900,
    fabric: "100% 棉（含微量其他纤维）",
    description:
      "满钻牛仔中裤，爆闪牛仔裤。复古做旧肌理搭配手绘烫钻工艺，呈现尘土色调的灰蒙感。",
    imageUrl: "/demo/Q66BK8261.webp",
    colors: [
      { id: "denim", name: "牛仔蓝", swatchUrl: "/demo/Q66BK8261-swatch.webp" },
    ],
  },
  {
    id: "p-v66bl8500",
    code: "V66BL8500",
    name: "牛仔无袖连衣裙",
    priceCents: 79900,
    fabric: "81.2% 棉 18.8% 粘纤",
    description:
      "简约衬衫领剪裁，结合无袖收腰版型。薄款原色牛仔配腰带，裙摆法式褶皱让行走更轻盈。",
    imageUrl: "/demo/V66BL8500.webp",
    colors: [
      { id: "denim", name: "牛仔蓝", swatchUrl: "/demo/V66BL8500-swatch-1.webp" },
    ],
  },
  {
    id: "p-q67bt8028",
    code: "Q67BT8028",
    name: "短袖 POLO 衫",
    priceCents: 49900,
    fabric: "90.2% 棉 9.8% 聚酯纤维",
    description:
      "秀场款老钱风短袖 POLO 衫，面料挺括有型。合体微宽松，单穿与叠穿都能保持利落。",
    imageUrl: "/demo/Q67BT8028.webp",
    colors: [
      { id: "almond", name: "糖杏仁", swatchUrl: "/demo/Q67BT8028-swatch-1.webp" },
      { id: "navy", name: "航海深蓝", swatchUrl: "/demo/Q67BT8028-swatch-2.webp" },
    ],
  },
  {
    id: "p-v66bq8332",
    code: "V66BQ8332",
    name: "高腰羊毛半裙",
    priceCents: 66900,
    fabric: "主：10% 羊毛 70% 涤纶 20% 人棉；里：100% 聚酯纤维",
    description:
      "高克重精纺 TR 羊毛面料，不规则设计感半裙。立体缝线利落而克制，配送时髦腰带。",
    imageUrl: "/demo/V66BQ8332.webp",
    colors: [
      { id: "navy", name: "航海深蓝", swatchUrl: "/demo/V66BQ8332-swatch-1.webp" },
      { id: "grey", name: "大气灰", swatchUrl: "/demo/V66BQ8332-swatch-2.webp" },
    ],
  },
  {
    id: "p-y66bt8038",
    code: "Y66BT8038",
    name: "领巾设计短袖",
    priceCents: 39900,
    fabric: "100% 棉（配料除外）",
    description:
      "领巾设计打破基础 T 恤的单调感，修身短版可外穿也可内搭，轻松营造复古层次。",
    imageUrl: "/demo/Y66BT8038.webp",
    colors: [
      { id: "brown", name: "黑茶褐", swatchUrl: "/demo/Y66BT8038-swatch-1.webp" },
      { id: "navy", name: "航海深蓝", swatchUrl: "/demo/Y66BT8038-swatch-2.webp" },
    ],
  },
  {
    id: "p-q67ak8089",
    code: "Q67AK8089",
    name: "高腰直筒长裤",
    priceCents: 66900,
    fabric: "100% 棉",
    description:
      "高腰褶裥设计，棉质面料显瘦显腿长。简洁裤型适合日常通勤，也能与短上衣形成利落比例。",
    imageUrl: "/demo/Q67AK8089.webp",
    colors: [
      { id: "ivory", name: "米白", swatchUrl: "/demo/Q67AK8089-swatch-1.webp" },
      { id: "denim", name: "牛仔蓝", swatchUrl: "/demo/Q67AK8089-swatch-2.webp" },
    ],
  },
  {
    id: "p-z66bq8090",
    code: "Z66BQ8090",
    name: "多层荷叶边半裙",
    priceCents: 56900,
    fabric: "70.8% 棉 29.2% 锦纶",
    description:
      "高支水洗棉锦面料，A 字伞裙结构。独特分割骨位与柔软层次让裙摆自然展开，清爽耐看。",
    imageUrl: "/demo/Z66BQ8090.webp",
    colors: [
      { id: "ivory", name: "本白", swatchUrl: "/demo/Z66BQ8090-swatch-1.webp" },
      { id: "grey", name: "大气灰", swatchUrl: "/demo/Z66BQ8090-swatch-2.webp" },
    ],
  },
  {
    id: "p-y66bm8395",
    code: "Y66BM8395",
    name: "羊毛混纺短袖针织",
    priceCents: 45900,
    fabric: "46.4% 聚酯纤维 30.6% 绵羊毛 23% 腈纶（含微量其他纤维）",
    description:
      "简约时尚的百搭针织背心，性感 U 领与高弹坑条纹理结合。领口和袖口有镂空钩花细节。",
    imageUrl: "/demo/Y66BM8395.webp",
    colors: [
      { id: "white", name: "白色", swatchUrl: "/demo/Y66BM8395-swatch-1.webp" },
      { id: "brown", name: "黑茶褐", swatchUrl: "/demo/Y66BM8395-swatch-2.webp" },
      { id: "blue", name: "粉笔蓝", swatchUrl: "/demo/Y66BM8395-swatch-3.webp" },
      { id: "lava", name: "熔岩", swatchUrl: "/demo/Y66BM8395-swatch-4.webp" },
    ],
  },
  {
    id: "p-v66bl8252",
    code: "V66BL8252",
    name: "刺绣无袖上衣",
    priceCents: 69900,
    fabric: "100% 棉",
    description:
      "定制重工波点网纱，百搭叠穿背心裙。细腻刺绣与轻盈层次适合单穿，也适合作为内搭。",
    imageUrl: "/demo/V66BL8252.webp",
    colors: [
      { id: "oat", name: "野酸橙", swatchUrl: "/demo/V66BL8252-swatch-1.webp" },
      { id: "black", name: "黑色", swatchUrl: "/demo/V66BL8252-swatch-2.webp" },
    ],
  },
  {
    id: "p-q66bk8138",
    code: "Q66BK8138",
    name: "复古直筒牛仔裤",
    priceCents: 77900,
    fabric: "100% 棉（水洗产品，含微量其他纤维）",
    description:
      "废土风弯刀牛仔裤，脏脏水洗设计模拟自然磨损痕迹，宽松直筒版型轻松修饰腿部线条。",
    imageUrl: "/demo/Q66BK8138.webp",
    colors: [
      { id: "denim", name: "牛仔蓝", swatchUrl: "/demo/Q66BK8138-swatch-1.webp" },
    ],
  },
];

export const demoSnapshot: PublishedSnapshot = {
  version: 1,
  slug: "i-nlife-autumn-2026",
  title: "2026 秋季穿搭手册",
  brand: "i-nufe",
  season: "AUTUMN 2026",
  logoUrl: "/demo/brand-logo-clean.png",
  description: "柔和的质地、安静的层次，以及可以自由组合的日常衣橱。",
  publishedAt: "2026-11-29T12:00:00.000Z",
  sizes: ["XS", "S", "M", "L", "XL", "XXL"],
  looks: [
    {
      id: "look-01",
      sourceDocumentId: "document-autumn",
      collectionName: "6B-1 新装系列",
      imageUrl: "/demo/look-01.webp",
      pageNumber: 6,
      productCodes: ["Q66BT8031", "V66BM8098", "Q66BK8261"],
    },
    {
      id: "look-02",
      sourceDocumentId: "document-autumn",
      collectionName: "6B-1 新装系列",
      imageUrl: "/demo/look-02.webp",
      pageNumber: 6,
      productCodes: ["Q66BT8031", "V66BM8098", "Q66BK8261"],
    },
    {
      id: "look-03",
      sourceDocumentId: "document-autumn",
      collectionName: "6B-1 新装系列",
      imageUrl: "/demo/look-03.webp",
      pageNumber: 8,
      productCodes: ["V66BL8500", "V66BQ8332"],
    },
    {
      id: "look-04",
      sourceDocumentId: "document-autumn",
      collectionName: "6B-1 新装系列",
      imageUrl: "/demo/look-04.webp",
      pageNumber: 8,
      productCodes: ["Q67BT8028", "V66BQ8332"],
    },
    {
      id: "look-09",
      sourceDocumentId: "document-autumn",
      collectionName: "6B-1 新装系列",
      imageUrl: "/demo/look-09.webp",
      pageNumber: 14,
      productCodes: ["Y66BT8038", "Q67AK8089"],
    },
    {
      id: "look-10",
      sourceDocumentId: "document-autumn",
      collectionName: "6B-1 新装系列",
      imageUrl: "/demo/look-10.webp",
      pageNumber: 14,
      productCodes: ["Q66BT8217", "Z66BQ8090"],
    },
    {
      id: "look-11",
      sourceDocumentId: "document-autumn",
      collectionName: "6B-1 新装系列",
      imageUrl: "/demo/look-11.webp",
      pageNumber: 18,
      productCodes: ["V66BB8358", "Y66BM8395", "V66BL8252", "Q66BK8138"],
    },
    {
      id: "look-12",
      sourceDocumentId: "document-autumn",
      collectionName: "6B-1 新装系列",
      imageUrl: "/demo/look-12.webp",
      pageNumber: 18,
      productCodes: ["V66BB8358", "Y66BM8395", "V66BL8252", "Q66BK8138"],
    },
  ],
  products,
};

export const demoStats = {
  documents: 1,
  products: 169,
  looks: 105,
  reviewIssues: 3,
};
