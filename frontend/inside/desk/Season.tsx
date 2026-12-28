"use client";
/** The five figures, and the one chart they steer. The chosen figure stands on the deep green plate, which slides from one to the next. */
import NumberFlow from "@number-flow/react";
import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { useToday } from "@/grain/app/now";
import { own as mineWords } from "@/lib/i18n/own";
import { useI18n } from "@/lib/i18n";
import { fill, monthShort, rupee, shortDay } from "../words";
import type { Books } from "./data";
import { dates, DAY, short, T, TONE } from "./look";
import { readMeasure, type Measure } from "./measure";
import { Badge, Legend, Lines, Panel, Season, Spark, Tabs, type Event } from "./parts";
import s from "./desk.module.css";

export const Money = ({ value }: { value: number }) => <NumberFlow value={Math.abs(value)} prefix={value < 0 ? "−" : ""} locales="en-IN" format={{ style: "currency", currency: "INR", maximumFractionDigits: 0 }} />;

export function Figures({ b, on, set }: { b: Books; on: Measure; set: (m: Measure) => void }) {
  const { d } = useI18n();
  const t = d.inside.desk.kpi;
  const change = (v: number, good?: boolean) => (v ? <><b data-good={good}>{v > 0 ? "+" : ""}{rupee(v)}</b> {t.month}</> : t.none);
  const tone = (id: Measure, c: string) => (on === id ? "#ffcf5c" : c);
  const cells: { id: Measure; value: number | null; note: ReactNode; side?: ReactNode }[] = [
    { id: "profit", value: b.now, note: change(b.recent.profit, b.recent.profit > 0), side: <Spark values={[0, ...b.profit.map((p) => p.value)]} stairs tone={tone("profit", b.now < 0 ? TONE.loss : TONE.profit)} /> },
    { id: "sold", value: b.sold, note: change(b.recent.sold, true), side: <Spark values={[0, ...b.sales.map((p) => p.value)]} stairs tone={tone("sold", TONE.sold)} /> },
    { id: "spent", value: b.spent, note: change(b.recent.spent), side: <Spark values={[0, ...b.spends.map((p) => p.value)]} stairs tone={tone("spent", TONE.spent)} /> },
    { id: "cash", value: b.unknownCash ? null : b.inHand, note: b.unknownCash ? mineWords.cash.none : fill(t.low, { low: rupee(b.low.value), day: shortDay(b.low.day) }), side: !b.unknownCash && <Spark values={b.cash.map((p) => p.value)} stairs tone={tone("cash", TONE.cash)} /> },
    { id: "loan", value: b.loan?.amount ?? null, note: b.loan ? fill(t.due, { n: b.loan.days, day: shortDay(b.loan.day) }) : t.loanNone, side: b.loan && <Badge tone={b.loan.covered ? "good" : "bad"}>{b.loan.covered ? t.covered : t.short}</Badge> },
  ];
  return (
    <ul className={s.kpis} aria-label={t.show}>
      {cells.map((c, i) => (
        <li key={c.id} style={{ "--i": i } as React.CSSProperties}>
          <button type="button" aria-pressed={on === c.id} disabled={c.value === null} onClick={(e) => { set(c.id); e.currentTarget.parentElement!.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" }); }}>
            {on === c.id && <motion.i className={s.plate} layoutId="plate" transition={{ type: "spring", stiffness: 380, damping: 36 }} />}
            <span className={s.name}>{t[c.id]}</span>
            <span className={s.value}><strong>{c.value === null ? "–" : <Money value={c.value} />}</strong>{c.side}</span>
            <span className={s.note}>{c.note}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export const eventsOf = (b: Books, m: Measure): Event[] => b.events.filter((e) => m === "profit" || (m === "sold") === e.sale).map((e) => ({ x: T(e.day), amount: e.amount, tone: e.sale ? TONE.sold : TONE.spent, plan: e.plan }));

export function SeasonChart({ b, measure }: { b: Books; measure: Measure }) {
  const { d } = useI18n();
  const t = d.inside.desk.chart;
  const w = d.inside.desk.entries;
  const today = useToday();
  const [form, setForm] = useState<"total" | "month">("total");
  const { ahead, tone, now, done, plan, end, note, series, stops, full } = readMeasure(b, measure, today, d);
  const [view, setView] = useState(full);
  const shown = stops.filter((p) => T(p.day) >= view[0] && T(p.day) <= view[1]);
  const monthly = b.months.map((m) => ({ month: m.month, done: measure === "sold" ? m.sales : measure === "spent" ? m.costs : m.sales - m.costs, plan: measure === "sold" ? m.planSales : measure === "spent" ? m.planCosts : m.planSales - m.planCosts }));
  const byMonth = form === "month" && !ahead;
  return (
    <Panel id="money" title={t.titles[measure]!} note={note} className={`${s.w7} ${s.wideOnly}`}
      tools={!ahead && <Tabs name={t.titles[measure]!} on={form} set={setForm} items={(["total", "month"] as const).map((id) => ({ id, label: t.forms[id] }))} />}
      table={byMonth ? { head: [w.date, t.recorded, t.planned], rows: monthly.map((m) => [monthShort(`${m.month}-01`), rupee(m.done), rupee(m.plan)]) } : { head: [w.date, w.what, w.amount], rows: stops.map((p) => [shortDay(p.day), p.what?.join(", ") ?? "", rupee(p.value)]) }}>
      {byMonth ? <Months rows={monthly} tone={tone} /> : (
        <>
          <Lines label={note} series={series} from={view[0]} to={view[1]} ticks={dates(view[0], view[1], shortDay)} format={short} marks={shown.map((p) => T(p.day))} zero height={246} right={18}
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
          {full[1] - full[0] > 60 * DAY && <Season names={{ box: t.window, from: t.from, to: t.to }} events={eventsOf(b, measure)} from={full[0]} to={full[1]} view={view} set={setView} />}
          <Legend items={ahead ? [{ name: t.expected, tone }] : [{ name: t.recorded, tone }, ...(plan.length ? [{ name: t.planned, tone, kind: "dash" as const }] : []), ...(measure === "profit" && b.range ? [{ name: `${t.range} ${rupee(b.range[0])} to ${rupee(b.range[1])}`, tone, kind: "soft" as const }] : [])]} />
        </>
      )}
    </Panel>
  );
}

/** One bar a month in its own lane, planned beside recorded in a paler shade; a month that cost more than it brought hangs below the line. */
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
