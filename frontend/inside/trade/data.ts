"use client";
/** Every figure on the Markets and Money pages that Today does not already count. Connecting the backend changes this file and ../desk/data, not the pages. */
import { useMemo } from "react";
import { useMoney } from "@/grain/app/data";
import { daysTo, useToday } from "@/grain/app/now";
import { CASH_OPENING } from "@/lib/demo/money";
import type { LedgerEntry } from "@/lib/demo/types";
import { SEASONS, type SeasonId } from "../desk/data";
import { useTrade } from "./store";
import { brings, cashInHand, isCut, moneyAhead, netOf, titleOf, walkCash } from "./sums";

const mine = new Set<string>(SEASONS.map((s) => s.id));
export const isSeason = (id: unknown): id is SeasonId => typeof id === "string" && mine.has(id);
/** The farm's whole book, newest first. */
export function useBook(): LedgerEntry[] {
  const money = useMoney();
  return useMemo(() => money.filter((e) => mine.has(e.seasonId)).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)), [money]);
}

export interface Owed { id: string; out: boolean; what: string; who?: string; day: string; days: number; paise: number; kind: "loan" | "order" | "bill" | "buyer" | "help" }
/** What must still be paid, and what must still come. Plans are not debts. */
export function useOwed(): Owed[] {
  const book = useBook();
  const due = useTrade((s) => s.due);
  const today = useToday();
  return useMemo(() => book.flatMap((e): Owed[] => {
    const day = due[e.id];
    if (isCut(e.id)) return [];
    const row = (d: string, kind: Owed["kind"]): Owed => ({ id: e.id, out: !brings(e.kind), what: titleOf(e), who: e.counterparty?.en, day: d, days: daysTo(today, d), paise: netOf(e, book), kind });
    if (day && e.status === "posted") return [row(day, e.kind === "sale" ? "buyer" : "bill")];
    if (e.kind === "subsidy" && e.basis !== "actual") return [row(e.date, "help")];
    if (e.basis === "committed" && e.date >= today) return [row(e.date, e.kind === "loan-repayment" ? "loan" : "order")];
    return [];
  }).sort((a, b) => a.day.localeCompare(b.day)), [book, due, today]);
}

/** Cash from today on. `late` moves one planned sale back, to see what a slow buyer does. */
export function useCash(late?: { id: string; days: number }) {
  const book = useBook();
  const due = useTrade((s) => s.due), paid = useTrade((s) => s.paid), count = useTrade((s) => s.count);
  const today = useToday();
  const id = late?.id, days = late?.days ?? 0;
  return useMemo(() => {
    const inHand = cashInHand(book, { due, paid }, count, CASH_OPENING.amount, today);
    const steps = walkCash(inHand, moneyAhead(book, { due, paid }, today, id ? { id, days } : undefined));
    const low = steps.reduce((a, p) => (p.left < a.left ? { day: p.day, left: p.left } : a), { day: today, left: inHand });
    return { inHand, steps, low, today, counted: count?.at ?? null };
  }, [book, due, paid, count, today, id, days]);
}
