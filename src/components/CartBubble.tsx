import { ShoppingBag } from "lucide-react";
import { formatCurrency, getCartStats, type CartState } from "../domain/cart";

export function CartBubble({
  cart,
  onClick,
}: {
  cart: CartState;
  onClick: () => void;
}) {
  const stats = getCartStats(cart);
  if (stats.totalQuantity === 0) return null;

  return (
    <button className="cart-bubble" onClick={onClick} aria-label="打开购物车">
      <span className="cart-bubble__halo" aria-hidden="true" />
      <ShoppingBag size={18} strokeWidth={1.7} />
      <span>{stats.totalQuantity}</span>
      <span className="cart-bubble__divider" />
      <span className="cart-bubble__price">
        吊牌价：
        <strong>{formatCurrency(stats.totalCents)}</strong>
      </span>
    </button>
  );
}
