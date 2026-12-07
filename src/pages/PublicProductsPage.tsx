import { ArrowLeft, Search, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ProductSheet } from "../components/ProductSheet";
import { formatCurrency } from "../domain/cart";
import type { Product } from "../domain/types";
import { EDITORIAL_EASE, pageEnterVariants } from "../lib/motion";
import { usePublicContext } from "./PublicLayout";

export function PublicProductsPage() {
  const { slug = "" } = useParams();
  const { snapshot, addToCart } = usePublicContext();
  const [query, setQuery] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const reduceMotion = useReducedMotion();

  const normalizedQuery = query.trim().toUpperCase();
  const sampleCode = snapshot.products[0]?.code ?? "";
  const filteredProducts = useMemo(() => {
    if (!normalizedQuery) return snapshot.products;
    return snapshot.products.filter((product) => {
      return Boolean(
        product.code.toUpperCase().includes(normalizedQuery) ||
          product.name?.toUpperCase().includes(normalizedQuery) ||
          product.fabric?.toUpperCase().includes(normalizedQuery) ||
          product.description?.toUpperCase().includes(normalizedQuery) ||
          product.colors?.some((color) => color.name.toUpperCase().includes(normalizedQuery)),
      );
    });
  }, [normalizedQuery, snapshot.products]);

  return (
    <motion.main
      className="public-products-page"
      variants={reduceMotion ? undefined : pageEnterVariants}
      initial={reduceMotion ? false : "hidden"}
      animate="visible"
    >
      <div className="reader-page__top">
        <Link to={`/s/${slug}`} className="back-link">
          <ArrowLeft size={17} />
          返回穿搭
        </Link>
        <span>全部商品 · {snapshot.products.length}</span>
      </div>

      <section className="product-review-browser public-products-browser">
        <div className="product-review-browser__heading">
          <div>
            <p className="eyebrow">商品资料</p>
            <h2>全部商品</h2>
          </div>
          <span>
            {normalizedQuery
              ? `${filteredProducts.length} / ${snapshot.products.length} 件`
              : `${snapshot.products.length} 件`}
          </span>
        </div>

        <div className="product-review-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="text"
            inputMode="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              sampleCode
                ? `输入货号、款式或面料搜索（如 ${sampleCode}）`
                : "输入货号、款式或面料搜索"
            }
            aria-label="输入货号搜索"
          />
          {query && (
            <button
              type="button"
              className="lookbook-page__search-clear"
              aria-label="清空搜索"
              onClick={() => setQuery("")}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="product-review-list public-products-list">
          {filteredProducts.length > 0 ? (
            filteredProducts.map((product, index) => (
              <motion.button
                key={product.id}
                type="button"
                initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.22,
                  ease: EDITORIAL_EASE,
                  delay: reduceMotion ? 0 : Math.min(index, 5) * 0.025,
                }}
                className={
                  selectedProduct?.id === product.id
                    ? "product-review-card is-selected"
                    : "product-review-card"
                }
                onClick={() => setSelectedProduct(product)}
              >
                <img src={product.imageUrl} alt={product.name || product.code} />
                <span>
                  <strong>{product.code}</strong>
                  <em>{product.name || "本季单品"}</em>
                  <small>
                    {formatCurrency(product.priceCents)} · {product.colors.length} 个颜色
                  </small>
                </span>
              </motion.button>
            ))
          ) : (
            <div className="product-review-empty">
              <p>未找到匹配“{query}”的商品</p>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setQuery("")}
              >
                显示全部商品
              </button>
            </div>
          )}
        </div>
      </section>

      <ProductSheet
        product={selectedProduct}
        open={Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
        onAdd={addToCart}
      />
    </motion.main>
  );
}
