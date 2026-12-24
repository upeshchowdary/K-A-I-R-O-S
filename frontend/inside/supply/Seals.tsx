"use client";
/** Four seals on one thread. A seal closes line by line, then its stamp comes down. One that could not be checked stays open, with a gap in its ring. */
import { IndianRupee, Package, ScrollText, Warehouse, type LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { useI18n } from "@/lib/i18n";
import type { Seal, SealId, SealState } from "./judge";
import { tell } from "./say";
import s from "./seals.module.css";

const ICON: Record<SealId, LucideIcon> = { product: Package, rules: ScrollText, need: Warehouse, price: IndianRupee };
export const SEALS: SealId[] = ["product", "rules", "need", "price"];
const TICKS = 48, turn = (i: number, of: number) => (i / of) * Math.PI * 2 - Math.PI / 2;
const xy = (r: number, a: number) => `${(60 + r * Math.cos(a)).toFixed(2)} ${(60 + r * Math.sin(a)).toFixed(2)}`;
const EDGE = (() => { const n = 24; let p = `M${xy(37, turn(0, n))}`; for (let i = 0; i < n; i += 1) p += `Q${xy(43.5, turn(i + 0.5, n))} ${xy(37, turn(i + 1, n))}`; return `${p}Z`; })();

export function Mark({ id, state, at = 0, still }: { id: SealId; state: SealState; at?: number; still?: boolean }) {
  const I = ICON[id];
  return (
    <svg className={s.mark} data-state={state} data-still={still || undefined} viewBox="0 0 120 120" style={{ "--at": at } as CSSProperties} aria-hidden="true">
      <g className={s.ring} strokeWidth="3.200" strokeLinecap="round">{Array.from({ length: TICKS }, (_, i) => { const a = turn(i, TICKS), gone = state === "open" && i > 34; return <path key={i} data-gone={gone || undefined} style={{ "--i": i } as CSSProperties} d={`M${xy(49, a)}L${xy(56, a)}`} />; })}</g>
      <g className={s.stamp}><path className={s.disc} d={EDGE} /><circle cx="60" cy="60" r="31.500" className={s.inner} /><I x={44} y={44} width={32} height={32} strokeWidth={1.7} /></g>
    </svg>
  );
}

/** The four with their findings. `asks` shows what each one will look at, before anything is checked. */
export function Seals({ seals, wet, fresh }: { seals?: Seal[]; wet?: boolean; fresh?: boolean }) {
  const { d } = useI18n(), t = d.inside.supply.check;
  return (
    <ol className={s.seals} data-asks={!seals || undefined}>
      {SEALS.map((id, i) => {
        const x = seals?.find((k) => k.id === id), state = x?.state ?? "open";
        return <li key={id} data-state={state} data-fresh={fresh || undefined} style={{ "--at": i } as CSSProperties}><Mark id={id} state={state} at={i} still={!fresh} /><div><strong>{t.seals[id]}{x && <em>{t.states[state]}</em>}</strong><p>{x ? tell(t.why[x.why] ?? "", x.v, wet) : t.seals.asks[id]}</p></div></li>;
      })}
    </ol>
  );
}
