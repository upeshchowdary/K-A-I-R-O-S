"use client";
/** Yard prices, and the two days of weather that decide spraying. */
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { useState } from "react";
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { useYardPrices } from "../board/data";
import { clock, dayTag, fill, rupee, shortDay } from "../words";
import { useHours } from "./data";
import { HOUR, T, TONE } from "./look";
import { Lines, Panel, Tabs } from "./parts";
import s from "./desk.module.css";

const YARD: Record<string, string> = { "mkt-guntur": TONE.profit, "mkt-tenali": TONE.sold, "mkt-bapatla": TONE.spent, "mkt-ponnur": TONE.yard4 };
const inr = (v: number) => `₹${new Intl.NumberFormat("en-IN").format(v)}`;
export function Prices() {
  const { d } = useI18n();
  const t = d.inside.desk.prices, t2 = d.inside.desk.prices2;
  const yards = useYardPrices();
  const [off, setOff] = useState<string[]>([]);
  const [span, setSpan] = useState<"short" | "long">("long");
  const all = yards[0]!.days;
  const from = span === "long" ? 0 : Math.max(0, all.length - 15);
  const days = all.slice(from);
  const shown = yards.filter((y) => !off.includes(y.id));
  const latest = (y: (typeof yards)[number], back = 0) => y.days.slice(0, y.days.length - back).findLast((p) => p.price)?.price ?? 0;
  const top = yards[0]!, last = yards.at(-1)!;
  return (
    <Panel id="prices" title={t.title} note={fill(t.lead, { yard: top.name, price: rupee(latest(top)), by: rupee(latest(top) - latest(last)), last: last.name })} className={s.w6}
      tools={<Tabs name={t.title} on={span} set={setSpan} items={(["short", "long"] as const).map((id) => ({ id, label: t2.spans[id] }))} />}
      table={{ head: [d.inside.desk.entries.date, ...yards.map((y) => y.name)], rows: days.map((p, i) => [shortDay(p.day), ...yards.map((y) => { const v = y.days[from + i]!.price; return v ? rupee(v) : t.closed; })]).reverse() }}>
      <Lines label={t.title} height={196} right={12} series={shown.map((y) => ({ id: `${y.id}-${span}`, tone: YARD[y.id] ?? TONE.grey, points: y.days.slice(from).map((p) => ({ x: T(p.day), y: p.price })) }))} from={T(days[0]!.day)} to={T(days.at(-1)!.day)} ticks={[0, 0.25, 0.5, 0.75, 1].map((f) => days[Math.round(f * (days.length - 1))]!.day).map((x) => ({ at: T(x), text: shortDay(x) }))} format={inr} marks={days.map((p) => T(p.day))}
        tip={(i) => <><p>{shortDay(days[i]!.day)}</p><dl>{[...shown].sort((a, b) => (b.days[from + i]!.price ?? 0) - (a.days[from + i]!.price ?? 0)).map((y) => <div key={y.id} style={{ display: "contents" }}><i style={{ "--tone": YARD[y.id] } as React.CSSProperties} /><dt>{y.name}</dt><dd>{y.days[from + i]!.price ? rupee(y.days[from + i]!.price!) : t.closed}</dd></div>)}</dl></>} />
      <ul className={s.yards}>{yards.map((y) => { const by = latest(y) - latest(y, 7); return <li key={y.id}><button type="button" aria-pressed={!off.includes(y.id)} onClick={() => setOff((o) => (o.includes(y.id) ? o.filter((x) => x !== y.id) : o.length < yards.length - 1 ? [...o, y.id] : o))}><i style={{ background: YARD[y.id] }} /><span>{y.name}</span><strong>{rupee(latest(y))}</strong><small data-by={Math.sign(by)}>{by > 0 ? <ArrowUpRight size={14} /> : by < 0 ? <ArrowDownRight size={14} /> : <Minus size={14} />}{by ? `${rupee(Math.abs(by))} ${t2.week}` : t2.same}</small></button></li>; })}</ul>
      <p className={s.src}>{d.inside.desk.sample}, {t.days}</p>
    </Panel>
  );
}

export function Air() {
  const { d } = useI18n();
  const t = d.inside.desk.weather;
  const { hours, window: good, status, reload } = useHours();
  const now = useNow().getTime();
  const at = (x: string) => Date.parse(x + ":00+05:30");
  const day = (ms: number) => { const w = dayTag(ms, now); return /^To/.test(w) ? w.toLowerCase() : w; };
  if (hours.length < 4) return <Panel id="air" title={t.title} className={s.w4}>{status !== "error" ? <div className={s.ghost} role="status"><span className="sr">{t.wait}</span></div> : <div className={s.wait}><p>{t.fail}</p><button type="button" className={s.button} onClick={reload}>{t.again}</button></div>}</Panel>;
  const note = good ? fill(t.lead, { from: `${day(at(good.start))}, ${clock(at(good.start))}`, to: clock(at(good.end)) }) : t.none;
  const strongest = Math.max(20, ...hours.map((h) => h.wind ?? 0));
  const lines = [{ name: t.spray, cell: (h: (typeof hours)[number]) => (h.ok ? TONE.profit : "#e9edeb"), see: 1 }, { name: t.wind, cell: () => TONE.sold as string, see: (h: (typeof hours)[number]) => 0.08 + 0.92 * ((h.wind ?? 0) / strongest) }, { name: t.rain, cell: () => TONE.sold as string, see: (h: (typeof hours)[number]) => 0.06 + 0.94 * ((h.rain ?? 0) / 100) }];
  return (
    <Panel id="air" title={t.title} note={note} className={s.w4} table={{ head: [d.inside.desk.entries.date, t.temp, t.wind, t.rain], rows: hours.map((h) => [`${dayTag(h.t, now)}, ${clock(h.t)}`, h.temp === null ? "–" : `${Math.round(h.temp)}°`, h.wind === null ? "–" : `${Math.round(h.wind)} km/h`, h.rain === null ? "–" : `${h.rain}%`]) }}>
      <Lines label={note} height={236} right={10} foot={66} series={[{ id: "temp", tone: TONE.spent, area: true, points: hours.map((h) => ({ x: h.t, y: h.temp })) }]} from={hours[0]!.t} to={hours.at(-1)!.t} ticks={hours.filter((h) => new Date(h.t + 5.5 * HOUR).getUTCHours() % 12 === 6).map((h) => ({ at: h.t, text: clock(h.t) }))} format={(v) => `${v}°`} marks={hours.map((h) => h.t)}
        tip={(i) => { const h = hours[i]!; return <><strong>{h.temp === null ? "–" : `${Math.round(h.temp)}°`}</strong><p>{dayTag(h.t, now)}, {clock(h.t)}</p><p>{t.wind} {Math.round(h.wind ?? 0)} km/h, {h.rain ?? 0}% {t.rainChance}</p>{h.ok && <p>{t.good}</p>}</>; }}
        extra={({ x, h, left }) => { const w = Math.max(1, (x(hours[1]!.t) - x(hours[0]!.t)) - 1); return <>{lines.map((r, k) => <g key={r.name}><text x={left - 9} y={h - 50 + k * 21} textAnchor="end">{r.name}</text>{hours.map((q) => <rect key={q.t} x={x(q.t) - w / 2} y={h - 61 + k * 21} width={w} height="15" rx="1.500" fill={r.cell(q)} opacity={typeof r.see === "number" ? r.see : r.see(q)} />)}</g>)}</>; }} />
      <p className={s.src}>{t.source}</p>
    </Panel>
  );
}
