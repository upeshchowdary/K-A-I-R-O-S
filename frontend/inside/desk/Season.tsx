"use client";
/** The five figures, and the one chart they steer. */
import NumberFlow from "@number-flow/react";
import { useState, type ReactNode } from "react";
import { useToday } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { fill, monthShort, rupee, shortDay } from "../words";
import type { Books, Point } from "./data";
import { dates, DAY, short, T, TONE } from "./look";
import { Badge, Brush, Legend, Lines, Panel, Spark, Tabs, type Series } from "./parts";
import s from "./desk.module.css";

export type Measure = "profit" | "sold" | "spent" | "cash" | "loan";
const Money = ({ value }: { value: number }) => <NumberFlow value={Math.abs(value)} prefix={value < 0 ? "−" : ""} locales="en-IN" format={{ style: "currency", currency: "INR", maximumFractionDigits: 0 }} />;

export function Figures({ b, on, set }: { b: Books; on: Measure; set: (m: Measure) => void }) {
  const { d } = useI18n();
  const t = d.inside.desk.kpi;
  const change = (v: number, good?: boolean) => (v ? <><b data-good={good}>{v > 0 ? "+" : ""}{rupee(v)}</b> {t.month}</> : t.none);
  const cells: { id: Measure; value: number | null; note: ReactNode; side?: ReactNode }[] = [
    { id: "profit", value: b.now, note: change(b.recent.profit, b.recent.profit > 0), side: <Spark values={[0, ...b.profit.map((p) => p.value)]} stairs tone={b.now < 0 ? TONE.loss : TONE.profit} /> },
    { id: "sold", value: b.sold, note: change(b.recent.sold, true), side: <Spark values={[0, ...b.sales.map((p) => p.value)]} stairs tone={TONE.sold} /> },
    { id: "spent", value: b.spent, note: change(b.recent.spent), side: <Spark values={[0, ...b.spends.map((p) => p.value)]} stairs tone={TONE.spent} /> },
    { id: "cash", value: b.inHand, note: fill(t.low, { low: rupee(b.low.value), day: shortDay(b.low.day) }), side: <Spark values={b.cash.map((p) => p.value)} stairs tone={TONE.cash} /> },
    { id: "loan", value: b.loan?.amount ?? null, note: b.loan ? fill(t.due, { n: b.loan.days, day: shortDay(b.loan.day) }) : t.loanNone, side: b.loan && <Badge tone={b.loan.covered ? "good" : "bad"}>{b.loan.covered ? t.covered : t.short}</Badge> },
  ];
  return (
    <ul className={s.kpis} aria-label={t.show}>
      {cells.map((c) => <li key={c.id}><button type="button" aria-pressed={on === c.id} disabled={c.value === null} onClick={() => set(c.id)}><span className={s.name}>{t[c.id]}</span><span className={s.value}><strong>{c.value === null ? "–" : <Money value={c.value} />}</strong>{c.side}</span><span className={s.note}>{c.note}</span></button></li>)}
    </ul>
  );
}

