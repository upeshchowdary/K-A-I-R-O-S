"use client";
/** One mandi's prices over time against the government's price, and the range ahead as a band that opens from the last price. */
import { useI18n } from "@/lib/i18n";
import { dates, DAY, T, TONE } from "../desk/look";
import { Legend, Lines } from "../kit";
import { fill, shortDay } from "../words";

export interface Seen { day: string; price: number | null }
export interface Ahead { day: string; low: number; high: number }
/** Prices come in the unit the page shows. */
export function PriceChart({ seen, ahead, support, money, label, made, height = 300 }: { /** made-up prices must not be called reported */ made?: boolean; seen: Seen[]; ahead: Ahead[]; support: number | null; money: (v: number) => string; label: string; height?: number }) {
  const { d } = useI18n();
  const t = d.inside.trade.mandi;
  const known = seen.filter((p): p is { day: string; price: number } => p.price !== null), last = known.at(-1)!;
  const from = T(seen[0]!.day), to = Math.max(T(ahead.at(-1)?.day ?? last.day), T(last.day)) + 2 * DAY;
  // weeks without a report are left open: a line across them would be a guess
  const runs: (typeof known)[] = [];
  for (const p of known) { const run = runs.at(-1); if (run && T(p.day) - T(run.at(-1)!.day) <= 10 * DAY) run.push(p); else runs.push([p]); }
  const marks = [...known.map((p) => T(p.day)), ...ahead.map((p) => T(p.day))];
  const edge = (k: "low" | "high") => ({ id: k, tone: "transparent", points: ahead.map((p) => ({ x: T(p.day), y: p[k] })) });
  return (
    <>
      <Lines label={label} height={height} right={16} from={from} to={to} ticks={dates(from, to, shortDay)} format={money} marks={marks}
        series={[...(support === null ? [] : [{ id: "govt", tone: TONE.sold, dash: true, points: [{ x: from, y: support }, { x: to, y: support }] }]), ...runs.map((run, i) => ({ id: `price-${i}`, tone: TONE.profit, area: true, points: run.map((p) => ({ x: T(p.day), y: p.price })) })), ...(ahead.length ? [edge("low"), edge("high")] : [])]}
        tip={(i) => { const p = known[i], a = ahead[i - known.length]; return p ? <><strong>{money(p.price)}</strong><p>{shortDay(p.day)}</p></> : a ? <><strong>{fill(t.to, { low: money(a.low), high: money(a.high) })}</strong><p>{fill(t.by, { day: shortDay(a.day) })}</p></> : null; }}
        extra={({ x, y }) => {
          const p0 = `${x(T(last.day)).toFixed(1)} ${y(last.price).toFixed(1)}`, up = ahead.map((p) => `L${x(T(p.day)).toFixed(1)} ${y(p.high).toFixed(1)}`).join(""), down = [...ahead].reverse().map((p) => `L${x(T(p.day)).toFixed(1)} ${y(p.low).toFixed(1)}`).join("");
          return <>{ahead.length > 0 && <path d={`M${p0}${up}${down}Z`} fill={TONE.profit} fillOpacity=".17" stroke={TONE.profit} strokeOpacity=".45" strokeDasharray="3 4" />}{known.length < 45 && known.map((p) => <circle key={p.day} cx={x(T(p.day))} cy={y(p.price)} r="2.6" fill="#fff" stroke={TONE.profit} strokeWidth="1.6" />)}<circle cx={x(T(last.day))} cy={y(last.price)} r="5" fill={TONE.profit} stroke="#fff" strokeWidth="2.5" /></>;
        }} />
      <Legend items={[{ name: made ? t.sample.chart : t.price, tone: TONE.profit }, ...(support === null ? [] : [{ name: t.govt, tone: TONE.sold, kind: "dash" as const }]), ...(ahead.length ? [{ name: made ? t.sample.ahead : t.range, tone: TONE.profit, kind: "soft" as const }] : [])]} />
    </>
  );
}
