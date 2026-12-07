import { Check, Search } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useOutletContext, useParams } from "react-router-dom";
import { CartBubble } from "../components/CartBubble";
import { CartDrawer } from "../components/CartDrawer";
import { LogoMark } from "../components/LogoMark";
import type { CartState } from "../domain/cart";
import type { Product, PublishedSnapshot, Size } from "../domain/types";
import { useCart } from "../hooks/useCart";
import { usePublicSnapshot } from "../hooks/usePublicSnapshot";
import { EDITORIAL_EASE } from "../lib/motion";

export type PublicContext = {
  snapshot: PublishedSnapshot;
  cart: CartState;
  addToCart: (product: Product, colorName: string, size: Size, quantity: number) => void;
  openCart: () => void;
  source: "api" | "demo";
};

export function usePublicContext() {
  return useOutletContext<PublicContext>();
}

export function PublicLayout() {
  const { slug = "" } = useParams();
  const location = useLocation();
  const { snapshot, loading, error, source } = usePublicSnapshot(slug);
  const { cart, add, updateQuantity, remove, clear } = useCart(slug, snapshot?.version ?? 0);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartToast, setCartToast] = useState<{ id: number; summary: string } | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    document.documentElement.dataset.surface = "public";
  }, []);

  useEffect(() => {
    if (!snapshot) return;
    document.title = `${snapshot.brand} ${snapshot.season} · 穿搭选购手册`;
  }, [snapshot]);

  useEffect(() => {
    if (!cartToast) return;
    const timer = window.setTimeout(() => setCartToast(null), 2800);
    const isLookbookHome =
    location.pathname === `/s/${slug}` || location.pathname === `/s/${slug}/`;

  return () => window.clearTimeout(timer);
  }, [cartToast]);

  if (loading) return <PublicState label="正在展开穿搭手册" />;
  if (!snapshot || error) {
    return (
      <PublicState
        label="这本手册暂时无法打开"
        detail={error ?? "请检查分享链接是否仍然有效。"}
      />
    );
  }

  if (!source) return null;

  function addToCart(product: Product, colorName: string, size: Size, quantity: number) {
    add(
      {
        code: product.code,
        colorName,
        size,
        priceCents: product.priceCents,
      },
      quantity,
    );
    setCartToast({
      id: Date.now(),
      summary: `已加入清单 · ${product.code}（${colorName} / ${size}）`,
    });
  }

  const isLookbookHome =
    location.pathname === `/s/${slug}` || location.pathname === `/s/${slug}/`;

  return (
    <div className="public-shell">
      <header className="public-header">
        <Link to={`/s/${slug}`} aria-label="返回穿搭手册首页">
          {snapshot.logoUrl ? (
            <img
              className="public-brand-logo"
              src={snapshot.logoUrl}
              alt={`${snapshot.brand} 品牌标志`}
            />
          ) : (
            <LogoMark brand={snapshot.brand || snapshot.title} />
          )}
        </Link>
        <div className="public-header__season">
          {snapshot.logoUrl ? snapshot.brand : snapshot.title}
        </div>
        <div className="public-header__meta">
          <Link
            to={location.pathname.endsWith("/products") ? `/s/${slug}` : `/s/${slug}/products`}
            className={
              location.pathname.endsWith("/products")
                ? "public-header__search-btn is-active"
                : "public-header__search-btn"
            }
            aria-label="搜索全部商品"
            title="搜索全部商品"
          >
            <Search size={16} aria-hidden="true" />
          </Link>
          <span>{snapshot.season}</span>
          {source === "demo" && <em>示例</em>}
        </div>
      </header>

      <Outlet
        context={
          {
            snapshot,
            cart,
            addToCart,
            openCart: () => setCartOpen(true),
            source,
          } satisfies PublicContext
        }
      />

      <AnimatePresence>
        {cartToast && (
          <motion.div
            key={cartToast.id}
            className="cart-toast"
            role="status"
            aria-live="polite"
            initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
          >
            <span className="cart-toast__icon" aria-hidden="true">
              <Check size={13} />
            </span>
            <span className="cart-toast__text">{cartToast.summary}</span>
            <button
              type="button"
              className="cart-toast__action"
              onClick={() => {
                setCartToast(null);
                setCartOpen(true);
              }}
            >
              去查看
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {!isLookbookHome && <CartBubble cart={cart} onClick={() => setCartOpen(true)} />}
      <CartDrawer
        open={cartOpen}
        title={`${snapshot.brand} ${snapshot.season}`}
        cart={cart}
        products={snapshot.products}
        onClose={() => setCartOpen(false)}
        onUpdate={updateQuantity}
        onRemove={remove}
        onClear={clear}
      />
    </div>
  );
}

function PublicState({ label, detail }: { label: string; detail?: string }) {
  return (
    <main className="public-state">
      <LogoMark />
      <div className="public-state__line" />
      <h1>{label}</h1>
      {detail && <p>{detail}</p>}
    </main>
  );
}
