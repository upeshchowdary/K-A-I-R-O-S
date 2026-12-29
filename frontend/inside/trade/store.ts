"use client";
/** What the Markets and Money pages keep on this phone beside the farm's own records: who has not paid yet, the last cash count, my selling costs, an unfinished entry, savings still to be proved. */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { z } from "zod";

export type Unit = "bag" | "q";
export type PriceFor = Unit | "all";
export interface Draft { kind: "expense" | "sale"; season: string; category: string; what: string; who: string; date: string; amount: string; qty: string; unit: Unit; price: string; per: PriceFor; cut: string; much: string; measure: string; later: boolean; due: string; bill: string; at: number; /** the address this entry was opened from, so that a reload finds what was typed */ from?: string }
/** My own figures for one way to sell. Only what was changed is kept: money in paise, the price for a quintal, fee and loss out of a hundred. */
export interface WayCosts { price?: number; transport?: number; drying?: number; storage?: number; fees?: number; loss?: number }
/** A saving the farmer noted: the price paid, another real price for the same thing, and the entry whose bill proves it. */
export interface Result { id: string; title: string; paid: number; other: number; same: boolean; entry?: string; at: number }

interface TradeState {
  unit: Unit;
  /** an entry that is written down but not settled: the day the money should move */
  due: Record<string, string>;
  /** when such an entry was settled later on */
  paid: Record<string, number>;
  /** the last time the farmer counted the cash; until then the sample count stands */
  count: { paise: number; at: number } | null;
  draft: Draft | null;
  /** how many bags there are to sell, when the farmer has said so */
  bags: number | null;
  /** mandis the farmer added to the ways to sell */
  mandis: string[];
  costs: Record<string, WayCosts>;
  results: Result[];
}
const START: TradeState = { unit: "bag", due: {}, paid: {}, count: null, draft: null, bags: null, mandis: [], costs: {}, results: [] };
const shape = z.object({
  unit: z.enum(["bag", "q"]), due: z.record(z.string(), z.iso.date()), paid: z.record(z.string(), z.number()), count: z.object({ paise: z.number().int(), at: z.number() }).nullable(),
  draft: z.record(z.string(), z.unknown()).nullable(), bags: z.number().positive().nullable(), mandis: z.array(z.string()).max(12), costs: z.record(z.string(), z.record(z.string(), z.number())), results: z.array(z.object({ id: z.string(), title: z.string(), paid: z.number().int(), other: z.number().int(), same: z.boolean(), entry: z.string().optional(), at: z.number() })).max(200),
});
export const useTrade = create<TradeState>()(persist(() => START, {
  name: "kairos-trade", version: 1, storage: createJSONStorage(() => localStorage),
  merge: (kept, now) => { const ok = shape.safeParse({ ...START, ...(kept as object) }); return ok.success ? { ...now, ...(ok.data as TradeState) } : now; },
}));
export const setTrade = useTrade.setState;
/** For "Clear sample data" in Settings. */
export const resetTrade = () => useTrade.setState(START, true);
