"use client";
/**
 * One crop season on one place: for each month the crop is in the field, normal rain (and a dry
 * year's) against what the crop drinks, with the daytime high and the crop's heat limit at flowering.
 * Bars are mm on the left scale, the line is °C on the right; the flowering weeks are shaded.
 */
import { useI18n } from "@/lib/i18n";
import type { PlantPlan } from "@/lib/grow/types";

const W = 340, H = 150, L = 30, R = 30, T = 12, B = 22;

export function ClimateChart({ c, name }: { c: NonNullable<PlantPlan["climate"]>; name: string }) {
  const { d } = useI18n();
  const t = d.grow.chart;
  const rows = c.water?.monthly ?? [];
  if (!rows.length) return null;
  const total = rows.reduce((s, r) => s + r.days, 0);
  const iw = W - L - R, ih = H - T - B;
  const maxMm = Math.max(50, ...rows.map((r) => Math.max(r.rainMm, r.etcMm)));
  const mmY = (v: number) => T + ih - (v / maxMm) * ih;
  const tMin = 15, tMax = 45;
  const tY = (v: number) => T + ih - ((Math.min(tMax, Math.max(tMin, v)) - tMin) / (tMax - tMin)) * ih;
  const cols = rows.map((r, i) => ({ ...r, w: (r.days / total) * iw, x: L + (rows.slice(0, i).reduce((s, p) => s + p.days, 0) / total) * iw }));
  const dayX = (iso: string) => {
    const n = (Date.parse(iso) - Date.parse(c.cal.start)) / 86_400_000;
    return L + Math.max(0, Math.min(1, n / c.cal.days)) * iw;
  };
  const fl = c.cal.flowering;
  const line = cols.map((col) => `${col.x + col.w / 2},${tY(col.tMax)}`).join(" ");
  const summary = `${name}: ${rows.map((r) => `${r.label} rain ${Math.round(r.rainMm)} mm, crop use ${Math.round(r.etcMm)} mm, high ${r.tMax.toFixed(0)}°C`).join("; ")}`;
  return (
    <figure className="gc">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
        {[0, 0.5, 1].map((f) => <line key={f} className="gc-grid" x1={L} x2={W - R} y1={T + ih * f} y2={T + ih * f} />)}
        <text className="gc-ax" x={L - 4} y={T + 4} textAnchor="end">{Math.round(maxMm)}</text>
        <text className="gc-ax" x={L - 4} y={T + ih} textAnchor="end">0</text>
        <text className="gc-ax" x={W - R + 4} y={T + 4}>{tMax}°</text>
        <text className="gc-ax" x={W - R + 4} y={T + ih}>{tMin}°</text>
        {fl && <rect className="gc-flower" x={dayX(fl.from)} y={T} width={Math.max(2, dayX(fl.to) - dayX(fl.from))} height={ih} />}
        {cols.map((col) => {
          const bw = Math.max(3, Math.min(14, col.w / 3.2));
          const cx = col.x + col.w / 2;
          return (
            <g key={col.x}>
              <rect className="gc-rain" x={cx - bw - 1} y={mmY(col.rainMm)} width={bw} height={T + ih - mmY(col.rainMm)} rx={2} />
              <line className="gc-dry" x1={cx - bw - 3} x2={cx + 1} y1={mmY(col.rainDryMm)} y2={mmY(col.rainDryMm)} />
              <rect className="gc-use" x={cx + 1} y={mmY(col.etcMm)} width={bw} height={T + ih - mmY(col.etcMm)} rx={2} />
              <text className="gc-ax" x={cx} y={H - 6} textAnchor="middle">{col.label}</text>
            </g>
          );
        })}
        {c.heatLimit != null && <line className="gc-limit" x1={L} x2={W - R} y1={tY(c.heatLimit)} y2={tY(c.heatLimit)} />}
        <polyline className="gc-temp" points={line} />
        {cols.map((col) => <circle key={col.x} className="gc-dot" cx={col.x + col.w / 2} cy={tY(col.tMax)} r={2.6} />)}
      </svg>
      <figcaption className="gc-legend meta">
        <span><i data-k="rain" />{t.rain}</span>
        <span><i data-k="dry" />{t.dry}</span>
        <span><i data-k="use" />{t.use}</span>
        <span><i data-k="temp" />{t.tmax}</span>
        {c.heatLimit != null && <span><i data-k="limit" />{t.limit}</span>}
        {fl && <span><i data-k="flower" />{t.flowering}</span>}
      </figcaption>
    </figure>
  );
}
