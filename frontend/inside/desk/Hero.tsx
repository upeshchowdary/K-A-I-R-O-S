"use client";
/** The phone's opening card. One figure, very large, on the deep green plate. Draw a finger along its line and the figure becomes that day's. */
import { useState } from "react";
import { useToday } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { fill, rupee, shortDay } from "../words";
import type { Books } from "./data";
import { dates, DAY, short, T } from "./look";
import { readMeasure, type Measure } from "./measure";
import { Lines, Tabs } from "./parts";
import { Money } from "./Season";
import s from "./desk.module.css";

type Range = "all" | "d90" | "d30";
const LIGHT = "#d6f3e1", GOLD = "#ffcf5c";

export function Hero({ b, measure }: { b: Books; measure: Measure }) {
  const { d } = useI18n();
  const t = d.inside.desk;
  const today = useToday();
  const [range, setRange] = useState<Range>("all");
  const [held, setHeld] = useState<number | null>(null);
  const { ahead, now, note, end, series, stops, full, done } = readMeasure(b, measure, today, d);
  const from = ahead || range === "all" ? full[0] : Math.max(full[0], full[1] - (range === "d90" ? 90 : 30) * DAY);
  const shown = stops.filter((p) => T(p.day) >= from);
  const stop = held === null ? null : shown[held] ?? null;
  const recent = measure === "profit" ? b.recent.profit : measure === "sold" ? b.recent.sold : measure === "spent" ? b.recent.spent : 0;
  const line = series.map((q) => ({ ...q, tone: q.dash ? GOLD : LIGHT, under: "#ff9d7a" }));
  return (
    <section className={s.hero} aria-labelledby="hero">
      <div className={s.heroTop}>
        <h2 id="hero">{stop ? fill(t.chart.held, { day: shortDay(stop.day), what: stop.plan ? t.chart.planned.toLowerCase() : t.chart.recorded.toLowerCase() }) : t.kpi[measure]}</h2>
        {!stop && recent !== 0 && <span className={s.chip}>{recent > 0 ? "+" : ""}{rupee(recent)} {t.kpi.month}</span>}
      </div>
      <strong className={s.huge}><Money value={stop ? stop.value : now} /></strong>
      <p className={s.heroNote}>{stop ? stop.what?.join(", ") || t.kpi.cash : note}</p>
      <Lines key={measure} bare label={note} series={line} from={from} to={full[1]} ticks={dates(from, full[1], shortDay)} format={short} marks={shown.map((p) => T(p.day))} zero height={188} right={8}
        onAt={(i) => { setHeld(i); if (i !== null) navigator.vibrate?.(4); }}
        extra={({ x, y }) => { if (held !== null) return null; const p = ahead ? (measure === "loan" ? done.find((q) => q.day === b.loan?.day) : b.low) : { day: today, value: now }; return <>{end && <circle cx={x(T(end.day))} cy={y(end.value)} r="5" fill="var(--deep)" stroke={GOLD} strokeWidth="2.500" />}{p && <><circle cx={x(T(p.day))} cy={y(p.value)} r="11" fill={GOLD} opacity=".22" className={s.beat} /><circle cx={x(T(p.day))} cy={y(p.value)} r="5.500" fill={GOLD} stroke="var(--deep)" strokeWidth="2.500" /></>}</>; }} />
      {!ahead && full[1] - full[0] > 60 * DAY && <Tabs onDark name={t.chart.window} on={range} set={setRange} items={(["all", "d90", "d30"] as const).map((id) => ({ id, label: t.chart.ranges[id] }))} />}
    </section>
  );
}
