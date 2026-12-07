import { Maximize2, Minus, Plus, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { formatCurrency } from "../domain/cart";
import { GLOBAL_SIZES, type Product, type Size } from "../domain/types";
import {
  backdropVariants,
  dialogVariants,
  useEscapeKey,
  useScrollLock,
} from "../lib/motion";
import { ImageLightbox } from "./ImageLightbox";

export function ProductSheet({
  product,
  open,
  onClose,
  onAdd,
}: {
  product: Product | null;
  open: boolean;
  onClose: () => void;
  onAdd: (product: Product, colorName: string, size: Size, quantity: number) => void;
}) {
  const [colorId, setColorId] = useState<string>(() => product?.colors[0]?.id ?? "");
  const [size, setSize] = useState<Size | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState("");
  const [sizeShakeTick, setSizeShakeTick] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const reduceMotion = useReducedMotion();

  const activeProduct = product;
  const selectedColor = activeProduct?.colors.find((color) => color.id === colorId);

  useEscapeKey(open && !zoomOpen, onClose);
  useScrollLock(open);

  useEffect(() => {
    if (!open || !activeProduct) {
      setZoomOpen(false);
      return;
    }
    setColorId((current) =>
      activeProduct.colors.some((color) => color.id === current)
        ? current
        : (activeProduct.colors[0]?.id ?? ""),
    );
  }, [activeProduct, open]);

  function reset() {
    setColorId(activeProduct?.colors[0]?.id ?? "");
    setSize(null);
    setQuantity(1);
    setError("");
    setSizeShakeTick(0);
    setZoomOpen(false);
  }

  function handleAdd() {
    if (!activeProduct || !selectedColor || !size) {
      setError(!selectedColor ? "请选择颜色" : "请选择尺码");
      if (!size) {
        setSizeShakeTick((tick) => tick + 1);
      }
      return;
    }
    onAdd(activeProduct, selectedColor.name, size, quantity);
    onClose();
  }

  return (
    <>
      <AnimatePresence onExitComplete={reset}>
        {open && activeProduct && (
          <>
            <motion.button
              className="sheet-backdrop"
              aria-label="关闭商品选择"
              onClick={onClose}
              variants={reduceMotion ? undefined : backdropVariants}
              initial={reduceMotion ? false : "hidden"}
              animate="visible"
              exit={reduceMotion ? undefined : "exit"}
            />
            <motion.section
              className="product-sheet"
              role="dialog"
              aria-modal="true"
              aria-label={activeProduct.name || activeProduct.code}
              variants={reduceMotion ? undefined : dialogVariants}
              initial={reduceMotion ? false : "hidden"}
              animate="visible"
              exit={reduceMotion ? undefined : "exit"}
            >
              <div className="sheet-handle" />
              <button
                className="icon-button product-sheet__close"
                onClick={onClose}
                aria-label="关闭"
              >
                <X size={19} />
              </button>
              <div className="product-sheet__intro">
                <button
                  type="button"
                  className="product-sheet__image-btn"
                  aria-label={`放大查看 ${activeProduct.name ?? activeProduct.code}`}
                  onClick={() => setZoomOpen(true)}
                >
                  <img
                    src={activeProduct.imageUrl}
                    alt={activeProduct.name ?? activeProduct.code}
                  />
                  <span className="product-sheet__image-zoom" aria-hidden="true">
                    <Maximize2 size={11} />
                  </span>
                </button>
                <div>
                  <p className="eyebrow">{activeProduct.code}</p>
                  <h2>{activeProduct.name}</h2>
                  <strong className="price">{formatCurrency(activeProduct.priceCents)}</strong>
                </div>
              </div>
              <p className="product-sheet__description">{activeProduct.description}</p>
              <p className="fabric-line">
                <span>面料</span>
                {activeProduct.fabric}
              </p>

              <fieldset>
                <legend>
                  颜色 <small>{selectedColor?.name}</small>
                </legend>
                <div className="swatch-options">
                  {activeProduct.colors.map((color) => (
                    <motion.button
                      key={color.id}
                      type="button"
                      whileTap={reduceMotion ? undefined : { scale: 0.93 }}
                      className={color.id === colorId ? "swatch-option is-selected" : "swatch-option"}
                      onClick={() => {
                        setColorId(color.id);
                        setError("");
                      }}
                      aria-label={color.name}
                    >
                      <img src={color.swatchUrl} alt="" />
                    </motion.button>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend>
                  尺码 {error && !size && <small className="size-error">{error}</small>}
                </legend>
                <motion.div
                  key={sizeShakeTick}
                  className="size-options"
                  animate={
                    reduceMotion || sizeShakeTick === 0
                      ? undefined
                      : { x: [0, -6, 6, -4, 4, 0] }
                  }
                  transition={{ duration: 0.34 }}
                >
                  {GLOBAL_SIZES.map((item) => (
                    <motion.button
                      key={item}
                      type="button"
                      whileTap={reduceMotion ? undefined : { scale: 0.93 }}
                      className={item === size ? "size-option is-selected" : "size-option"}
                      onClick={() => {
                        setSize(item);
                        setError("");
                      }}
                    >
                      {item}
                    </motion.button>
                  ))}
                </motion.div>
              </fieldset>

              <div className="product-sheet__purchase">
                <div className="quantity-control quantity-control--large">
                  <button
                    type="button"
                    aria-label="减少数量"
                    onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                  >
                    <Minus size={15} />
                  </button>
                  <span>{quantity}</span>
                  <button
                    type="button"
                    aria-label="增加数量"
                    onClick={() => setQuantity((value) => Math.min(99, value + 1))}
                  >
                    <Plus size={15} />
                  </button>
                </div>
                <button type="button" className="primary-button" onClick={handleAdd}>
                  加入购物清单
                </button>
              </div>
              {error && size && <p className="form-error">{error}</p>}
            </motion.section>
          </>
        )}
      </AnimatePresence>

      <ImageLightbox
        open={Boolean(open && zoomOpen && activeProduct)}
        src={activeProduct?.imageUrl ?? ""}
        alt={activeProduct?.name ?? activeProduct?.code ?? "商品大图"}
        caption={
          activeProduct
            ? `${activeProduct.code}${activeProduct.name ? ` · ${activeProduct.name}` : ""}`
            : undefined
        }
        onClose={() => setZoomOpen(false)}
      />
    </>
  );
}
