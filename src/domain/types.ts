export const GLOBAL_SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;

export type Size = (typeof GLOBAL_SIZES)[number];

export type ProductColor = {
  id: string;
  name: string;
  swatchUrl: string;
};

export type Product = {
  id: string;
  code: string;
  name?: string;
  priceCents: number;
  fabric: string;
  description: string;
  imageUrl: string;
  colors: ProductColor[];
};

export type Look = {
  id: string;
  sourceDocumentId: string;
  collectionName: string;
  imageUrl: string;
  images?: { url: string; pageNumber: number }[];
  memberIds?: string[];
  imageSrcSet?: string;
  pageNumber: number;
  productCodes: string[];
};

export type PublishedSnapshot = {
  version: number;
  slug: string;
  title: string;
  brand: string;
  season: string;
  logoUrl?: string;
  description: string;
  publishedAt: string;
  sizes: Size[];
  looks: Look[];
  products: Product[];
};

export type CartProductInput = {
  code: string;
  priceCents: number;
  colorName: string;
  size: Size;
};
