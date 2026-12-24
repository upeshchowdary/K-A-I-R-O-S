"use client";
/** The season's profit as a line of light: gold for what has happened, dotted for what is planned. */
import NumberFlow from "@number-flow/react";
import { useMemo, useState } from "react";
import { daysTo, useToday } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { useSeasonBoard } from "../board/data";
import { scrub, useSize } from "../charts/kit";
import { fill, monthShort, rupee, shortDay } from "../words";
import s from "./live.module.css";

export function Profit() {
  const { d } = useI18n();
  const t = d.inside.today;
  const b = useSeasonBoard();
  const today = useToday();
  const [ref, w, h] = useSize();
  const [at, setAt] = useState<number | null>(null);
  const g = useMemo(() => {
    const all = [...b.done, ...b.plan];
    const a = all[0]!.day, z = all.at(-1)!.day, span = daysTo(a, z) || 1;
    const lo = Math.min(0, ...all.map((p) => p.net)), hi = b.range?.[1] ?? Math.max(...all.map((p) => p.net));
    const x = (day: string) => 4 + (daysTo(a, day) / span) * Math.max(1, w - 20);
    const y = (v: number) => 12 + (1 - (v - lo) / (hi - lo)) * Math.max(1, h - 38);
    const now = b.done.at(-1)!;
    const line = b.done.reduce((q, p, i) => (i ? `${q}H${x(p.day)}V${y(p.net)}` : `M${x(p.day)} ${y(0)}V${y(p.net)}`), "") + `H${x(today)}`;
    const plan = b.plan.reduce((q, p) => `${q}H${x(p.day)}V${y(p.net)}`, `M${x(today)} ${y(now.net)}`);
    const months = all.map((p) => p.day.slice(0, 7)).filter((m, i, l) => l.indexOf(m) === i && i > 0).map((m) => `${m}-01`).filter((m) => m > a);
    return { all, x, y, line, area: `${line}V${y(0)}H${x(a)}Z`, plan, now, months };
  }, [b, w, h, today]);
  const p = at === null ? null : g.all[at]!;
  return (
    <section aria-labelledby="profit" className={s.profit}>
      <h2 id="profit" className={s.h}>{t.season}</h2>
      <p className={`loud ${s.figure}`}><NumberFlow value={p?.net ?? b.left} locales="en-IN" format={{ style: "currency", currency: "INR", maximumFractionDigits: 0 }} /></p>
      <p className={s.sub}>{p ? `${shortDay(p.day)}${at! >= b.done.length ? `, ${t.planned}` : ""}. ${p.what.join(", ")}` : b.end ? fill(t.planEnd, { end: rupee(b.end.net) }) : t.soFar}</p>
      <div ref={ref} className={s.plot} role="img" aria-label={`${t.season}, ${rupee(b.left)}`} {...scrub(g.all.length, g.all.map((q) => g.x(q.day)), at, setAt)}>
        {w > 0 && (
          <svg aria-hidden="true">
            <defs><linearGradient id="lg" x1="0" x2="1"><stop offset="0" stopColor="#ff9d5c" /><stop offset=".72" stopColor="#ffc65c" /><stop offset="1" stopColor="#ffe9a8" /></linearGradient><linearGradient id="ag" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ff9d5c" stopOpacity=".34" /><stop offset="1" stopColor="#ffc65c" stopOpacity=".02" /></linearGradient></defs>
            <line x1="0" x2={w} y1={g.y(0)} y2={g.y(0)} className={s.base} />
            {g.months.map((m) => <text key={m} x={g.x(m)} y={h - 3}>{monthShort(m)}</text>)}
            <g className={s.wipe}><path d={g.area} fill="url(#ag)" /><path d={g.line} className={s.halo} /><path d={g.line} className={s.beam} stroke="url(#lg)" /></g>
            <path d={g.plan} className={s.plan} />
            {b.end && b.range && <g className={s.late}><rect x={g.x(b.end.day) - 3} y={g.y(b.range[1])} width="6" height={g.y(b.range[0]) - g.y(b.range[1])} rx="3" fill="#8be3b0" opacity=".35" /><circle cx={g.x(b.end.day)} cy={g.y(b.end.net)} r="4.500" fill="#8be3b0" className={s.mint} /></g>}
            <circle cx={g.x(p?.day ?? today)} cy={g.y(p?.net ?? g.now.net)} r="11" fill="#ffc65c" opacity=".22" /><circle cx={g.x(p?.day ?? today)} cy={g.y(p?.net ?? g.now.net)} r="4.500" fill="#fff" className={s.dot} />
            {p && <line x1={g.x(p.day)} x2={g.x(p.day)} y1="4" y2={h - 20} className={s.cross} />}
          </svg>
        )}
      </div>
      <dl className={s.stats}><div><dt>{t.sold}</dt><dd>{rupee(b.sold)}</dd></div><div><dt>{t.spent}</dt><dd>{rupee(b.spent)}</dd></div>{b.loan && <div><dt>{fill(t.loan, { day: shortDay(b.loan.day) })}</dt><dd>{rupee(b.loan.amount)}</dd></div>}</dl>
    </section>
  );
}