export function SeasonChart({ b, measure }: { b: Books; measure: Measure }) {
  const { d } = useI18n();
  const t = d.inside.desk.chart;
  const w = d.inside.desk.entries;
  const today = useToday();
  const [form, setForm] = useState<"total" | "month">("total");
  const ahead = measure === "cash" || measure === "loan";
  const tone = measure === "profit" ? (b.now < 0 ? TONE.loss : TONE.profit) : ahead ? TONE.cash : TONE[measure];
  const [done, plan, now] = (measure === "sold" ? [b.sales, b.salesAhead, b.sold] : measure === "spent" ? [b.spends, b.spendsAhead, b.spent] : ahead ? [b.cash, [], b.inHand] : [b.profit, b.planned, b.now]) as [Point[], Point[], number];
  const end = plan.at(-1);

  const lay = () => {
    if (ahead) {
      const pts = done.map((p) => ({ x: T(p.day), y: p.value }));
      pts.push({ x: pts.at(-1)!.x + 4 * DAY, y: pts.at(-1)!.y }); // room to see where the last payment leaves the farm
      return { series: [{ id: "cash", tone, stairs: true, area: true, points: pts }] as Series[], stops: done.map((p) => ({ ...p, plan: p.day > today })), full: [pts[0]!.x, pts.at(-1)!.x] as [number, number], whole: pts };
    }
    const first = b.entries.at(-1)?.day ?? today;
    const past = [{ x: T(first), y: 0 }, ...done.map((p) => ({ x: T(p.day), y: p.value })), { x: T(today), y: now }];
    const next = plan.length ? [{ x: T(today), y: now }, ...plan.map((p) => ({ x: T(p.day), y: p.value }))] : [];
    const last = Math.max(T(today), T(b.planned.at(-1)?.day ?? today));
    return { series: [{ id: `${measure}-done`, tone, stairs: true, area: true, under: TONE.loss, points: past }, ...(next.length ? [{ id: `${measure}-plan`, tone, stairs: true, dash: true, points: next }] : [])] as Series[], stops: [...done.map((p) => ({ ...p, plan: false })), ...plan.map((p) => ({ ...p, plan: true }))], full: [T(`${first.slice(0, 7)}-01`), last] as [number, number], whole: [...past, ...next] };
  };
  const { series, stops, full, whole } = lay();
  const [view, setView] = useState(full);
  const shown = stops.filter((p) => T(p.day) >= view[0] && T(p.day) <= view[1]);

  const part = b.parts.toSorted((x, y) => y.spent - x.spent)[0];
  const note = !b.entries.length && !ahead ? t.zero
    : measure === "profit" ? (b.since && end ? fill(t.profit, { since: shortDay(b.since), end: rupee(end.value) }) : fill(t.profitOnly, { now: rupee(b.now) }))
    : measure === "sold" ? (b.sold ? fill(b.planSold ? t.sold : t.soldOnly, { q: b.quintal, avg: rupee(b.sold / b.quintal), more: rupee(b.planSold) }) : t.zero)
    : measure === "spent" ? fill(b.planSpent && part ? t.spent : t.spentOnly, { now: rupee(b.spent), part: part ? d.inside.desk.costs.parts[part.id]! : "", n: part ? Math.round((part.spent / b.spent) * 100) : 0, more: rupee(b.planSpent) })
    : measure === "loan" && b.loan ? fill(b.loan.covered ? t.loan : t.loanNo, { have: rupee(b.loan.have), need: rupee(b.loan.amount), day: shortDay(b.loan.day) })
    : fill(t.cash, { low: rupee(b.low.value), day: shortDay(b.low.day) });
  const monthly = b.months.map((m) => ({ month: m.month, done: measure === "sold" ? m.sales : measure === "spent" ? m.costs : m.sales - m.costs, plan: measure === "sold" ? m.planSales : measure === "spent" ? m.planCosts : m.planSales - m.planCosts }));
  const byMonth = form === "month" && !ahead;
  return (
    <Panel id="money" title={t.titles[measure]!} note={note} className={s.w8}
      tools={!ahead && <Tabs name={t.titles[measure]!} on={form} set={setForm} items={(["total", "month"] as const).map((id) => ({ id, label: t.forms[id] }))} />}
      table={byMonth ? { head: [w.date, t.recorded, t.planned], rows: monthly.map((m) => [monthShort(`${m.month}-01`), rupee(m.done), rupee(m.plan)]) } : { head: [w.date, w.what, w.amount], rows: stops.map((p) => [shortDay(p.day), p.what?.join(", ") ?? "", rupee(p.value)]) }}>
      {byMonth ? <Months rows={monthly} tone={tone} /> : (
        <>
          <Lines label={note} series={series} from={view[0]} to={view[1]} ticks={dates(view[0], view[1], shortDay)} format={short} marks={shown.map((p) => T(p.day))} zero height={236} right={18}
            tip={(i) => { const p = shown[i]!; return <><strong>{rupee(p.value)}</strong><p>{shortDay(p.day)}{p.plan ? `, ${t.planned.toLowerCase()}` : ""}</p>{!!p.what?.length && <p>{p.what.join(", ")}</p>}</>; }}
            extra={({ x, y, left }) => {
              const inView = (day: string) => T(day) >= view[0] && T(day) <= view[1];
              const dot = (day: string, v: number, fillWith: string, ring: string) => inView(day) && <circle cx={x(T(day))} cy={y(v)} r="4.500" fill={fillWith} stroke={ring} strokeWidth="2" />;
              const say = (day: string, v: number, text: string, up: number) => { if (!inView(day)) return null; const px = x(T(day)); return <text x={px - 10 < left + 90 ? px + 10 : px - 10} y={y(v) + up} textAnchor={px - 10 < left + 90 ? "start" : "end"} className={s.say}>{text}</text>; };
              if (ahead) { const paid = b.loan && done.find((p) => p.day === b.loan!.day); return measure === "loan" && paid ? <>{dot(paid.day, paid.value, TONE.loss, "#fff")}{say(paid.day, paid.value, `${t.loanMark}, ${rupee(paid.value)}`, 20)}</> : <>{dot(b.low.day, b.low.value, TONE.loss, "#fff")}{say(b.low.day, b.low.value, `${t.lowMark} ${rupee(b.low.value)}`, -26)}</>; }
              // when the plan ends close above today, today's figure goes under the line so the two never touch
              const close = !!end && end.value > now && y(now) - y(end.value) < 46;
              return <>
                {measure === "profit" && b.range && end && inView(end.day) && <rect x={x(T(end.day)) - 4} width="8" y={y(b.range[1])} height={y(b.range[0]) - y(b.range[1])} rx="4" fill={tone} opacity=".2" />}
                {end && dot(end.day, end.value, "#fff", tone)}{end && say(end.day, end.value, rupee(end.value), close ? -10 : 18)}
                {b.entries.length > 0 && dot(today, now, tone, "#fff")}{b.entries.length > 0 && say(today, now, rupee(now), close ? 20 : -9)}
              </>;
            }} />
          {full[1] - full[0] > 60 * DAY && <Brush names={{ box: t.window, from: t.from, to: t.to }} points={whole} tone={tone} from={full[0]} to={full[1]} view={view} set={setView} />}
          <Legend items={ahead ? [{ name: t.expected, tone }] : [{ name: t.recorded, tone }, ...(plan.length ? [{ name: t.planned, tone, kind: "dash" as const }] : []), ...(measure === "profit" && b.range ? [{ name: `${t.range} ${rupee(b.range[0])} to ${rupee(b.range[1])}`, tone, kind: "soft" as const }] : [])]} />
        </>
      )}
    </Panel>
  );
}

