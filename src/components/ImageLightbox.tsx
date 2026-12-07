import { X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  backdropVariants,
  EDITORIAL_EASE,
  useEscapeKey,
  useScrollLock,
} from "../lib/motion";

export function ImageLightbox({
  open,
  src,
  alt,
  caption,
  onClose,
}: {
  open: boolean;
  src: string;
  alt: string;
  caption?: string;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion();
  useEscapeKey(open, onClose);
  useScrollLock(open);

  return (
    <AnimatePresence>
      {open && src && (
        <motion.div
          className="look-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="大图预览"
          variants={reduceMotion ? undefined : backdropVariants}
          initial={reduceMotion ? false : "hidden"}
          animate="visible"
          exit={reduceMotion ? undefined : "exit"}
          onClick={onClose}
        >
          <button
            type="button"
            className="icon-button look-lightbox__close"
            aria-label="关闭大图预览"
            onClick={onClose}
          >
            <X size={20} />
          </button>
          <div className="look-lightbox__content" onClick={(event) => event.stopPropagation()}>
            <motion.img
              src={src}
              alt={alt}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reduceMotion ? undefined : { opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
            />
            {caption && <p className="look-lightbox__caption">{caption}</p>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
