"use client";
/** Saved comparisons, the draft of a new one and the plan the farmer chose, all kept on this device. */
import { useMemo } from "react";
import { catalog, moveDay, useDemo, useFields, useShift } from "@/grain/app/data";
import { useToday } from "@/grain/app/now";
import type { Scenario } from "@/lib/demo/decide";
import { useOwnFarm } from "../land/own";
import { keep } from "./kept";

export const SETS = { paddy: catalog.SCENARIOS[0]!, empty: catalog.SCENARIOS[1]! };
/** The land the sample figures were written for, in cents: the canal-side and east fields together, and the palm-row field. */
export const SET_CENTS = { paddy: 115, empty: 35 };
export const setOf = (s: Scenario): keyof typeof SETS => (s.options.some((o) => o.id === "o-fallow") ? "empty" : "paddy");
export interface Draft { title: string; fieldIds: string[]; chosen: string[]; cash: string; water: string; labour: number; step: number }
export const NO_DRAFT: Partial<Draft> = {};
export const useDraft = keep<Partial<Draft>>("kairos-scenario-draft", NO_DRAFT);
export const useChosen = keep<Record<string, string>>("kairos-plan-chosen", {});

const isSample = (id: string) => catalog.FIELDS.some((f) => f.id === id);
/** Every comparison of this farm, newest first. On an own farm the ones made for the sample's fields stand aside with it. The samples move with the sample farm; the farmer's own keep their dates. */
export function usePlans() {
  const own = useDemo((s) => s.customScenarios), shift = useShift(), today = useToday(), fields = useFields(), mine = useOwnFarm();
  return useMemo(() => [...own, ...catalog.SCENARIOS.map((s) => ({ ...s, created: moveDay(s.created, shift), expires: moveDay(s.expires, shift) }))]
    .filter((s) => s.fieldIds.some((id) => fields.some((f) => f.id === id)) || (own.includes(s as Scenario) && !(mine && s.fieldIds.some(isSample))))
    .map((s) => ({ ...s, own: own.some((x) => x.id === s.id), old: s.expires.slice(0, 10) < today, fields: s.fieldIds.flatMap((id) => fields.find((f) => f.id === id) ?? []) }))
    .sort((a, b) => b.created.localeCompare(a.created)), [own, shift, today, fields, mine]);
}
export type Saved = ReturnType<typeof usePlans>[number];
export const newPlanId = () => `scn-custom-${Date.now()}`;
export function removePlan(id: string) {
  const before = useDemo.getState().customScenarios;
  useDemo.getState().set("customScenarios", before.filter((s) => s.id !== id));
  return () => useDemo.getState().set("customScenarios", before);
}
