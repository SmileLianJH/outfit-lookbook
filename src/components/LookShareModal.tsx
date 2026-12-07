import { Check, Copy, Download, Share2, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { Look, Product } from "../domain/types";
import { useClipboard } from "../hooks/useClipboard";
import { renderLookSharePoster } from "../lib/lookSharePoster";
import {
  backdropVariants,
  dialogVariants,
  EDITORIAL_EASE,
  useEscapeKey,
  useScrollLock,
} from "../lib/motion";

export function LookShareModal({
  open,
  onClose,
  slug,
  brand,
  season,
  logoUrl,
  lookIndex,
  look,
  products,
}: {
  open: boolean;
  onClose: () => void;
  slug: string;
  brand: string;
  season: string;
  logoUrl?: string;
  lookIndex: number;
  look: Look | null;
  products: Product[];
}) {
  const [showPrice, setShowPrice] = useState(true);
  const [posterUrl, setPosterUrl] = useState("");
  const [posterBlob, setPosterBlob] = useState<Blob | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const { copied, copy } = useClipboard();
  const reduceMotion = useReducedMotion();

  useEscapeKey(open, onClose);
  useScrollLock(open);

  useEffect(() => {
    if (!open || !look) return;
    let active = true;
    setGenerating(true);
    setError("");
    void renderLookSharePoster({
      brand,
      season,
      logoUrl,
      lookIndex,
      look,
      products,
      showPrice,
    })
      .then((result) => {
        if (!active) return;
        setPosterUrl(result.dataUrl);
        setPosterBlob(result.blob);
      })
      .catch((cause) => {
        if (!active) return;
        setPosterUrl("");
        setPosterBlob(null);
        setError(cause instanceof Error ? cause.message : "生成分享图失败");
      })
      .finally(() => {
        if (active) setGenerating(false);
      });

    return () => {
      active = false;
    };
  }, [brand, logoUrl, look, lookIndex, open, products, season, showPrice]);

  const shareUrl = look
    ? `${window.location.origin}/s/${slug}/look/${look.id}`
    : `${window.location.origin}/s/${slug}`;

  const canNativeShareFile =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    Boolean(posterBlob);

  async function handleNativeShare() {
    if (!posterBlob || !look) return;
    const file = new File([posterBlob], `look-${look.pageNumber}.png`, {
      type: "image/png",
    });
    if (!navigator.canShare({ files: [file] })) return;
    try {
      await navigator.share({
        title: `${brand} · 第 ${look.pageNumber} 页穿搭`,
        files: [file],
      });
    } catch {
      // 用户取消系统分享面板时静默忽略
    }
  }

  return (
    <AnimatePresence>
      {open && look && (
        <>
          <motion.button
            className="sheet-backdrop"
            aria-label="关闭分享弹窗"
            onClick={onClose}
            variants={reduceMotion ? undefined : backdropVariants}
            initial={reduceMotion ? false : "hidden"}
            animate="visible"
            exit={reduceMotion ? undefined : "exit"}
          />
          <motion.section
            className="share-modal"
            role="dialog"
            aria-modal="true"
            aria-label="分享这套穿搭"
            variants={reduceMotion ? undefined : dialogVariants}
            initial={reduceMotion ? false : "hidden"}
            animate="visible"
            exit={reduceMotion ? undefined : "exit"}
          >
            <header className="share-modal__head">
              <div>
                <p className="eyebrow">LOOK {String(lookIndex + 1).padStart(2, "0")}</p>
                <h2>分享这套穿搭</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="关闭"
                onClick={onClose}
              >
                <X size={18} />
              </button>
            </header>

            <div className="share-modal__preview-wrap">
              {generating ? (
                <div className="share-modal__loading share-modal__skeleton">
                  正在合成主穿搭与配套单品分享图…
                </div>
              ) : posterUrl ? (
                <AnimatePresence mode="wait">
                  <motion.img
                    key={posterUrl}
                    src={posterUrl}
                    alt="穿搭与配套单品分享图"
                    className="share-modal__preview"
                    initial={reduceMotion ? false : { opacity: 0, scale: 0.985 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={reduceMotion ? undefined : { opacity: 0 }}
                    transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
                  />
                </AnimatePresence>
              ) : (
                <div className="share-modal__loading">{error || "暂无法生成预览图"}</div>
              )}
            </div>

            <label className="share-modal__toggle">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(event) => setShowPrice(event.target.checked)}
              />
              <span>分享图显示单品价格</span>
            </label>

            <p className="share-modal__hint">微信内可长按上方图片直接保存或转发给好友</p>

            <div className="share-modal__actions">
              {canNativeShareFile && (
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => void handleNativeShare()}
                >
                  <Share2 size={15} />
                  转发给好友
                </button>
              )}
              {posterUrl && (
                <a
                  className={canNativeShareFile ? "secondary-button" : "primary-button"}
                  href={posterUrl}
                  download={`look-${look.pageNumber}-${brand || "lookbook"}.png`}
                >
                  <Download size={15} />
                  保存分享图
                </a>
              )}
              <button
                type="button"
                className="secondary-button"
                onClick={() => void copy(shareUrl)}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? "已复制链接" : "复制穿搭链接"}
              </button>
            </div>
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
}
