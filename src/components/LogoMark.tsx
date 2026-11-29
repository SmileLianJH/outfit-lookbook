export function LogoMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`logo-mark ${compact ? "logo-mark--compact" : ""}`} aria-label="i-nlife">
      <span className="logo-mark__i">i</span>
      <span className="logo-mark__dash">-</span>
      <span className="logo-mark__n">n</span>
      {!compact && <span className="logo-mark__life">life</span>}
    </div>
  );
}
