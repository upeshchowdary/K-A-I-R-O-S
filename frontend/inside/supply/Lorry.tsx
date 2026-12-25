"use client";
/** The group's order as a load of sacks on the village lorry. Deep green sacks are mine, pale ones the neighbours', outlines are still missing. Under five farmers the rest lies under a tarpaulin. */
import { AnimatePresence, motion } from "motion/react";
import { useId } from "react";
import { useI18n } from "@/lib/i18n";
import { fill } from "../words";
import type { groupNow } from "./data";
import { share } from "./say";
import s from "./lorry.module.css";

const W = 43, H = 27, ROW = 8, LEFT = 22, BED = 170;
/** How much one drawn sack stands for: a bag is a bag, seed is counted in 5 kg. */
export const perSack = (unit: "bag" | "kg") => (unit === "kg" ? 5 : 1);
const SACK = `M5 2C15 -1 29 -1 ${W - 6} 2Q${W - 1.5} ${H / 2} ${W - 6} ${H - 2}C29 ${H + 1} 15 ${H + 1} 5 ${H - 2}Q.5 ${H / 2} 5 2Z`;
const spot = (i: number) => { let row = 0, k = i; while (k >= ROW - (row % 2)) { k -= ROW - (row % 2); row += 1; } return { x: LEFT + k * W + (row % 2) * (W / 2), y: BED - (row + 1) * (H - 2), row }; };

export function Lorry({ now, unit }: { now: ReturnType<typeof groupNow>; unit: "bag" | "kg" }) {
  const { d } = useI18n(), t = d.inside.supply.groups, id = useId(), per = perSack(unit);
  const mine = Math.round(now.mine / per), all = now.total === null ? mine : Math.round(now.total / per), least = now.total === null ? mine : Math.max(all, Math.ceil(now.least / per));
  const n = Math.min(least, 60), high = n ? spot(n - 1).row + 1 : 0, top = Math.min(20, BED - Math.max(high * (H - 2), now.total === null ? 92 : 0) - 26);
  return (
    <svg className={s.lorry} viewBox={`0 ${top} 540 ${248 - top}`} role="img" aria-label={now.total === null ? t.lorry.covered : fill(t.lorry.alt, { n: share(now.total, unit, t.units) })}>
      <defs>
        <radialGradient id={`${id}s`}><stop offset="0" stopColor="#113f2a" stopOpacity=".3" /><stop offset="1" stopColor="#113f2a" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${id}c`} x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#e3ebe6" /></linearGradient>
        <linearGradient id={`${id}t`} x2="1" y2="1"><stop offset="0" stopColor="#5b8fe8" /><stop offset=".5" stopColor="#2f6fde" /><stop offset="1" stopColor="#1f54b4" /></linearGradient>
        <linearGradient id={`${id}g`} x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".3" /><stop offset=".45" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#0b2a1b" stopOpacity=".24" /></linearGradient>
      </defs>
      <ellipse cx="268" cy="228" rx="262" ry="17" fill={`url(#${id}s)`} />
      <AnimatePresence initial={false}>
        {Array.from({ length: n }, (_, i) => { const p = spot(i), is = i < mine ? "mine" : i < all ? "others" : "gap"; return <motion.g key={i} initial={{ opacity: 0, y: -46 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -30 }} transition={{ type: "spring", stiffness: 420, damping: 30, delay: 0 }}><g className={s.sack} data-is={is} transform={`translate(${p.x} ${p.y})`}><path className={s.body} d={SACK} />{is !== "gap" && <><path className={s.rows} d={`M6 8Q18 10 ${W - 11} 8M5 14Q18 16 ${W - 10} 14M6 20Q18 22 ${W - 11} 20`} /><path d={SACK} fill={`url(#${id}g)`} /><path className={s.stitch} d={`M${W - 8} 4Q${W - 6} ${H / 2} ${W - 8} ${H - 4}`} /></>}</g></motion.g>; })}
      </AnimatePresence>
      {now.total === null && <g><path d="M150 170C152 136 168 116 196 108C226 98 236 84 268 82C304 80 318 96 340 106C360 116 368 140 370 170Z" fill={`url(#${id}t)`} /><g fill="none" stroke="#fff" strokeOpacity=".34" strokeWidth="1.600" strokeLinecap="round"><path d="M196 108C188 130 186 150 188 169M268 82C258 108 254 140 256 169M340 106C330 124 326 148 328 169M226 95C224 118 218 144 220 169M306 90C300 116 292 142 294 169" /></g><path d="M150 160C222 146 300 146 370 160" fill="none" stroke="#ffcf5c" strokeWidth="2.200" strokeDasharray="7 4" /></g>}
      <g className={s.truck}>
        <path d="M14 170H376V184H14Z" fill="#1d5a3e" /><path d="M14 170H376" stroke="#ffcf5c" strokeWidth="2.500" /><path d="M14 184H506V194H14Z" fill="#22302a" />
        <path d="M384 184V88Q384 72 400 72H446Q460 72 467 84L488 122Q508 126 508 146V184Z" fill={`url(#${id}c)`} stroke="#b9c7bf" strokeWidth="1.500" /><path d="M402 90H440Q448 90 452 97L467 124H402Z" fill="#bcd3e2" stroke="#8fa9b9" strokeWidth="1.200" /><path d="M412 118L430 94M424 120L442 96" stroke="#fff" strokeOpacity=".7" strokeWidth="3" strokeLinecap="round" />
        <path d="M384 148H508" stroke="#157a4c" strokeWidth="7" /><path d="M434 134V182M444 140H456" stroke="#93a59b" strokeWidth="2" strokeLinecap="round" /><rect x="497" y="150" width="11" height="15" rx="3" fill="#ffcf5c" /><path d="M494 184H514V193H494Z" fill="#46534c" />
        {[92, 448].map((x) => <g key={x}><circle cx={x} cy="202" r="27" fill="#22302a" /><circle cx={x} cy="202" r="15" fill="#eef2ef" />{Array.from({ length: 10 }, (_, i) => <path key={i} d={`M${x} 191V195.500`} stroke="#7d8f85" strokeWidth="2" strokeLinecap="round" transform={`rotate(${i * 36} ${x} 202)`} />)}<circle cx={x} cy="202" r="4" fill="#7d8f85" /></g>)}
      </g>
    </svg>
  );
}
