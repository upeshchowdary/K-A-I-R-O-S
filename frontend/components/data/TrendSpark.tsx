"use client";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";

/**
 * A small trend for a dashboard card: what was recorded as a line over a filled area, ending in a dot, and
 * (optionally) the forecast range after it as a dashed band. It sits under the card's number and never
 * replaces it; the label carries the same story for screen readers.
 *
 * With `onActive`, the trend can be read point by point (pointer, touch drag or arrow keys): the card shows the
 * value at that point in its headline, the way Stripe and Mercury let a balance be scrubbed. Only recorded points
 * can be read; the forecast band stays a range.
 */
export function TrendSpark({ values, band, label, height = 64, zero = false, active = null, onActive }: {
  values: number[]; band?: { lo: number; mid: number; hi: number }[]; label: string; height?: number; zero?: boolean;
  active?: number | null; onActive?: (i: number | null) => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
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
  const at = active !== null && active >= 0 && active <= last ? active : null;

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !onActive) return;
    const i = Math.round((((e.clientX - r.left) / r.width) * W - pad) / ((W - 2 * pad) / (n - 1)));
    onActive(Math.max(0, Math.min(last, i)));
  };
  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!onActive) return;
    const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (e.key === "Escape") return onActive(null);
    if (e.key === "Home") { e.preventDefault(); return onActive(0); }
    if (e.key === "End") { e.preventDefault(); return onActive(last); }
    if (!step) return;
    e.preventDefault();
    onActive(Math.max(0, Math.min(last, (at ?? last) + step)));
  };

  return (
    <svg
      ref={ref}
      className="tspark"
      data-scrub={onActive ? "" : undefined}
      data-active={at !== null || undefined}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      tabIndex={onActive ? 0 : undefined}
      onPointerMove={onActive ? pick : undefined}
      onPointerDown={onActive ? pick : undefined}
      onPointerLeave={onActive ? () => onActive(null) : undefined}
      onBlur={onActive ? () => onActive(null) : undefined}
      onKeyDown={onActive ? key : undefined}
    >
      {zero && lo < 0 && <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="tspark-zero" />}
      <g className="tspark-ink">
        <polygon points={area} className="tspark-area" />
        {bandPts && <polygon points={bandPts} className="tspark-band" />}
        {band?.length ? <polyline points={[`${x(b0)},${y(values[last]!)}`, ...band.map((b, k) => `${x(b0 + k + 1)},${y(b.mid)}`)].join(" ")} className="tspark-fc" /> : null}
        <polyline points={line} className="tspark-line" />
      </g>
      {at !== null && <line x1={x(at)} x2={x(at)} y1={0} y2={H} className="tspark-cursor" />}
      <circle cx={x(at ?? last)} cy={y(values[at ?? last]!)} r={3.6} className="tspark-dot" />
    </svg>
  );
}
