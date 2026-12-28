"use client";
/** Slips that wait for a yes: the sample farm's own, with their days moved to today, and the ones made on this phone. A yes or a no is a note on this phone and nothing more. */
import { useMemo } from "react";
import { moveDay, useShift } from "@/grain/app/data";
import { useToday } from "@/grain/app/now";
import { ACTIONS } from "@/lib/demo/decide";
import type { ActionState } from "@/lib/demo/types";
import { useI18n } from "@/lib/i18n";
import { useDemo, type ActionRecord } from "@/lib/store";
import { useOwnFarm } from "../land/own";
import { fill } from "../words";
import { useMovedWords } from "./data";
import { tidy, weight } from "./say";
import { useSupply } from "./store";

export const GOING: ActionState[] = ["APPROVED", "QUEUED", "SUBMITTING", "SUBMITTED", "PARTIALLY_CONFIRMED"];
export const WAITING: ActionState[] = ["PREVIEWED", "RECONCILIATION_REQUIRED"];
export type Tab = "wait" | "going" | "done";
export const tabOf = (s: ActionState): Tab => (WAITING.includes(s) ? "wait" : GOING.includes(s) ? "going" : "done");
export interface Slip {
  id: string; kind: "buy" | "ask" | "trip" | "group" | "record"; own: boolean; state: ActionState; title: string; to: string; item: string; qty: string; each: number; goods: number; delivery: number; total: number;
  bring: string; cancel: string; shared: string; until: string | null; late: boolean; credit: boolean; open: string[]; from: { href: string; label: string }; history: { state: ActionState; at: string }[]; change: { was: string; now: string } | null;
  buy: { productId: string; name: string; g: number; wet: boolean } | null; day: string;
}
const KIND: Record<string, Slip["kind"]> = { "act-input-order": "buy", "act-urea-rfq": "ask", "act-harvest-transport": "trip", "act-expense-record": "record", "act-group-allocation": "group" };

export function useSlips(): Slip[] {
  const { d } = useI18n(), t = d.inside.supply.actions, units = d.inside.supply.groups.units;
  const saved = useDemo((s) => s.actions), mine = useSupply((s) => s.slips), shift = useShift(), today = useToday(), moved = useMovedWords(), farm = useOwnFarm();
  return useMemo(() => {
    const own = mine.map((x): Slip => {
      const rec = saved[x.id], n = weight(x.packG * x.packs, x.wet), group = x.from === "group", amount = group && x.packG === 45_000 ? fill(x.packs === 1 ? units.bag : units.bags, { n: x.packs }) : n;
      return { id: x.id, kind: "buy", own: true, state: rec?.state ?? "PREVIEWED", title: fill(t.own[x.from], { name: x.name, n: amount }), to: x.shop || t.own.shopless, item: `${x.name}, ${weight(x.packG, x.wet)}`, qty: String(x.packs), each: Math.round(x.goods / x.packs), goods: x.goods, delivery: x.delivery, total: x.goods + x.delivery,
        bring: x.terms || (x.delivery > 0 ? t.own.bringPaid : t.own.bring), cancel: t.own.cancel, shared: t.own.shared, until: x.until, late: !!x.until && x.until < today, credit: x.credit, open: [...x.open, "stock", "pack"], from: { href: x.href, label: t.own.from[x.from]! }, history: rec?.history ?? [{ state: "PREVIEWED", at: x.day }], change: null, buy: { productId: x.productId, name: x.name, g: x.packG * x.packs, wet: x.wet }, day: x.day };
    });
    const sample = (farm ? [] : ACTIONS).map((a): Slip => {
      const rec = saved[a.id], w = t.slips[a.id]!, old = a.history.length, until = moveDay(a.terms.expires, shift).slice(0, 10);
      // the sample's own days move with the farm; what was pressed on this phone keeps its real day
      const history = (rec?.history ?? a.history).map((h, i) => ({ state: h.state, at: i < old ? moveDay(h.at, shift) : h.at })), change = w.was && w.now ? { was: w.was, now: w.now } : null;
      return { id: a.id, kind: KIND[a.id] ?? "buy", own: false, state: rec?.state ?? a.initial, title: moved(w.title), to: tidy(a.terms.recipient.en), item: w.item, qty: a.terms.qty.replace(/\s*\(.*$/, ""), each: a.terms.unitCost, goods: a.terms.total - a.terms.fees, delivery: a.terms.fees, total: a.terms.total,
        bring: moved(fill(w.bring, { was: w.was ?? "" })), cancel: moved(w.cancel), shared: w.shared, until, late: until < today, credit: false, open: w.open, from: { href: a.origin.href, label: w.from }, history, change, buy: a.id === "act-input-order" ? { productId: "prd-ins-a", name: d.inside.supply.names["prd-ins-a"]!, g: 500, wet: false } : null, day: history[0]!.at.slice(0, 10) };
    });
    return [...own, ...sample];
  }, [mine, saved, shift, today, moved, t, units, d, farm]);
}

/** Notes a new state on this phone and hands back the way to undo it. */
export function mark(id: string, to: ActionState) {
  const st = useDemo.getState(), before = st.actions, a = ACTIONS.find((x) => x.id === id), own = useSupply.getState().slips.find((x) => x.id === id);
  const now: ActionRecord = before[id] ?? { state: a?.initial ?? "PREVIEWED", revision: 1, history: a ? a.history.map((h) => ({ state: h.state, at: h.at, note: h.note?.en })) : [{ state: "PREVIEWED", at: own?.day ?? new Date().toISOString() }] };
  st.setAction(id, { state: to, revision: now.revision, history: [...now.history, { state: to, at: new Date().toISOString() }] });
  return () => useDemo.getState().set("actions", before);
}
