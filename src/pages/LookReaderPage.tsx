import { ArrowLeft, ShoppingBag } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ProductCard } from "../components/ProductCard";
import { ProductSheet } from "../components/ProductSheet";
import type { Product } from "../domain/types";
import { mergeEquivalentLooks } from "../domain/catalog";
import { getCartStats } from "../domain/cart";
import { usePublicContext } from "./PublicLayout";

export function LookReaderPage() {
  const { lookId = "", slug = "" } = useParams();
  const { snapshot, cart, addToCart, openCart } = usePublicContext();
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const looks = useMemo(() => mergeEquivalentLooks(snapshot.looks), [snapshot.looks]);
  const look =
    looks.find(
      (item) => item.id === lookId || item.memberIds?.includes(lookId),
    ) ?? looks[0];
  const products = useMemo(() => {
    const codes = new Set(look?.productCodes ?? []);
    return snapshot.products.filter((product) => codes.has(product.code));
  }, [look, snapshot.products]);

  if (!look) return null;

  return (
    <main className="reader-page">
      <div className="reader-page__top">
        <Link to={`/s/${slug}`} className="back-link">
          <ArrowLeft size={17} />
          返回卡册
        </Link>
        <span>
          LOOK / {String(looks.indexOf(look) + 1).padStart(2, "0")}
        </span>
      </div>

      <section className="reader-hero">
        <div className="reader-hero__image">
          <img src={look.imageUrl} alt={`第 ${look.pageNumber} 页完整穿搭`} />
          <span>P.{look.pageNumber}</span>
        </div>
      </section>

      <button className="reader-cart-shortcut" onClick={openCart}>
        <ShoppingBag size={16} aria-hidden="true" />
        <span>查看已选清单</span>
        {getCartStats(cart).totalQuantity > 0 && (
          <b>{getCartStats(cart).totalQuantity}</b>
        )}
      </button>

      <section className="look-products">
        <header className="section-heading">
          <div>
            <p className="eyebrow">搭配单品</p>
            <h2>这一套，可以这样穿</h2>
          </div>
          <p>选择颜色、尺码与件数，加入底部购物清单。</p>
        </header>
        <div className="product-grid">
          {products.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              onSelect={() => setSelectedProduct(product)}
            />
          ))}
        </div>
        {products.length === 0 && (
          <div className="empty-products">
            <p>这套穿搭的单品资料还在整理中。</p>
          </div>
        )}
      </section>

      <ProductSheet
        product={selectedProduct}
        open={Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
        onAdd={addToCart}
      />
    </main>
  );
}
