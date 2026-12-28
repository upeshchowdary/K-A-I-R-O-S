"use client";
/** Ten days of weather for the harvest, and four leaves to hold against the crop. */
import { ArrowRight, Camera, CloudDrizzle, CloudRain, Sun } from "lucide-react";
import Link from "@/inside/Link";
import { useI18n } from "@/lib/i18n";
import { fill, shortDay } from "../words";
import { useDaysAhead, useHours } from "./data";
import { TONE } from "./look";
import { Panel } from "./parts";
import s from "./ahead.module.css";
import d2 from "./desk.module.css";

const week = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
export function Days({ ripe }: { ripe: string | null }) {
  const { d } = useI18n();
  const t = d.inside.stage.days, b = d.inside.stage.brief, w = d.inside.desk.weather;
  const { days, dry, rain, lastDry } = useDaysAhead();
  const { status, reload } = useHours();
  if (!days.length) return <Panel id="days" title={t.title} className={d2.w8}>{status === "error" ? <div className={d2.wait}><p>{w.fail}</p><button type="button" className={d2.button} onClick={reload}>{w.again}</button></div> : <div className={d2.ghost} role="status"><span className="sr">{w.wait}</span></div>}</Panel>;
  const all = days.flatMap((x) => [x.max ?? NaN, x.min ?? NaN]).filter(Number.isFinite), hi = Math.max(...all), lo = Math.min(...all);
  const y = (v: number) => (1 - (v - lo) / (hi - lo || 1)) * 100;
  const wettest = Math.max(10, ...days.map((x) => x.mm));
  const note = `${!rain ? fill(b.dryAll, { n: days.length }) : dry === 0 ? `${b.rains[rain.wet!]!.charAt(0).toUpperCase()}${b.rains[rain.wet!]!.slice(1)} ${t.today.toLowerCase()}` : dry === 1 ? fill(b.dryToday, { rain: b.rains[rain.wet!] }) : fill(b.dry, { day: shortDay(lastDry!), rain: b.rains[rain.wet!] })}. ${ripe ? fill(rain ? (dry > 2 ? t.harvest : "") : t.harvestAll, { name: / field$/.test(ripe) ? ripe.charAt(0).toLowerCase() + ripe.slice(1) : ripe }) : ""}`;
  return (
    <Panel id="days" title={t.title} note={note} className={d2.w8} table={{ head: [d.inside.desk.entries.date, t.high, t.low, t.rain], rows: days.map((x) => [shortDay(x.day), x.max == null ? "–" : `${Math.round(x.max)}°`, x.min == null ? "–" : `${Math.round(x.min)}°`, fill(t.mm, { n: x.mm })]) }}>
      <div className={s.days} tabIndex={0} role="group" aria-label={t.title}><div className={s.sheet} style={{ "--n": days.length } as React.CSSProperties}>
        {dry > 1 && <span className={s.dry} style={{ width: `calc(100% / ${days.length} * ${dry})` }}><b>{t.band}</b></span>}
        <ol>{days.map((x, i) => { const Sky = !x.wet ? Sun : x.wet === "drops" ? CloudDrizzle : CloudRain; return (
          <li key={x.day} data-wet={x.wet ? "" : undefined} style={{ "--i": i } as React.CSSProperties}>
            <strong>{i === 0 ? t.today : week(x.day)}</strong><small>{shortDay(x.day)}</small>
            <Sky size={24} strokeWidth={1.7} aria-label={x.wet ? b.rains[x.wet] : t.dry} role="img" />
            <span className={s.heat} aria-hidden="true">{x.max != null && x.min != null && <i style={{ top: `${y(x.max)}%`, bottom: `${100 - y(x.min)}%` }}><b>{Math.round(x.max)}°</b><em>{Math.round(x.min)}°</em></i>}</span>
            <span className={s.fall} aria-hidden="true">{Array.from({ length: Math.min(8, Math.ceil((x.mm / wettest) * 8)) }, (_, k) => <i key={k} style={{ background: TONE.sold }} />)}</span>
            <small className={s.mm}>{x.wet ? fill(t.mm, { n: x.mm }) : t.dry}</small>
          </li>); })}</ol>
      </div></div>
    </Panel>
  );
}

