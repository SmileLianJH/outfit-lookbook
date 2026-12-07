import { ShoppingBag } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { formatCurrency, getCartStats, type CartState } from "../domain/cart";
import { SHEET_SPRING } from "../lib/motion";

export function CartBubble({
  cart,
  onClick,
  inline = false,
}: {
  cart: CartState;
  onClick: () => void;
  inline?: boolean;
}) {
  const stats = getCartStats(cart);
  const isEmpty = stats.totalQuantity === 0;
  const reduceMotion = useReducedMotion();
  const prevQtyRef = useRef(stats.totalQuantity);
  const [pulsing, setPulsing] = useState(false);

  useEffect(() => {
    if (stats.totalQuantity > prevQtyRef.current) {
      setPulsing(true);
      const timer = window.setTimeout(() => setPulsing(false), 420);
      prevQtyRef.current = stats.totalQuantity;
      return () => window.clearTimeout(timer);
    }
    prevQtyRef.current = stats.totalQuantity;
  }, [stats.totalQuantity]);

  const classNames = [
    "cart-bubble",
    inline ? "cart-bubble--inline" : "",
    isEmpty ? "cart-bubble--empty" : "",
    pulsing ? "is-pulsing" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <motion.button
      type="button"
      className={classNames}
      onClick={onClick}
      aria-label="打开购物车"
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={
        reduceMotion
          ? { opacity: 1 }
          : {
              opacity: 1,
              y: 0,
              scale: pulsing ? 1.06 : 1,
            }
      }
      whileTap={reduceMotion ? undefined : { scale: 0.96 }}
      transition={SHEET_SPRING}
    >
      {!isEmpty && !inline && <span className="cart-bubble__halo" aria-hidden="true" />}
      <ShoppingBag size={16} strokeWidth={1.75} />
      {isEmpty ? (
        <>
          <span className="cart-bubble__label">购物清单</span>
          <span className="cart-bubble__divider" />
          <span className="cart-bubble__empty-count">0 件</span>
        </>
      ) : (
        <>
          <span className="cart-bubble__count">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={stats.totalQuantity}
                initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
              >
                {stats.totalQuantity}
              </motion.span>
            </AnimatePresence>
          </span>
          <span className="cart-bubble__divider" />
          <span className="cart-bubble__price">
            吊牌价：
            <strong>{formatCurrency(stats.totalCents)}</strong>
          </span>
        </>
      )}
    </motion.button>
  );
}
