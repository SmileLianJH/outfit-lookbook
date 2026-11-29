import { Minus, Plus, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import {
  formatCartForClipboard,
  formatCurrency,
  getCartStats,
  type CartState,
} from "../domain/cart";
import type { Product } from "../domain/types";
import { useClipboard } from "../hooks/useClipboard";

export function CartDrawer({
  open,
  title,
  cart,
  products,
  onClose,
  onUpdate,
  onRemove,
}: {
  open: boolean;
  title: string;
  cart: CartState;
  products: Product[];
  onClose: () => void;
  onUpdate: (itemId: string, quantity: number) => void;
  onRemove: (itemId: string) => void;
}) {
  const stats = getCartStats(cart);
  const productsByCode = new Map(products.map((product) => [product.code, product]));
  const { copied, copy } = useClipboard();
  const [copyFallback, setCopyFallback] = useState("");

  async function handleCopy() {
    const text = formatCartForClipboard(title, cart);
    const succeeded = await copy(text);
    setCopyFallback(succeeded ? "" : text);
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            className="sheet-backdrop"
            aria-label="关闭购物车"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.aside
            className="cart-drawer"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 330, damping: 34 }}
          >
            <div className="sheet-handle" />
            <header className="cart-drawer__header">
              <div>
                <p className="eyebrow">已选单品</p>
                <h2>购物清单</h2>
              </div>
              <button className="icon-button" onClick={onClose} aria-label="关闭购物车">
                <X size={20} />
              </button>
            </header>

            <div className="cart-drawer__items">
              {cart.items.length === 0 && (
                <div className="empty-cart">
                  <ShoppingBagIcon />
                  <p>还没有选中的单品</p>
                  <span>回到穿搭页，挑一件喜欢的衣服。</span>
                </div>
              )}
              {cart.items.map((item) => {
                const product = productsByCode.get(item.code);
                const color = product?.colors.find(
                  (productColor) => productColor.name === item.colorName,
                );
                return (
                  <div className="cart-line" key={item.id}>
                    {product && (
                      <img
                        className="cart-line__image"
                        src={product.imageUrl}
                        alt={`${item.code} 商品图`}
                        loading="lazy"
                      />
                    )}
                    <div className="cart-line__content">
                      <div className="cart-line__top">
                        <div>
                          <strong>{item.code}</strong>
                          <p className="cart-line__variant">
                            {color && (
                              <img
                                className="cart-line__swatch"
                                src={color.swatchUrl}
                                alt={`${item.colorName}色卡`}
                              />
                            )}
                            <span>
                              {item.colorName} · {item.size}
                            </span>
                          </p>
                        </div>
                        <span>{formatCurrency(item.priceCents)}</span>
                      </div>
                      <div className="cart-line__actions">
                        <div className="quantity-control">
                          <button
                            onClick={() => onUpdate(item.id, item.quantity - 1)}
                            aria-label="减少数量"
                          >
                            <Minus size={14} />
                          </button>
                          <span>{item.quantity}</span>
                          <button
                            onClick={() => onUpdate(item.id, item.quantity + 1)}
                            aria-label="增加数量"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                        <button
                          className="text-button text-button--muted"
                          onClick={() => onRemove(item.id)}
                        >
                          <Trash2 size={14} />
                          移除
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <footer className="cart-drawer__footer">
              <div className="cart-total-row">
                <span>共 {stats.totalQuantity} 件</span>
                <strong>{formatCurrency(stats.totalCents)}</strong>
              </div>
              <button
                className="primary-button primary-button--wide"
                onClick={handleCopy}
                disabled={stats.totalQuantity === 0}
              >
                {copied ? "已复制购物清单" : "一键复制购物清单"}
              </button>
              {copyFallback && (
                <textarea
                  className="copy-fallback"
                  value={copyFallback}
                  readOnly
                  aria-label="购物清单文本"
                  onFocus={(event) => event.currentTarget.select()}
                />
              )}
              <p className="cart-note">此页面仅用于款式选购，不包含付款结算。</p>
            </footer>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function ShoppingBagIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6.7 8.1h10.6l.8 11.2H5.9L6.7 8.1Z"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path d="M9 8V6.8a3 3 0 0 1 6 0V8" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
