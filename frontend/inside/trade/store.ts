"use client";
/** What the Markets and Money pages keep on this phone beside the farm's own records: who has not paid yet, the last cash count, my selling costs, an unfinished entry, results still to be proved. */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { z } from "zod";

export type Unit = "bag" | "q";
export type PriceFor = Unit | "all";
export interface Draft { kind: "expense" | "sale"; season: string; category: string; what: string; who: string; date: string; amount: string; qty: string; unit: Unit; price: string; per: PriceFor; cut: string; much: string; measure: string; later: boolean; due: string; bill: string; at: number }
/** My own figures for one way to sell. Only what was changed is kept. */
export interface WayCosts { price?: number; transport?: number; drying?: number; storage?: number; fees?: number; loss?: number }
export interface Result { id: string; title: string; value: string; entry?: string; at: number }

interface TradeState {
  unit: Unit;
  /** an entry that is written down but not settled: the day the money should move */
  due: Record<string, string>;
  /** when such an entry was settled later on */
  paid: Record<string, number>;
  /** the last time the farmer counted the cash; until then the sample count stands */
  count: { paise: number; at: number } | null;
  draft: Draft | null;
  bags: number | null;
  costs: Record<string, WayCosts>;
  results: Result[];
}
const START: TradeState = { unit: "bag", due: {}, paid: {}, count: null, draft: null, bags: null, costs: {}, results: [] };
const shape = z.object({
  unit: z.enum(["bag", "q"]), due: z.record(z.string(), z.iso.date()), paid: z.record(z.string(), z.number()), count: z.object({ paise: z.number().int(), at: z.number() }).nullable(),
  draft: z.record(z.string(), z.unknown()).nullable(), bags: z.number().positive().nullable(), costs: z.record(z.string(), z.record(z.string(), z.number())), results: z.array(z.object({ id: z.string(), title: z.string(), value: z.string(), at: z.number() }).passthrough()).max(200),
});
export const useTrade = create<TradeState>()(persist(() => START, {
  name: "kairos-trade", version: 1, storage: createJSONStorage(() => localStorage),
  merge: (kept, now) => { const ok = shape.safeParse({ ...START, ...(kept as object) }); return ok.success ? { ...now, ...(ok.data as TradeState) } : now; },
}));
export const setTrade = useTrade.setState;
/** For "Clear sample data" in Settings. */
export const resetTrade = () => useTrade.setState(START, true);
