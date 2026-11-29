import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { Look } from "../domain/types";

export function LookDeck({
  looks,
  initialIndex = 0,
  onOpen,
}: {
  looks: Look[];
  initialIndex?: number;
  onOpen: (look: Look, index: number) => void;
}) {
  const [index, setIndex] = useState(Math.min(initialIndex, Math.max(looks.length - 1, 0)));
  const [imageIndex, setImageIndex] = useState(0);
  const [moveDirection, setMoveDirection] = useState(1);
  const reduceMotion = useReducedMotion();
  const look = looks[index];
  const images =
    look?.images?.length
      ? look.images
      : look
        ? [{ url: look.imageUrl, pageNumber: look.pageNumber }]
        : [];
  const activeImage = images[imageIndex] ?? images[0];
  const hasRepeatedPages =
    new Set(images.map((image) => image.pageNumber)).size !== images.length;
  const previous = looks[(index - 1 + looks.length) % looks.length];
  const next = looks[(index + 1) % looks.length];

  useEffect(() => {
    setImageIndex(0);
  }, [look?.id]);

  if (!look || !activeImage) return null;

  function go(delta: number) {
    setMoveDirection(delta);
    setIndex((current) => (current + delta + looks.length) % looks.length);
  }

  function changeImage(delta: number) {
    setImageIndex((current) => Math.max(0, Math.min(images.length - 1, current + delta)));
  }

  return (
    <section className="look-deck" aria-label="穿搭卡册">
      <div className="look-deck__ambient" aria-hidden="true">
        {previous && <img src={previous.imageUrl} alt="" />}
        {next && <img src={next.imageUrl} alt="" />}
      </div>

      <div className="look-deck__rail look-deck__rail--left">
        <span>{String(index + 1).padStart(2, "0")}</span>
        <div className="look-deck__rail-line">
          <i style={{ transform: `scaleY(${(index + 1) / looks.length})` }} />
        </div>
        <span className="muted">{String(looks.length).padStart(2, "0")}</span>
      </div>

      <motion.article
        className="look-card"
        key={`${look.id}-${index}`}
        role="group"
        aria-label={`阅读第 ${look.pageNumber} 页穿搭`}
        initial={reduceMotion ? false : { opacity: 0, x: moveDirection * 32, scale: 0.992 }}
        animate={{ opacity: 1, x: 0, scale: 1 }}
        transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      >
        <motion.div
          className="look-card__image-wrap"
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.12}
          onDragEnd={(_, info) => {
            if (images.length > 1) {
              if (info.offset.x < -45 || info.velocity.x < -350) changeImage(1);
              if (info.offset.x > 45 || info.velocity.x > 350) changeImage(-1);
              return;
            }
            if (info.offset.x < -55 || info.velocity.x < -380) go(1);
            if (info.offset.x > 55 || info.velocity.x > 380) go(-1);
          }}
        >
          <motion.img
            key={activeImage.url}
            src={activeImage.url}
            alt={`第 ${activeImage.pageNumber} 页穿搭`}
            draggable={false}
            initial={reduceMotion ? false : { opacity: 0, scale: 1.01 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.24 }}
          />
          <span className="look-card__page">
            P.{activeImage.pageNumber} · {String(index + 1).padStart(2, "0")}/{looks.length}
          </span>
          {images.length > 1 && (
            <div className="look-card__dots" aria-label="穿搭图片">
              {images.map((image, dotIndex) => (
                <button
                  key={image.url}
                  className={dotIndex === imageIndex ? "is-active" : ""}
                  aria-label={
                    hasRepeatedPages
                      ? `查看这套穿搭的第 ${dotIndex + 1} 张图片`
                      : `查看第 ${image.pageNumber} 页穿搭图片`
                  }
                  onClick={() => setImageIndex(dotIndex)}
                />
              ))}
            </div>
          )}
        </motion.div>
        <div className="look-card__caption">
          <div>
            <p>{look.collectionName}</p>
            <h1>{look.productCodes.length} 件单品构成今日造型</h1>
          </div>
          <div className="look-card__actions">
            <button
              className="look-card__action look-card__action--skip"
              onClick={() => go(1)}
              aria-label="跳过这套穿搭"
            >
              <X size={18} />
            </button>
            <button
              className="look-card__action look-card__action--confirm"
              onClick={() => onOpen(look, index)}
              aria-label="进入这套穿搭选购"
            >
              <Check size={18} />
            </button>
          </div>
        </div>
      </motion.article>

      <div className="look-deck__controls">
        <button className="round-control" onClick={() => go(-1)} aria-label="上一套穿搭">
          <ArrowLeft size={18} />
        </button>
        <div className="swipe-hint">
          <span className="swipe-hint__line" />
          左右轻扫
          <span className="swipe-hint__line" />
        </div>
        <button className="round-control" onClick={() => go(1)} aria-label="下一套穿搭">
          <ArrowRight size={18} />
        </button>
      </div>
    </section>
  );
}
