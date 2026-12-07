import { ArrowLeft, ArrowRight, Check, Share2, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Look } from "../domain/types";
import { EDITORIAL_EASE, lookFlipVariants } from "../lib/motion";

const preloadedLookImages = new Set<string>();

export function LookDeck({
  looks,
  initialIndex = 0,
  onOpen,
  onShare,
  cartSlot,
}: {
  looks: Look[];
  initialIndex?: number;
  onOpen: (look: Look, index: number) => void;
  onShare?: (look: Look, index: number) => void;
  cartSlot?: ReactNode;
}) {
  const [index, setIndex] = useState(Math.min(initialIndex, Math.max(looks.length - 1, 0)));
  const [imageIndex, setImageIndex] = useState(0);
  const [moveDirection, setMoveDirection] = useState(1);
  const reduceMotion = useReducedMotion();
  const didDragRef = useRef(false);
  const lastDragEndAtRef = useRef(0);

  const safeIndex = Math.min(index, Math.max(looks.length - 1, 0));
  const look = looks[safeIndex];
  const images =
    look?.images?.length
      ? look.images
      : look
        ? [{ url: look.imageUrl, pageNumber: look.pageNumber }]
        : [];
  const activeImage = images[imageIndex] ?? images[0];
  const hasRepeatedPages =
    new Set(images.map((image) => image.pageNumber)).size !== images.length;
  const previous = looks[(safeIndex - 1 + looks.length) % looks.length];
  const next = looks[(safeIndex + 1) % looks.length];

  useEffect(() => {
    setIndex((current) => Math.min(current, Math.max(looks.length - 1, 0)));
  }, [looks.length]);

  useEffect(() => {
    setImageIndex(0);
  }, [look?.id]);

  // 静默预加载相邻穿搭大图，避免翻页白屏闪现
  useEffect(() => {
    if (typeof Image === "undefined") return;
    const candidates = [next?.imageUrl, previous?.imageUrl];
    for (const url of candidates) {
      if (!url || preloadedLookImages.has(url)) continue;
      preloadedLookImages.add(url);
      const img = new Image();
      img.src = url;
    }
  }, [next?.imageUrl, previous?.imageUrl]);

  function go(delta: number) {
    setMoveDirection(delta);
    setIndex((current) => (current + delta + looks.length) % looks.length);
  }

  function changeImage(delta: number) {
    setImageIndex((current) => Math.max(0, Math.min(images.length - 1, current + delta)));
  }

  // 桌面端键盘快捷键：左右键翻页，回车进入当前穿搭选购
  useEffect(() => {
    if (!look) return;
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], .cart-drawer, .product-sheet, .look-lightbox')) {
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        go(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        go(1);
      } else if (event.key === "Enter" && target === document.body) {
        event.preventDefault();
        onOpen(look, safeIndex);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  if (!look || !activeImage) return null;

  function handleImageClick() {
    if (didDragRef.current || Date.now() - lastDragEndAtRef.current < 180) {
      return;
    }
    onOpen(look, safeIndex);
  }

  return (
    <section className="look-deck" aria-label="穿搭卡册">
      <div className="look-deck__ambient" aria-hidden="true">
        {previous && <img src={previous.imageUrl} alt="" />}
        {next && <img src={next.imageUrl} alt="" />}
      </div>

      <div className="look-deck__rail look-deck__rail--left">
        <span>{String(safeIndex + 1).padStart(2, "0")}</span>
        <div className="look-deck__rail-line">
          <i style={{ transform: `scaleY(${(safeIndex + 1) / looks.length})` }} />
        </div>
        <span className="muted">{String(looks.length).padStart(2, "0")}</span>
      </div>

      <div className="look-deck__stage">
        <AnimatePresence initial={false} custom={moveDirection} mode="popLayout">
          <motion.div
            className="look-card-slide"
            key={`${look.id}-${safeIndex}`}
            custom={moveDirection}
            variants={reduceMotion ? undefined : lookFlipVariants}
            initial={reduceMotion ? false : "enter"}
            animate="center"
            exit={reduceMotion ? undefined : "exit"}
          >
            <motion.article
              className="look-card"
              role="group"
              aria-label={`阅读第 ${look.pageNumber} 页穿搭`}
              drag={reduceMotion ? false : "x"}
              dragDirectionLock
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.26}
              onDragStart={() => {
                didDragRef.current = true;
              }}
              onDragEnd={(_, info) => {
                const moved = Math.abs(info.offset.x) > 8 || Math.abs(info.offset.y) > 8;
                if (moved) {
                  lastDragEndAtRef.current = Date.now();
                }
                didDragRef.current = false;

                if (images.length > 1) {
                  if ((info.offset.x < -42 || info.velocity.x < -300) && imageIndex < images.length - 1) {
                    changeImage(1);
                    return;
                  }
                  if ((info.offset.x > 42 || info.velocity.x > 300) && imageIndex > 0) {
                    changeImage(-1);
                    return;
                  }
                }
                if (info.offset.x < -42 || info.velocity.x < -300) {
                  go(1);
                } else if (info.offset.x > 42 || info.velocity.x > 300) {
                  go(-1);
                }
              }}
            >
              <div className="look-card__media">
                <div
                  className="look-card__image-wrap"
                  role="button"
                  tabIndex={0}
                  aria-label={`点击查看第 ${look.pageNumber} 页穿搭单品`}
                  onClick={handleImageClick}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onOpen(look, safeIndex);
                    }
                  }}
                >
                  {images.length > 1 ? (
                    <motion.img
                      key={activeImage.url}
                      src={activeImage.url}
                      alt={`第 ${activeImage.pageNumber} 页穿搭`}
                      draggable={false}
                      initial={reduceMotion ? false : { opacity: 0.4, scale: 1.01 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
                    />
                  ) : (
                    <img
                      src={activeImage.url}
                      alt={`第 ${activeImage.pageNumber} 页穿搭`}
                      draggable={false}
                    />
                  )}
                  <span className="look-card__tap-hint" aria-hidden="true">
                    含 {look.productCodes.length} 件单品 · 点击选购 ›
                  </span>
                  <span className="look-card__page">
                    P.{activeImage.pageNumber} · {String(safeIndex + 1).padStart(2, "0")}/{looks.length}
                  </span>
                </div>

                {images.length > 1 && (
                  <div className="look-card__dots" aria-label="穿搭图片">
                    {images.map((image, dotIndex) => (
                      <button
                        key={image.url}
                        type="button"
                        className={dotIndex === imageIndex ? "is-active" : ""}
                        aria-label={
                          hasRepeatedPages
                            ? `查看这套穿搭的第 ${dotIndex + 1} 张图片`
                            : `查看第 ${image.pageNumber} 页穿搭图片`
                        }
                        onClick={(event) => {
                          event.stopPropagation();
                          setImageIndex(dotIndex);
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="look-card__caption">
                <div>
                  <p>{look.collectionName}</p>
                  <h1>{look.productCodes.length} 件单品构成今日造型</h1>
                </div>
                <div className="look-card__actions">
                  {onShare && (
                    <button
                      type="button"
                      className="look-card__action look-card__action--share"
                      onClick={(event) => {
                        event.stopPropagation();
                        onShare(look, safeIndex);
                      }}
                      aria-label="分享这套穿搭"
                    >
                      <Share2 size={17} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="look-card__action look-card__action--skip"
                    onClick={(event) => {
                      event.stopPropagation();
                      go(1);
                    }}
                    aria-label="跳过这套穿搭"
                  >
                    <X size={18} />
                  </button>
                  <button
                    type="button"
                    className="look-card__action look-card__action--confirm"
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(look, safeIndex);
                    }}
                    aria-label="进入这套穿搭选购"
                  >
                    <Check size={18} />
                  </button>
                </div>
              </div>
            </motion.article>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className={cartSlot ? "look-deck__dock" : "look-deck__dock look-deck__dock--solo"}>
        <div className="look-deck__controls">
          <button className="round-control" onClick={() => go(-1)} aria-label="上一套穿搭">
            <ArrowLeft size={16} />
          </button>
          <div className="swipe-hint">
            <span className="swipe-hint__line" />
            左右滑动切换
            <span className="swipe-hint__line" />
          </div>
          <button className="round-control" onClick={() => go(1)} aria-label="下一套穿搭">
            <ArrowRight size={16} />
          </button>
        </div>
        {cartSlot}
      </div>
    </section>
  );
}
