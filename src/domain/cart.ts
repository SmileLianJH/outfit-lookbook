import type { CartProductInput } from "./types";

export type CartItem = CartProductInput & {
  id: string;
  quantity: number;
};

export type CartState = {
  version: 1;
  items: CartItem[];
};

const makeItemId = (product: CartProductInput) =>
  `${product.code}::${product.colorName}::${product.size}`;

const normalizeQuantity = (quantity: number) =>
  Math.max(0, Math.min(99, Math.trunc(quantity)));

export function createCartState(): CartState {
  return { version: 1, items: [] };
}

export function addCartItem(
  state: CartState,
  product: CartProductInput,
  quantity = 1,
): CartState {
  const amount = Math.max(1, normalizeQuantity(quantity));
  const id = makeItemId(product);
  const existing = state.items.find((item) => item.id === id);

  if (existing) {
    return {
      ...state,
      items: state.items.map((item) =>
        item.id === id
          ? { ...item, quantity: normalizeQuantity(item.quantity + amount) }
          : item,
      ),
    };
  }

  return {
    ...state,
    items: [...state.items, { ...product, id, quantity: amount }],
  };
}

export function updateCartQuantity(
  state: CartState,
  itemId: string,
  quantity: number,
): CartState {
  const nextQuantity = normalizeQuantity(quantity);
  if (nextQuantity === 0) return removeCartItem(state, itemId);

  return {
    ...state,
    items: state.items.map((item) =>
      item.id === itemId ? { ...item, quantity: nextQuantity } : item,
    ),
  };
}

export function removeCartItem(state: CartState, itemId: string): CartState {
  return {
    ...state,
    items: state.items.filter((item) => item.id !== itemId),
  };
}

export function getCartStats(state: CartState) {
  return state.items.reduce(
    (stats, item) => ({
      totalQuantity: stats.totalQuantity + item.quantity,
      totalCents: stats.totalCents + item.priceCents * item.quantity,
    }),
    { totalQuantity: 0, totalCents: 0 },
  );
}

const formatCurrency = (valueCents: number) =>
  new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    maximumFractionDigits: 0,
  })
    .format(valueCents / 100)
    .replace("CN¥", "¥");

export function formatCartForClipboard(title: string, state: CartState): string {
  const stats = getCartStats(state);
  const lines = state.items.map(
    (item) =>
      `${item.code}｜${item.colorName}｜${item.size}｜${formatCurrency(item.priceCents)}｜×${item.quantity}`,
  );

  return [
    title,
    "",
    ...lines,
    "",
    `合计：${formatCurrency(stats.totalCents)}`,
    `共 ${stats.totalQuantity} 件`,
  ].join("\n");
}

export { formatCurrency };
