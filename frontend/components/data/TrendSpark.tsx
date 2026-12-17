"use client";
/**
 * A small trend for a dashboard card: what was recorded as a line over a filled area, ending in a dot, and
 * (optionally) the forecast range after it as a dashed band. It sits under the card's number and never
 * replaces it; the label carries the same story for screen readers.
 */
export function TrendSpark({ values, band, label, height = 64, zero = false }: {
  values: number[]; band?: { lo: number; mid: number; hi: number }[]; label: string; height?: number; zero?: boolean;
}) {
  if (values.length < 2) return null;
  const W = 320, H = height, pad = 6;
  const n = values.length + (band?.length ?? 0);
  const all = [...values, ...(band ?? []).flatMap((b) => [b.lo, b.hi]), ...(zero ? [0] : [])];
  const lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
  const x = (i: number) => pad + (i / (n - 1)) * (W - 2 * pad);
  const y = (v: number) => pad + (1 - (v - lo) / span) * (H - 2 * pad);
  const line = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const floor = zero ? y(0) : H - pad;
  const area = `${x(0).toFixed(1)},${floor.toFixed(1)} ${line} ${x(values.length - 1).toFixed(1)},${floor.toFixed(1)}`;
  const last = values.length - 1;
  const b0 = values.length - 1; // the band starts from the last observation
  const bandPts = band?.length
    ? [`${x(b0)},${y(values[last]!)}`, ...band.map((b, k) => `${x(b0 + k + 1)},${y(b.hi)}`), ...[...band].reverse().map((b, k) => `${x(b0 + band.length - k)},${y(b.lo)}`)].join(" ")
    : null;
  return (
    <svg className="tspark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {zero && lo < 0 && <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="tspark-zero" />}
      <polygon points={area} className="tspark-area" />
      {bandPts && <polygon points={bandPts} className="tspark-band" />}
      {band?.length ? <polyline points={[`${x(b0)},${y(values[last]!)}`, ...band.map((b, k) => `${x(b0 + k + 1)},${y(b.mid)}`)].join(" ")} className="tspark-fc" /> : null}
      <polyline points={line} className="tspark-line" pathLength={1} />
      <circle cx={x(last)} cy={y(values[last]!)} r={3.6} className="tspark-dot" />
    </svg>
  );
}
