import { Minus, Plus, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { formatCurrency } from "../domain/cart";
import { GLOBAL_SIZES, type Product, type Size } from "../domain/types";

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

  const activeProduct = product;
  const selectedColor = activeProduct?.colors.find((color) => color.id === colorId);

  useEffect(() => {
    if (!open || !activeProduct) return;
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
  }

  function handleAdd() {
    if (!activeProduct || !selectedColor || !size) {
      setError(!selectedColor ? "请选择颜色" : "请选择尺码");
      return;
    }
    onAdd(activeProduct, selectedColor.name, size, quantity);
    onClose();
  }

  return (
    <AnimatePresence onExitComplete={reset}>
      {open && activeProduct && (
        <>
          <motion.button
            className="sheet-backdrop"
            aria-label="关闭商品选择"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.section
            className="product-sheet"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
          >
            <div className="sheet-handle" />
            <button className="icon-button product-sheet__close" onClick={onClose} aria-label="关闭">
              <X size={19} />
            </button>
            <div className="product-sheet__intro">
              <img src={activeProduct.imageUrl} alt={activeProduct.name ?? activeProduct.code} />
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
              <legend>颜色 <small>{selectedColor?.name}</small></legend>
              <div className="swatch-options">
                {activeProduct.colors.map((color) => (
                  <button
                    key={color.id}
                    className={color.id === colorId ? "swatch-option is-selected" : "swatch-option"}
                    onClick={() => {
                      setColorId(color.id);
                      setError("");
                    }}
                    aria-label={color.name}
                  >
                    <img src={color.swatchUrl} alt="" />
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend>尺码</legend>
              <div className="size-options">
                {GLOBAL_SIZES.map((item) => (
                  <button
                    key={item}
                    className={item === size ? "size-option is-selected" : "size-option"}
                    onClick={() => {
                      setSize(item);
                      setError("");
                    }}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="product-sheet__purchase">
              <div className="quantity-control quantity-control--large">
                <button onClick={() => setQuantity((value) => Math.max(1, value - 1))}>
                  <Minus size={15} />
                </button>
                <span>{quantity}</span>
                <button onClick={() => setQuantity((value) => Math.min(99, value + 1))}>
                  <Plus size={15} />
                </button>
              </div>
              <button className="primary-button" onClick={handleAdd}>
                加入购物清单
              </button>
            </div>
            {error && <p className="form-error">{error}</p>}
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
}
