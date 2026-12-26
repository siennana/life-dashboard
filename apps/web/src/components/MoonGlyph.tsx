// The moon as seen from the northern hemisphere: a dark disc with the lit
// part drawn from the Sun-Moon elongation (0 = new, 90 = first quarter,
// 180 = full, 270 = last quarter). Waxing lights the right limb, waning the
// left. Fixed greys (same hard-coded-hex exception as the SVG charts).

const DARK = "#3f3f46"; // zinc-700
const LIT = "#e4e4e7"; // zinc-200

export function MoonGlyph({ elongation, className }: { elongation: number; className?: string }) {
  const r = 10;
  const c = 12;
  const waxing = elongation < 180;
  // Fold waning onto waxing; the shape is then mirrored about the vertical.
  const e = waxing ? elongation : 360 - elongation;
  // The terminator is a half-ellipse whose width shrinks to zero at the
  // quarter: it bulges toward the lit limb for a crescent, away for a gibbous.
  const rx = r * Math.abs(Math.cos((e * Math.PI) / 180));
  const lit = `M ${c} ${c - r} A ${r} ${r} 0 0 1 ${c} ${c + r} A ${rx} ${r} 0 0 ${e < 90 ? 0 : 1} ${c} ${c - r} Z`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx={c} cy={c} r={r} fill={DARK} />
      <path d={lit} fill={LIT} transform={waxing ? undefined : `translate(${2 * c} 0) scale(-1 1)`} />
    </svg>
  );
}
