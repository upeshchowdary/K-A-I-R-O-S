"use client";
/** Is this season making money? What has happened as a solid line, what is planned as a dashed one, and how far the harvest could move it. */
import { useMemo, useState } from "react";
import { daysTo, useToday } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { ChartCard, Key, scrub, steps, Tip, useSize } from "../charts/kit";
import c from "../charts/charts.module.css";
import { fill, monthShort, rupee, shortDay } from "../words";
import { useSeasonBoard } from "./data";
import s from "./board.module.css";

const GREEN = "var(--green)";
export function SeasonChart({ className }: { className?: string }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const b = useSeasonBoard();
  const today = useToday();
  const [ref, w, h] = useSize();
  const [at, setAt] = useState<number | null>(null);
  const wide = w > 560;
  const pad = { l: 62, r: wide ? 118 : 14, t: 22, b: 26 };
  const g = useMemo(() => {
    const all = [...b.done, ...b.plan];
    const first = `${all[0]!.day.slice(0, 7)}-01`;
    const last = all.at(-1)!.day;
    const span = daysTo(first, last) || 1;
    const ys = steps(Math.min(0, ...all.map((p) => p.net)), Math.max(...all.map((p) => p.net), b.range?.[1] ?? 0), 4);
    const x = (day: string) => pad.l + (daysTo(first, day) / span) * Math.max(1, w - pad.l - pad.r);
    const y = (v: number) => pad.t + (1 - (v - ys[0]!) / (ys.at(-1)! - ys[0]!)) * (h - pad.t - pad.b);
    // money moves on a day and then rests, so the line is stairs, never a slope
    const stairs = (p: { day: string; net: number }[], from?: { day: string; net: number }) => p.reduce((a, q, i) => (i || from ? `${a}H${x(q.day)}V${y(q.net)}` : `M${x(q.day)} ${y(0)}V${y(q.net)}`), from ? `M${x(from.day)} ${y(from.net)}` : "");
    const now = b.done.at(-1)!;
    const months: string[] = [];
    for (let m = new Date(first + "T00:00:00Z"); m.toISOString().slice(0, 10) <= last; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))) months.push(m.toISOString().slice(0, 10));
    const line = stairs(b.done) + `H${x(today)}`;
    return { all, ys, x, y, line, area: `${line}V${y(0)}H${x(b.done[0]!.day)}Z`, plan: b.plan.length ? stairs(b.plan, { day: today, net: now.net }) : "", months, now };
  }, [b, w, h, today, pad.l, pad.r, pad.t, pad.b]);
  const p = at === null ? null : g.all[at]!;
  const label = (v: number) => (v === 0 ? "0" : `${v < 0 ? "−" : ""}₹${Math.abs(v) >= 100000 ? `${(Math.abs(v) / 100000).toLocaleString("en-IN", { maximumFractionDigits: 1 })} lakh` : new Intl.NumberFormat("en-IN").format(Math.abs(v))}`);
  return (
    <ChartCard id="season" className={className} title={t.season} note={b.end && <>{fill(t.seasonNote, { left: rupee(b.left) })} <strong>{fill(t.seasonEnd, { end: rupee(b.end.net) })}</strong></>}
      table={{ head: [t.colDay, t.colWhat, t.colLeft], rows: g.all.map((q, i) => [shortDay(q.day), q.what.join(", ") + (i >= b.done.length ? ` (${t.planned})` : ""), rupee(q.net)]) }}>
      <div ref={ref} className={c.plot} role="img" aria-label={`${t.season}. ${fill(t.seasonNote, { left: rupee(b.left) })}`} style={{ minHeight: "17rem" }} {...scrub(g.all.length, g.all.map((q) => g.x(q.day)), at, setAt)}>
        {w > 0 && (
          <svg aria-hidden="true">
            {g.ys.map((v) => <g key={v}><line className={v === 0 ? c.zero : c.grid} x1={pad.l} x2={w - pad.r} y1={g.y(v)} y2={g.y(v)} /><text x={pad.l - 10} y={g.y(v) + 4} textAnchor="end">{label(v)}</text></g>)}
            {g.months.map((m) => <text key={m} x={g.x(m)} y={h - 4}>{monthShort(m)}</text>)}
            {b.range && b.end && <rect className={c.late} x={g.x(b.end.day) - 1} width={7} y={g.y(b.range[1])} height={g.y(b.range[0]) - g.y(b.range[1])} rx={3.5} fill={GREEN} opacity={0.22} />}
            <g className={c.wipe}><path d={g.area} fill={GREEN} opacity={0.1} /><path d={g.line} className={c.line} stroke={GREEN} /></g>
            <path d={g.plan} className={`${c.line} ${c.late}`} stroke={GREEN} strokeDasharray="1 6" />
            <circle cx={g.x(today)} cy={g.y(g.now.net)} r={5} fill={GREEN} stroke="#fff" strokeWidth={2} />
            <text data-strong x={g.x(g.now.day) - 12} y={g.y(g.now.net) + 5} textAnchor="end">{t.now}, {rupee(g.now.net)}</text>
            {b.end && wide && <g className={c.late}><circle cx={g.x(b.end.day) + 2.5} cy={g.y(b.end.net)} r={5} fill="#fff" stroke={GREEN} strokeWidth={2} /><text data-strong x={g.x(b.end.day) + 16} y={g.y(b.end.net) + 1}>{rupee(b.end.net)}</text><text x={g.x(b.end.day) + 16} y={g.y(b.end.net) + 18}>{t.ifSold}</text></g>}
            {p && <><line className={c.cross} x1={g.x(p.day)} x2={g.x(p.day)} y1={pad.t} y2={h - pad.b} /><circle cx={g.x(p.day)} cy={g.y(p.net)} r={5} fill={GREEN} stroke="#fff" strokeWidth={2} /></>}
          </svg>
        )}
        {p && <Tip x={g.x(p.day)} y={Math.max(0, g.y(p.net) - 96)} width={w}><strong>{rupee(p.net)}</strong><p>{shortDay(p.day)}{at! >= b.done.length ? `, ${t.planned}` : ""}</p><p>{p.what.join(", ")}</p></Tip>}
      </div>
      <div className={c.keys}><Key tone={GREEN}>{t.keyDone}</Key><Key kind="dash" tone={GREEN}>{t.keyPlan}</Key>{b.range && <Key kind="bar" tone="color-mix(in srgb, var(--green) 24%, #fff)">{fill(t.keyRange, { lo: rupee(b.range[0]), hi: rupee(b.range[1]) })}</Key>}</div>
      <dl className={s.stats}>
        <div><dt>{t.sold}</dt><dd>{rupee(b.sold)}</dd></div><div><dt>{t.spent}</dt><dd>{rupee(b.spent)}</dd></div>
        {b.loan && <div><dt>{fill(t.loan, { day: shortDay(b.loan.day) })}</dt><dd>{rupee(b.loan.amount)}</dd></div>}
      </dl>
    </ChartCard>
  );
}
