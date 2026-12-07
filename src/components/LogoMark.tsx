export function LogoMark({
  brand,
  compact = false,
}: {
  brand?: string;
  compact?: boolean;
}) {
  const cleanBrand = brand?.trim();
  if (cleanBrand) {
    return (
      <div
        className={`logo-mark logo-mark--brand ${compact ? "logo-mark--compact" : ""}`}
        aria-label={cleanBrand}
      >
        {cleanBrand}
      </div>
    );
  }
  return (
    <div className={`logo-mark ${compact ? "logo-mark--compact" : ""}`} aria-label="穿搭手册平台">
      <span className="logo-mark__word">LOOKBOOK</span>
    </div>
  );
}
