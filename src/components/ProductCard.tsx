import { Maximize2, Plus } from "lucide-react";
import { formatCurrency } from "../domain/cart";
import type { Product } from "../domain/types";

export function ProductCard({
  product,
  onSelect,
  onZoom,
}: {
  product: Product;
  onSelect: () => void;
  onZoom?: (product: Product) => void;
}) {
  return (
    <article className="product-card">
      <div className="product-card__media">
        <button
          type="button"
          className="product-card__image"
          onClick={onSelect}
          aria-label={`选择 ${product.name}`}
        >
          <img src={product.imageUrl} alt={product.name ?? product.code} loading="lazy" />
          <span className="product-card__arrow" aria-hidden="true">
            <Plus size={17} data-action-icon="plus" />
          </span>
        </button>
        {onZoom && (
          <button
            type="button"
            className="product-card__zoom"
            aria-label={`放大查看 ${product.name ?? product.code}`}
            onClick={(event) => {
              event.stopPropagation();
              onZoom(product);
            }}
          >
            <Maximize2 size={13} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="product-card__details">
        <p className="product-card__code">{product.code}</p>
        <div className="product-card__heading">
          <h3>{product.name ?? "本季单品"}</h3>
          <strong>{formatCurrency(product.priceCents)}</strong>
        </div>
        <div className="product-card__swatches" aria-label="可选颜色">
          {product.colors.map((color) => (
            <span className="product-card__swatch" key={color.id}>
              <img src={color.swatchUrl} alt={color.name} />
              <em>{color.name}</em>
            </span>
          ))}
        </div>
        <p className="product-card__fabric">{product.fabric}</p>
        <p className="product-card__description">{product.description}</p>
        <button className="text-button" onClick={onSelect}>
          <span>选择颜色和尺码</span>
          <Plus size={15} data-action-icon="plus" aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}
