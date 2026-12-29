"use client";
/** Every figure on the Markets and Money pages that Today does not already count. Connecting the backend changes this file and ../desk/data, not the pages. */
import { useMemo } from "react";
import { moveDay, useMoney, useShift } from "@/grain/app/data";
import { daysTo, useToday } from "@/grain/app/now";
import { BIDS, HARVEST_CONTEXT } from "@/lib/demo/markets";
import { CASH_OPENING } from "@/lib/demo/money";
import type { LedgerEntry } from "@/lib/demo/types";
import { support } from "../desk/data";
import { useOwnFarm } from "../land/own";
import { SEASONS, useLivePaddy, useWays, type SeasonId, type Way } from "../desk/data";
import { useTrade } from "./store";
import { brings, cashInHand, countWay, isCut, moneyAhead, netOf, titleOf, walkCash, type WayIn } from "./sums";

const mine = new Set<string>(SEASONS.map((s) => s.id));
export const isSeason = (id: unknown): id is SeasonId => typeof id === "string" && mine.has(id);
/** The farm's whole book, newest first. */
export function useBook(): LedgerEntry[] {
  const money = useMoney();
  // on one day the newest comes first, and what a buyer cut stands under its sale
  const place = (id: string) => (isCut(id) ? `${id.slice(0, -4)}!` : `${id}~`);
  return useMemo(() => money.filter((e) => mine.has(e.seasonId)).sort((a, b) => b.date.localeCompare(a.date) || (place(b.id) > place(a.id) ? 1 : -1)), [money]);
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
  const own = useOwnFarm(), id = late?.id, days = late?.days ?? 0;
  return useMemo(() => {
    const inHand = cashInHand(book, { due, paid }, count, own ? 0 : CASH_OPENING.amount, today);
    const steps = walkCash(inHand, moneyAhead(book, { due, paid }, today, id ? { id, days } : undefined));
    const low = steps.reduce((a, p) => (p.left < a.left ? { day: p.day, left: p.left } : a), { day: today, left: inHand });
    return { inHand, steps, low, today, counted: count?.at ?? null, /** nobody has said what there is: no sum may be shown as if it were known */ unknown: own && !count };
  }, [book, due, paid, count, today, id, days, own]);
}

/** How much is there to sell. Until the farmer says otherwise it is what the north field is expected to give. */
export function useLoad() {
  const own = useTrade((s) => s.bags), farm = useOwnFarm(), all = Math.round(HARVEST_CONTEXT.expectedQ * 100);
  if (farm) return { load: (own ?? 0) * 75, bags: own ?? 0, mine: own !== null, scale: 1 };
  return { load: own === null ? all : own * 75, bags: own ?? Math.round((all * 4) / 300), mine: own !== null, scale: own === null ? 1 : (own * 75) / all };
}

export interface MyWay { id: string; name: string | null; kind: "govt" | "mill" | "yard" | "store" | "live"; day: string; base: WayIn; now: WayIn; changed: boolean; /** a cost only the farmer can know */ missing: boolean; /** why this way cannot be counted on */ block: { kind: "offer" | "loan"; day: string } | null; reported?: string; basis: string; sum: ReturnType<typeof countWay> }
/** Every way to sell, with the farmer's own figures in place of the sample's. Today's ways come in as they are; a mandi the farmer adds comes with its reported price and no invented transport. */
export function useMyWays(): MyWay[] {
  // a mandi the farmer chose on Prices may lie anywhere in the state
  const ways = useWays(), { all: live, state } = useLivePaddy();
  const costs = useTrade((s) => s.costs), added = useTrade((s) => s.mandis);
  const { load, scale } = useLoad();
  const shift = useShift(), today = useToday();
  const loan = useOwed().find((o) => o.kind === "loan");
  const loanDay = loan?.day, own = useOwnFarm();
  return useMemo(() => {
    if (own) {
      // the government's price and the mandis near by, as reported; what it costs to get there only the farmer can write
      const from = (id: string, o: Pick<MyWay, "name" | "kind" | "basis" | "reported">, price: number): MyWay => { const mine = costs[id] ?? {}, base: WayIn = { price: Math.round(price * 100), transport: 0, drying: 0, storage: 0, grade: 0, fees: 0, loss: 0 }, now = { ...base, ...mine } as WayIn; return { ...o, id, day: today, base, now, changed: Object.keys(mine).length > 0, missing: mine.transport === undefined, block: null, sum: countWay(load, now) }; };
      const chosen = [...new Set([...added, ...live.slice(0, 3).map((m) => m.id)])].flatMap((id) => { const m = state.find((x) => x.id === id); return m ? [from(id, { name: m.name, kind: "live", basis: "live", reported: m.day }, m.now)] : []; });
      return [from("govt", { name: null, kind: "govt", basis: "support" }, support.price), ...chosen].sort((a, b) => Number(a.missing) - Number(b.missing) || b.sum.kept - a.sum.kept);
    }
    const grow = (paise: number) => Math.round((paise * scale) / 100) * 100;
    const make = (id: string, o: Omit<MyWay, "id" | "now" | "changed" | "sum" | "base"> & { base: WayIn }): MyWay => {
      const mine = costs[id] ?? {}, base = { ...o.base, transport: grow(o.base.transport), drying: grow(o.base.drying), storage: grow(o.base.storage), grade: grow(o.base.grade) };
      const now = { ...base, ...mine } as WayIn;
      return { ...o, id, base, now, changed: Object.keys(mine).length > 0, missing: o.missing && mine.transport === undefined, block: o.block?.kind === "offer" && mine.price !== undefined ? null : o.block, sum: countWay(load, now) };
    };
    const part = (w: Way, id: string) => Math.round((w.parts.find((p) => p.id === id)?.value ?? 0) * 100);
    const base = (w: Way): WayIn => ({ price: Math.round(w.price * 100), transport: part(w, "transport"), drying: part(w, "drying"), storage: part(w, "storage"), grade: part(w, "grade"), fees: w.gross ? Math.round((part(w, "fees") / w.gross) * 100) / 100 : 0, loss: (1 - w.quintal / HARVEST_CONTEXT.expectedQ) * 100 });
    const offer = moveDay(BIDS["mkt-tenali"]![0]!.validTo.slice(0, 10), shift), yard = ways.find((w) => w.id === "tenali")!;
    const rows = ways.map((w) => make(w.id, { name: null, kind: w.id === "govt" || w.id === "mill" || w.id === "store" ? w.id : "yard", day: w.day, base: base(w), missing: false, basis: w.basis, block: w.id === "mill" && offer < w.day ? { kind: "offer", day: offer } : w.id === "store" && loanDay && daysTo(w.day, loanDay) < 7 ? { kind: "loan", day: loanDay } : null }));
    const mandis = added.flatMap((id) => { const m = state.find((x) => x.id === id); return m ? [make(id, { name: m.name, kind: "live", day: yard.day > today ? yard.day : today, base: { ...base(yard), price: Math.round(m.now * 100), transport: 0 }, missing: true, basis: "live", block: null, reported: m.day })] : []; });
    return [...rows, ...mandis].sort((a, b) => Number(a.missing) - Number(b.missing) || b.sum.kept - a.sum.kept);
  }, [ways, live, state, costs, added, load, scale, shift, today, loanDay, own]);
}
