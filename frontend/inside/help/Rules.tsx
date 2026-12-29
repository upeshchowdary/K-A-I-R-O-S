"use client";
/** The page's own mark: one line for one official rule. It stands up when it is met, breaks when it says no, and stays low while it is not known. */
import { Check, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { ClauseResult } from "@/lib/schemes/engine";
import { fill } from "../words";
import s from "./schemes.module.css";

export type State = "met" | "no" | "open";
export const stateOf = (c: ClauseResult): State => (c.sample || c.v === null ? "open" : c.v ? "met" : "no");
export const tally = (rules: ClauseResult[]) => { const n = { met: 0, no: 0, open: 0 }; for (const c of rules) n[stateOf(c)] += 1; return n; };

export function RuleLines({ rules, size = "m", wait = 0, each = 55 }: { rules: ClauseResult[]; size?: "m" | "l"; wait?: number; /** milliseconds between one line and the next */ each?: number }) {
  const { d } = useI18n();
  const n = tally(rules);
  return <span className={s.lines} data-size={size} role="img" aria-label={fill(d.inside.help.schemes.lines.label, { n: rules.length, ...n })}>{rules.map((c, i) => { const v = stateOf(c); return <i key={`${i}-${v}`} data-v={v} style={{ animationDelay: `${120 + (i + wait) * each}ms` }} />; })}</span>;
}

/** The box beside a rule: a tick or a cross is drawn into it, or it stays open. */
export function Box({ v, i }: { v: State; i: number }) {
  return <span key={v} className={s.box} data-v={v} style={{ "--i": i } as React.CSSProperties} aria-hidden="true">{v === "met" ? <Check size={19} strokeWidth={3} /> : v === "no" ? <X size={19} strokeWidth={3} /> : null}</span>;
}
