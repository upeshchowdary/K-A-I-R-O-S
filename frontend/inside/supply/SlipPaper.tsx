"use client";
/** The slip itself, as a shop bill large enough to read across a counter. A yes comes down on it as a stamp, a no slides it off the table. */
import { motion } from "motion/react";
import { useId } from "react";
import { useI18n } from "@/lib/i18n";
import { fill, shortDay } from "../words";
import { money } from "./say";
import type { Slip } from "./slipdata";
import s from "./slip.module.css";

const rs = (p: number) => money(p).replace("₹", "");
/** A short number to say on the phone, always the same for the same slip. */
const numberOf = (id: string) => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9000, 7) + 1000;
const day = (at: string) => (at.length > 10 ? new Date(Date.parse(at) + 19_800_000).toISOString() : at).slice(0, 10);
export const saidOn = (x: Slip, states: string[]) => { const h = x.history.findLast((k) => states.includes(k.state)); return h ? shortDay(day(h.at)) : null; };

export function SlipPaper({ x, fresh, away }: { x: Slip; /** the stamp comes down now, instead of being there already */ fresh?: boolean; away?: boolean }) {
  const { d } = useI18n(), t = d.inside.supply.actions, w = t.paper;
  const no = x.state === "CANCELLED", yes = saidOn(x, ["APPROVED"]), stamped = no || (yes && x.state !== "PREVIEWED");
  return (
    <motion.article className={s.paper} aria-label={x.title} initial={false} animate={away ? { x: "-115%", rotate: -9, opacity: 0 } : { x: 0, rotate: 0, opacity: 1 }} transition={away ? { duration: 0.42, ease: [0.5, 0, 0.8, 0.4] } : { type: "spring", stiffness: 260, damping: 28 }}>
      <motion.div className={s.sheet} animate={fresh && stamped ? { y: [0, 0, 5, 0] } : { y: 0 }} transition={{ duration: 0.5, times: [0, 0.42, 0.56, 1] }}>
        <header><span>{w.slip}</span><small>{fill(w.no, { n: numberOf(x.id) })}</small></header>
        <h2>{x.to}</h2>
        <p className={s.meta}><span>{w.for}: {w.from}</span><span>{shortDay(x.day)}</span></p>
        <table><thead><tr><th scope="col">{w.goods}</th><th scope="col">{w.sum}</th></tr></thead>
          <tbody><tr><td><strong>{x.item}</strong><small>{x.each > 0 ? fill(w.each, { n: x.qty, price: money(x.each) }) : x.qty}</small></td><td>{x.goods > 0 ? rs(x.goods) : "–"}</td></tr>
            {x.total > 0 && <tr><td>{w.delivery}</td><td>{rs(x.delivery)}</td></tr>}</tbody>
          <tfoot><tr><th scope="row">{x.total > 0 ? w.total : w.nothing}</th><td>{x.total > 0 ? money(x.total) : ""}</td></tr></tfoot></table>
        <dl>
          <div><dt>{w.bring}</dt><dd>{x.change && x.state !== "PREVIEWED" ? <Changed x={x} /> : x.bring}</dd></div>
          <div><dt>{w.cancel}</dt><dd>{x.cancel}</dd></div><div><dt>{w.shared}</dt><dd>{x.shared}</dd></div>
          <div data-late={x.late && x.state === "PREVIEWED" ? "" : undefined}><dt>{w.until}</dt><dd>{x.until ? shortDay(x.until) : w.noUntil}</dd></div>
          {x.credit && <div><dt>{w.terms}</dt><dd>{w.credit}</dd></div>}
        </dl>
        {x.open.length > 0 && <section><h3>{w.open}</h3><ul>{x.open.map((k) => <li key={k}>{t.unsure[k] ?? ""}</li>)}</ul></section>}
        <div className={s.last}><p>{w.plain}</p><span>{stamped ? <Stamp key={no ? "no" : "yes"} no={no} day={no ? saidOn(x, ["CANCELLED"])! : yes!} fresh={fresh} /> : <i>{w.place}</i>}</span></div>
      </motion.div>
    </motion.article>
  );
}
function Changed({ x }: { x: Slip }) { const [a, b] = x.bring.split(x.change!.was); return <>{a}{x.state === "RECONCILED" ? "" : <s>{x.change!.was}</s>} <b className={s.pen}>{x.change!.now}</b>{b}</>; }

function Stamp({ no, day: on, fresh }: { no: boolean; day: string; fresh?: boolean }) {
  const { d } = useI18n(), w = d.inside.supply.actions.paper, id = useId();
  return (
    <motion.svg className={s.stamp} data-no={no || undefined} viewBox="0 0 200 200" role="img" aria-label={`${no ? w.no2 : w.yes}, ${on}`} initial={fresh ? { scale: 2.3, opacity: 0, rotate: -26 } : false} animate={{ scale: 1, opacity: 0.9, rotate: -13 }} transition={{ duration: 0.24, ease: [0.55, 0, 1, 0.6], opacity: { duration: 0.12 } }}>
      <defs><filter id={`${id}i`} x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".055" numOctaves="3" seed="7" result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale="3.500" result="w" /><feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="2" seed="3" /><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 4.700" result="h" /><feComposite in="w" in2="h" operator="in" /></filter></defs>
      <g filter={`url(#${id}i)`}>
        {Array.from({ length: 60 }, (_, i) => <path key={i} d="M100 6V14" strokeWidth="3.400" strokeLinecap="round" transform={`rotate(${i * 6} 100 100)`} />)}
        <circle cx="100" cy="100" r="80" strokeWidth="4.500" /><circle cx="100" cy="100" r="71" strokeWidth="1.600" />
        <path d="M34 76H166M34 128H166" strokeWidth="3" /><text x="100" y="116" textAnchor="middle" className={s.big} textLength={no ? undefined : 122} lengthAdjust="spacingAndGlyphs">{no ? w.no2 : w.yes}</text><text x="100" y="152" textAnchor="middle" className={s.date}>{on}</text><path d="M84 52l11 11 23-24" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" display={no ? "none" : undefined} /><path d="M88 40l24 24M112 40l-24 24" strokeWidth="6" strokeLinecap="round" display={no ? undefined : "none"} />
      </g>
    </motion.svg>
  );
}