const BLADE = "M4 34C40 8 118 2 236 20C150 44 62 52 4 34Z";
/** One rice leaf, drawn; the marks are what the eye should look for. */
function Leaf({ id }: { id: string }) {
  const sick = id === "blight" || id === "sheath";
  return (
    <svg viewBox="0 0 240 54" aria-hidden="true">
      <defs><linearGradient id={`leaf-${id}`} x1="0" x2="1"><stop offset="0" stopColor="#3f9a5e" /><stop offset=".6" stopColor="#5fb277" /><stop offset="1" stopColor={id === "blight" ? "#d9c26a" : "#7cc48d"} /></linearGradient><clipPath id={`cut-${id}`}><path d={BLADE} /></clipPath></defs>
      <path d={BLADE} fill={`url(#leaf-${id})`} />
      <g clipPath={`url(#cut-${id})`}>
        {[-15, -10, -5, 5, 10, 15].map((k) => <path key={k} d={`M4 34C60 ${22 + k} 140 ${19 + k} 236 20`} fill="none" stroke="#fff" strokeOpacity=".22" strokeWidth=".9" />)}
        {id === "blast" && [[56, 27, -14], [92, 20, -6], [118, 33, -4], [152, 19, 2], [178, 27, 3]].map(([x, y, r]) => <g key={x} transform={`translate(${x} ${y}) rotate(${r})`}><path d="M-13 0Q0 -8.500 13 0Q0 8.500 -13 0Z" fill="#8a4a1d" /><path d="M-8.500 0Q0 -5 8.500 0Q0 5 -8.500 0Z" fill="#d9d5cb" /></g>)}
        {id === "brown" && [[40, 30], [58, 22], [70, 34], [86, 25], [101, 18], [110, 35], [127, 26], [143, 16], [150, 31], [168, 22], [184, 28], [199, 19]].map(([x, y], i) => <g key={x}><circle cx={x} cy={y} r={4.6 - (i % 3) * 0.6} fill="#6e3514" /><circle cx={x} cy={y} r={2 - (i % 3) * 0.3} fill="#b88a5c" /></g>)}
        {id === "blight" && <><path d="M240 0H60C80 10 92 5 108 11C126 17 140 9 158 14C180 20 196 13 240 20Z" fill="#e6cd78" /><path d="M240 60H84C100 44 118 47 134 41C152 35 168 40 186 33C204 28 220 27 240 20Z" fill="#dcbd62" /></>}
        {id === "sheath" && [[52, 30, 21, 11], [103, 24, 24, 12], [158, 25, 22, 10]].map(([x, y, a, b]) => <g key={x}><ellipse cx={x} cy={y} rx={a} ry={b} fill="#7a4a22" /><ellipse cx={x} cy={y} rx={a! - 3.5} ry={b! - 3} fill="#d8d3bd" /><ellipse cx={x! + 3} cy={y} rx={a! - 11} ry={b! - 6} fill="#c3bda1" /></g>)}
      </g>
      <path d="M4 34C60 22 140 19 236 20" fill="none" stroke={sick ? "#f3f0d8" : "#dff2e2"} strokeWidth="1.500" />
    </svg>
  );
}
export function Look() {
  const { d } = useI18n();
  const t = d.inside.stage.look;
  return (
    <Panel id="look" title={t.title} note={t.note} className={s.look}>
      <ul className={s.leaves}>{t.signs.map((x) => <li key={x.id}><Leaf id={x.id} /><strong>{x.name}</strong><small>{x.see}</small></li>)}</ul>
      <Link href="/app/eye" className={s.photo}><Camera size={19} aria-hidden="true" />{t.photo}<ArrowRight size={16} aria-hidden="true" /></Link>
    </Panel>
  );
}
