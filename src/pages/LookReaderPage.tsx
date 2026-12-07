import { ArrowLeft, ArrowRight, Maximize2, Share2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ImageLightbox } from "../components/ImageLightbox";
import { LookShareModal } from "../components/LookShareModal";
import { ProductCard } from "../components/ProductCard";
import { ProductSheet } from "../components/ProductSheet";
import { mergeEquivalentLooks } from "../domain/catalog";
import type { Product } from "../domain/types";
import { EDITORIAL_EASE, pageEnterVariants } from "../lib/motion";
import { usePublicContext } from "./PublicLayout";

export function LookReaderPage() {
  const { lookId = "", slug = "" } = useParams();
  const { snapshot, addToCart } = usePublicContext();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [zoomImage, setZoomImage] = useState<{
    src: string;
    alt: string;
    caption?: string;
  } | null>(null);

  const looks = useMemo(() => mergeEquivalentLooks(snapshot.looks), [snapshot.looks]);
  const look =
    looks.find(
      (item) => item.id === lookId || item.memberIds?.includes(lookId),
    ) ?? looks[0];
  const currentIndex = look ? Math.max(0, looks.indexOf(look)) : 0;
  const prevLook =
    looks.length > 1 ? looks[(currentIndex - 1 + looks.length) % looks.length] : null;
  const nextLook = looks.length > 1 ? looks[(currentIndex + 1) % looks.length] : null;

  const products = useMemo(() => {
    const codes = new Set(look?.productCodes ?? []);
    return snapshot.products.filter((product) => codes.has(product.code));
  }, [look, snapshot.products]);

  if (!look) return null;

  function goToLook(targetIndex: number, targetId: string) {
    window.sessionStorage.setItem(`lookbook-position:${slug}`, String(targetIndex));
    navigate(`/s/${slug}/look/${targetId}`);
    if (typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    }
  }

  function openLookZoom() {
    setZoomImage({
      src: look.imageUrl,
      alt: `第 ${look.pageNumber} 页完整穿搭大图`,
      caption: `LOOK ${String(currentIndex + 1).padStart(2, "0")} · P.${look.pageNumber}`,
    });
  }

  return (
    <motion.main
      className="reader-page"
      variants={reduceMotion ? undefined : pageEnterVariants}
      initial={reduceMotion ? false : "hidden"}
      animate="visible"
    >
      <div className="reader-page__top">
        <Link to={`/s/${slug}`} className="back-link">
          <ArrowLeft size={17} />
          返回卡册
        </Link>
        <div className="reader-page__top-right">
          <span>
            LOOK / {String(currentIndex + 1).padStart(2, "0")}
          </span>
          <button
            type="button"
            className="reader-share-button"
            onClick={() => setShareOpen(true)}
          >
            <Share2 size={15} />
            分享这套
          </button>
        </div>
      </div>

      <section className="reader-hero">
        <div className="reader-hero__image">
          <button
            type="button"
            className="reader-hero__trigger"
            aria-label="全屏查看穿搭大图"
            onClick={openLookZoom}
          >
            <img src={look.imageUrl} alt={`第 ${look.pageNumber} 页完整穿搭`} />
          </button>
          <span className="reader-hero__page">P.{look.pageNumber}</span>
          <button
            type="button"
            className="reader-hero__zoom-btn"
            aria-label="放大查看穿搭图"
            onClick={openLookZoom}
          >
            <Maximize2 size={14} aria-hidden="true" />
          </button>
        </div>
      </section>

      <section className="look-products">
        <header className="section-heading">
          <div>
            <p className="eyebrow">搭配单品</p>
            <h2>这一套，可以这样穿</h2>
          </div>
          <p>选择颜色、尺码与件数，加入底部购物清单。</p>
        </header>
        <div className="product-grid">
          {products.map((product, index) => (
            <motion.div
              key={product.id}
              initial={reduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.24,
                ease: EDITORIAL_EASE,
                delay: reduceMotion ? 0 : Math.min(index, 5) * 0.03,
              }}
            >
              <ProductCard
                product={product}
                onSelect={() => setSelectedProduct(product)}
                onZoom={(item) =>
                  setZoomImage({
                    src: item.imageUrl,
                    alt: item.name || item.code,
                    caption: `${item.code}${item.name ? ` · ${item.name}` : ""}`,
                  })
                }
              />
            </motion.div>
          ))}
        </div>
        {products.length === 0 && (
          <div className="empty-products">
            <p>这套穿搭的单品资料还在整理中。</p>
          </div>
        )}
      </section>

      {looks.length > 1 && prevLook && nextLook && (
        <nav className="reader-look-pager" aria-label="切换其他穿搭">
          <button
            type="button"
            className="reader-look-pager__btn"
            onClick={() =>
              goToLook((currentIndex - 1 + looks.length) % looks.length, prevLook.id)
            }
          >
            <ArrowLeft size={16} />
            <span>上一套</span>
          </button>
          <span className="reader-look-pager__counter">
            {String(currentIndex + 1).padStart(2, "0")} / {String(looks.length).padStart(2, "0")}
          </span>
          <button
            type="button"
            className="reader-look-pager__btn"
            onClick={() => goToLook((currentIndex + 1) % looks.length, nextLook.id)}
          >
            <span>下一套</span>
            <ArrowRight size={16} />
          </button>
        </nav>
      )}

      <ProductSheet
        product={selectedProduct}
        open={Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
        onAdd={addToCart}
      />
      <LookShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        slug={slug}
        brand={snapshot.brand}
        season={snapshot.season}
        logoUrl={snapshot.logoUrl}
        lookIndex={currentIndex}
        look={look}
        products={products}
      />
      <ImageLightbox
        open={Boolean(zoomImage)}
        src={zoomImage?.src ?? ""}
        alt={zoomImage?.alt ?? "大图预览"}
        caption={zoomImage?.caption}
        onClose={() => setZoomImage(null)}
      />
    </motion.main>
  );
}
