"use client";
import { useState } from "react";
import { formatMoney, type Paise } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export interface RiverBranch { label: string; value: number }
/** money out leaves in one warm family, deepest first; what is kept runs on in the brand green */
export const BANKS = ["#8f3a22", "#a9472a", "#c05836", "#d16f4c", "#de8b6b", "#e8a98f", "#f1c8b7"];

/**
 * Income as a river: the full width enters, every cost leaves as a channel of its own width, and what is kept runs on.
 * Widths are exact (one scale for the whole drawing). Needs revenue and a net of zero or more; the caller falls back otherwise.
 */
export function RiverChart({ revenue, costs, net, revenueLabel, netLabel }: { revenue: number; costs: RiverBranch[]; net: number; revenueLabel: string; netLabel: string }) {
  return (
    <div className="river">
      <River wide {...{ revenue, costs, net, revenueLabel, netLabel }} />
      <River {...{ revenue, costs, net, revenueLabel, netLabel }} />
    </div>
  );
}

function River({ wide, revenue, costs, net, revenueLabel, netLabel }: { wide?: boolean; revenue: number; costs: RiverBranch[]; net: number; revenueLabel: string; netLabel: string }) {
  const { locale, d } = useI18n();
  const [on, setOn] = useState<number | null>(null);
  const money = (v: number) => formatMoney(Math.round(v) as Paise, locale);
  // along = direction of flow, across = the side the channels leave on
  const n = costs.length;
  const A = wide ? 1400 : 250 + n * 92, B = wide ? 520 : 400, T = wide ? 190 : 118, top = wide ? 74 : 16;
  const k = T / revenue;
  const p = (a: number, b: number) => (wide ? `${a.toFixed(1)} ${b.toFixed(1)}` : `${b.toFixed(1)} ${a.toFixed(1)}`);
  const first = wide ? 250 : 88, step = wide ? (A - first - 270) / Math.max(1, n) : 92, bend = wide ? 96 : 46, end = wide ? B - 84 : B - 168;
  const netW = net * k;
  const bands = costs.map((c, i) => {
    const w = c.value * k;
    const below = costs.slice(0, i).reduce((s, x) => s + x.value * k, 0);
    const outer = top + T - below, inner = outer - w;
    const a = first + i * step, c0 = a + bend, c1 = c0 + w;
    const d = `M${p(0, inner)} L${p(a, inner)} C${p(a + bend * 0.75 + w, inner)} ${p(c1, inner + bend * 0.3)} ${p(c1, outer + bend * 0.72)} L${p(c1, end)} L${p(c0, end)} L${p(c0, outer + bend * 0.72)} C${p(c0, outer + bend * 0.28)} ${p(a + bend * 0.7, outer)} ${p(a, outer)} L${p(0, outer)} Z`;
    const mid = (inner + outer) / 2, cm = (c0 + c1) / 2;
    const flow = `M${p(0, mid)} L${p(a, mid)} C${p(a + bend * 0.72 + w / 2, mid)} ${p(cm, mid + bend * 0.3)} ${p(cm, outer + bend * 0.72)} L${p(cm, end)}`;
    return { ...c, d, flow, w, cm };
  });
  const keptD = `M${p(0, top)} L${p(A, top)} L${p(A, top + netW)} L${p(0, top + netW)} Z`;
  const VW = wide ? A : B, VH = wide ? B : A;
  const dim = (i: number) => (on === null || on === i ? 1 : 0.32);
  const pct = (v: number) => ((v / revenue) * 100).toLocaleString("en-IN", { maximumFractionDigits: 1 });
  const read = on === null ? null : on === -1 ? { label: netLabel, value: net } : bands[on] ? { label: bands[on]!.label, value: bands[on]!.value } : null;
  return (
    <div className={`river-box river-${wide ? "wide" : "tall"}`}>
    <p className="river-read" aria-live="polite" data-on={read ? "" : undefined} data-kept={on === -1 || undefined}>
      {read ? d.money.riverShare.replace("{label}", read.label).replace("{amount}", money(read.value)).replace("{pct}", pct(read.value)) : d.money.riverHint}
    </p>
    <svg viewBox={`0 0 ${VW} ${VH}`} className="chart river-svg" role="presentation" onMouseLeave={() => setOn(null)}>
      {bands.map((b, i) => (
        <g key={b.label} onMouseEnter={() => setOn(i)} style={{ opacity: dim(i) }} className="river-band">
          <path d={b.d} fill={BANKS[i % BANKS.length]} stroke={BANKS[i % BANKS.length]} strokeWidth={0.6} />
          {wide ? (
            <><text x={b.cm} y={end + 34} textAnchor="middle" className="river-v">−{money(b.value)}</text><text x={b.cm} y={end + 60} textAnchor="middle" className="river-l">{b.label}</text></>
          ) : (
            <><text x={end + 12} y={b.cm - 2} className="river-v">−{money(b.value)}</text><text x={end + 12} y={b.cm + 17} className="river-l">{b.label}</text></>
          )}
        </g>
      ))}
      <g onMouseEnter={() => setOn(-1)} style={{ opacity: dim(-1) }} className="river-band">
        <path d={keptD} fill="var(--paddy)" />
      </g>
      {wide ? (
        <>
          <text x={0} y={34} className="river-v">{money(revenue)}</text><text x={0} y={60} className="river-l">{revenueLabel}</text>
          <text x={A} y={34} textAnchor="end" className="river-v river-kept">{money(net)}</text><text x={A} y={60} textAnchor="end" className="river-l">{netLabel}</text>
        </>
      ) : (
        <>
          <text x={top + T + 14} y={24} className="river-v">{money(revenue)}</text><text x={top + T + 14} y={44} className="river-l">{revenueLabel}</text>
          <text x={top + netW + 14} y={A - 30} className="river-v river-kept">{money(net)}</text><text x={top + netW + 14} y={A - 10} className="river-l">{netLabel}</text>
        </>
      )}
    </svg>
    </div>
  );
}
