"use client";
/** What a person can do to the farm's book, each with its way back. */
import { useCallback } from "react";
import { moveDay, useDemo, useShift } from "@/grain/app/data";
import { useToday } from "@/grain/app/now";
import type { LedgerEntry } from "@/lib/demo/types";
import { dropBill, keepBill, smaller } from "./bills";
import { setTrade, useTrade } from "./store";
import { cutOf, own } from "./sums";

const only = <T,>(all: Record<string, T>, keep: (id: string) => boolean) => Object.fromEntries(Object.entries(all).filter(([k]) => keep(k))) as Record<string, T>;

/** A bill was paid, or a buyer's money came, less what the buyer cut. */
export function settle(id: string) {
  const { due, paid } = useTrade.getState(), these = [id, cutOf(id)].filter((k) => due[k]), now = Date.now();
  setTrade({ due: only(due, (k) => !these.includes(k)), paid: { ...paid, ...Object.fromEntries(these.map((k) => [k, now])) } });
  return () => { const t = useTrade.getState(); setTrade({ due: { ...t.due, ...Object.fromEntries(these.map((k) => [k, due[k]!])) }, paid: only(t.paid, (k) => !these.includes(k)) }); };
}

/** Writes an entry (and what the buyer cut from it) into the book. The plan it carries out leaves the book, so nothing is counted twice. */
export async function writeDown(rows: LedgerEntry[], o: { due?: string; bill?: Blob | null; plan?: string }) {
  const demo = useDemo.getState(), main = rows[0]!.id, plan = o.plan ? demo.ledger.find((e) => e.id === o.plan) : undefined;
  if (o.bill) await keepBill(main, await smaller(o.bill));
  for (const r of rows) useDemo.getState().addLedger(r);
  if (plan) { const l = useDemo.getState().ledger; useDemo.getState().set("ledger", l.filter((e) => e.id !== plan.id)); }
  if (o.due) { const t = useTrade.getState(); setTrade({ due: { ...t.due, ...Object.fromEntries(rows.map((r) => [r.id, o.due!])) } }); }
  return () => {
    const ids = new Set(rows.map((r) => r.id)), l = useDemo.getState().ledger.filter((e) => !ids.has(e.id));
    useDemo.getState().set("ledger", plan ? [...l, plan] : l);
    const t = useTrade.getState();
    setTrade({ due: only(t.due, (k) => !ids.has(k)) });
    void dropBill(main);
  };
}

/** A photo of the bill turns "no bill" into "bill", for a sale also what the buyer cut from it. The photo stays on this phone. */
export async function addBill(id: string, file: Blob) {
  await keepBill(id, await smaller(file));
  const mark = (proof: LedgerEntry["proof"]) => useDemo.getState().set("ledger", useDemo.getState().ledger.map((e) => (e.id === id || e.id === cutOf(id) ? { ...e, proof } : e)));
  const before = useDemo.getState().ledger.find((e) => e.id === id)?.proof ?? "reported";
  mark("verified-receipt");
  return () => { mark(before); void dropBill(id); };
}

/** A mistake is never rubbed out: a second entry takes it back, dated today. The sample farm's dates have moved, so its day is given the way it was written. */
export function useTakeBack() {
  const today = useToday(), shift = useShift();
  return useCallback((id: string) => {
    const before = useDemo.getState().ledger, day = own(id) ? today : moveDay(today, -shift);
    const r = useDemo.getState().reverseLedger(id, day);
    if (!r.ok) return { ok: false as const, why: r.reason };
    if (useDemo.getState().ledger.some((e) => e.id === cutOf(id))) useDemo.getState().reverseLedger(cutOf(id), day);
    return { ok: true as const, undo: () => useDemo.getState().set("ledger", before) };
  }, [today, shift]);
}

/** The chosen way becomes the plan: its sale and its costs take the place of the planned ones, so Cash flow counts with them. */
export function usePlan() {
  const shift = useShift();
  return useCallback((o: { sale: string; costs: string; day: string; gross: number; spend: number; quintal: number }) => {
    const before = useDemo.getState().ledger, day = moveDay(o.day, -shift);
    const old = (id: string) => before.find((e) => e.id === id);
    const base = { seasonId: "ssn-kharif-2026", date: day, basis: "planned" as const, status: "posted" as const, proof: "none" as const };
    const sale: LedgerEntry = { ...base, ...old("led-p3"), id: "led-p3", date: day, kind: "sale", category: "sale", amount: o.gross, qty: o.quintal, unit: "quintal", description: { en: o.sale } };
    const costs: LedgerEntry = { ...base, ...old("led-p2"), id: "led-p2", date: day, kind: "expense", category: "transport", amount: o.spend, description: { en: o.costs } };
    useDemo.getState().set("ledger", [...before.filter((e) => e.id !== "led-p3" && e.id !== "led-p2"), ...(o.spend > 0 ? [costs] : []), sale]);
    return () => useDemo.getState().set("ledger", before);
  }, [shift]);
}
