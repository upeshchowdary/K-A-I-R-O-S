"use client";
/**
 * A sack, a pouch, a tied seed bag or a can, drawn in counted lines. Every line is the same weight:
 * deep green is in the shed, pale green is on its way, gold is what this purchase would add, grey is still missing.
 */
import { useId, type CSSProperties } from "react";
import type { Kind } from "./data";
import s from "./sack.module.css";

const BODY: Record<Kind, { path: string; top: number; low: number }> = {
  sack: { path: "M37 35C34 62 23 92 21 132C20 168 17 196 24 211C33 222 62 218 100 220C140 219 168 222 176 211C183 196 180 168 179 130C177 92 167 62 163 35Z", top: 42, low: 218 },
  pouch: { path: "M46 46C42 84 38 150 40 206C44 218 156 218 160 206C162 150 158 84 154 46Z", top: 52, low: 214 },
  seed: { path: "M88 56C58 66 28 94 23 142C19 182 26 206 44 213C72 221 128 221 156 213C174 206 181 182 177 142C172 94 142 66 112 56Z", top: 62, low: 217 },
  can: { path: "M72 60C50 66 42 78 42 96V198C42 212 50 218 64 218H136C150 218 158 212 158 198V96C158 78 150 66 128 60Z", top: 70, low: 216 },
};
export const layers = (needG: number, line: number, ...g: number[]) => Math.max(1, Math.ceil(Math.max(needG, g.reduce((a, b) => a + b, 0)) / line));

export function Sack({ kind, needG, line, haveG, comingG = 0, addG = 0, still }: { kind: Kind; needG: number; line: number; haveG: number; comingG?: number; addG?: number; still?: boolean }) {
  const id = useId(), b = BODY[kind];
  const n = layers(needG, line, haveG, comingG, addG), step = (b.low - b.top) / n;
  const a = Math.round(haveG / line), c = Math.round((haveG + comingG) / line), e = Math.round((haveG + comingG + addG) / line);
  return (
    <svg className={s.sack} data-still={still || undefined} viewBox="0 0 200 240" aria-hidden="true">
      <defs>
        <clipPath id={`${id}c`}><path d={b.path} /></clipPath>
        <linearGradient id={`${id}l`}><stop offset="0" stopColor="#0b2a1b" stopOpacity=".2" /><stop offset=".2" stopColor="#0b2a1b" stopOpacity="0" /><stop offset=".34" stopColor="#fff" stopOpacity=".34" /><stop offset=".52" stopColor="#fff" stopOpacity="0" /><stop offset=".8" stopColor="#0b2a1b" stopOpacity=".06" /><stop offset="1" stopColor="#0b2a1b" stopOpacity=".3" /></linearGradient>
        <linearGradient id={`${id}t`} x2="0" y2="1"><stop offset="0" stopColor="#0b2a1b" stopOpacity=".12" /><stop offset=".16" stopColor="#0b2a1b" stopOpacity="0" /><stop offset=".86" stopColor="#0b2a1b" stopOpacity="0" /><stop offset="1" stopColor="#0b2a1b" stopOpacity=".2" /></linearGradient>
        <radialGradient id={`${id}s`}><stop offset="0" stopColor="#113f2a" stopOpacity=".34" /><stop offset="1" stopColor="#113f2a" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="106" cy="219" rx="98" ry="15" fill={`url(#${id}s)`} />
      <path d={b.path} fill="#f7faf8" />
      <g clipPath={`url(#${id}c)`}>
        {Array.from({ length: n }, (_, i) => { const y = b.low - (i + 0.5) * step; return <path key={i} className={s.line} data-is={i < a ? "have" : i < c ? "coming" : i < e ? "add" : undefined} style={{ "--i": i } as CSSProperties} d={`M10 ${y.toFixed(1)}Q100 ${(y + 9).toFixed(1)} 190 ${y.toFixed(1)}`} strokeWidth={(step * 0.64).toFixed(2)} />; })}
        <path d={b.path} fill={`url(#${id}l)`} /><path d={b.path} fill={`url(#${id}t)`} />
        {kind !== "can" && <g fill="none" stroke="#0b2a1b" strokeOpacity=".13" strokeWidth="1.500" strokeLinecap="round"><path d={`M${kind === "seed" ? 92 : 58} ${b.top - 2}q-5 20 -14 40`} /><path d={`M${kind === "seed" ? 108 : 144} ${b.top - 2}q3 24 13 44`} /><path d={`M100 ${b.top}q2 12 -1 24`} /></g>}
      </g>
      <path d={b.path} fill="none" stroke="#0f3323" strokeOpacity=".28" strokeWidth="1.250" />
      {kind === "sack" && <><path d="M27 11C60 17 140 17 172 10C171 20 167 28 164 37C130 43 70 43 36 38C34 28 30 20 27 11Z" fill="#eef4f0" stroke="#0f3323" strokeOpacity=".28" strokeWidth="1.250" /><path d="M34 23C70 29 130 29 166 22" fill="none" stroke="#c98a1c" strokeWidth="2.200" strokeDasharray="6 3.500" strokeLinecap="round" /></>}
      {kind === "pouch" && <><path d="M46 28H154V48H46Z" fill="#eef4f0" stroke="#0f3323" strokeOpacity=".28" strokeWidth="1.250" />{[33, 38, 43].map((y) => <path key={y} d={`M49 ${y}H151`} stroke="#0f3323" strokeOpacity=".16" strokeWidth="1.400" />)}<circle cx="100" cy="38" r="5" fill="#fff" stroke="#0f3323" strokeOpacity=".28" strokeWidth="1.250" /></>}
      {kind === "seed" && <><path d="M88 58C80 40 68 30 62 17C86 25 114 25 138 17C132 30 120 40 112 58Z" fill="#eef4f0" stroke="#0f3323" strokeOpacity=".28" strokeWidth="1.250" /><path d="M86 55C94 60 106 60 114 55" fill="none" stroke="#c98a1c" strokeWidth="5" strokeLinecap="round" /></>}
      {kind === "can" && <><path d="M78 40H122V62H78Z" fill="#eef4f0" stroke="#0f3323" strokeOpacity=".28" strokeWidth="1.250" /><rect x="72" y="18" width="56" height="26" rx="5" fill="#c98a1c" />{[80, 88, 96, 104, 112, 120].map((x) => <path key={x} d={`M${x} 21V41`} stroke="#8a5a0c" strokeOpacity=".5" strokeWidth="1.500" />)}</>}
    </svg>
  );
}
