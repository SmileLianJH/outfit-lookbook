import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useOutletContext, useParams } from "react-router-dom";
import { CartBubble } from "../components/CartBubble";
import { CartDrawer } from "../components/CartDrawer";
import { LogoMark } from "../components/LogoMark";
import type { CartState } from "../domain/cart";
import type { Product, PublishedSnapshot, Size } from "../domain/types";
import { useCart } from "../hooks/useCart";
import { usePublicSnapshot } from "../hooks/usePublicSnapshot";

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
  const { cart, add, updateQuantity, remove } = useCart(slug);
  const [cartOpen, setCartOpen] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.surface = "public";
  }, []);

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
    setCartOpen(true);
  }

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
            <LogoMark />
          )}
        </Link>
        <div className="public-header__season">{snapshot.brand}</div>
        <div className="public-header__meta">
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

      {!location.pathname.includes("/look/") && (
        <CartBubble cart={cart} onClick={() => setCartOpen(true)} />
      )}
      <CartDrawer
        open={cartOpen}
        title={`${snapshot.brand} ${snapshot.season}`}
        cart={cart}
        products={snapshot.products}
        onClose={() => setCartOpen(false)}
        onUpdate={updateQuantity}
        onRemove={remove}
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