/** One bar a month, planned beside recorded in a paler shade; a month that cost more than it brought hangs below the line. */
function Months({ rows, tone }: { rows: { month: string; done: number; plan: number }[]; tone: string }) {
  const { d } = useI18n();
  const t = d.inside.desk.chart;
  const [on, setOn] = useState<number | null>(null);
  const hi = Math.max(1, ...rows.flatMap((m) => [m.done, m.plan])), lo = Math.min(0, ...rows.flatMap((m) => [m.done, m.plan]));
  const at = (v: number) => (v / (hi - lo)) * 100;
  const bar = (v: number, plan: boolean, i: number) => v !== 0 && <i data-plan={plan || undefined} data-down={v < 0 || undefined} style={{ height: `${Math.abs(at(v))}%`, bottom: `${v < 0 ? at(v) - at(lo) : -at(lo)}%`, background: v < 0 ? TONE.loss : tone, "--i": i } as React.CSSProperties} />;
  return (
    <>
      <div className={s.months} onPointerLeave={() => setOn(null)}>
        {rows.map((m, i) => (
          <button key={m.month} type="button" data-on={on === i || undefined} onPointerEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} aria-label={`${monthShort(`${m.month}-01`)}: ${t.recorded} ${rupee(m.done)}, ${t.planned} ${rupee(m.plan)}`}>
            <span data-two={(m.done !== 0 && m.plan !== 0) || undefined}><u style={{ bottom: `${-at(lo)}%` }} />{bar(m.done, false, i)}{bar(m.plan, true, i)}</span>
            <small>{monthShort(`${m.month}-01`)}</small><strong>{m.done ? short(m.done) : m.plan ? short(m.plan) : "₹0"}</strong>
          </button>
        ))}
      </div>
      <Legend items={[{ name: on === null ? t.recorded : `${t.recorded} ${rupee(rows[on]!.done)}`, tone, kind: "box" }, { name: on === null ? t.planned : `${t.planned} ${rupee(rows[on]!.plan)}`, tone: `color-mix(in srgb, ${tone} 38%, #fff)`, kind: "box" }]} />
    </>
  );
}
