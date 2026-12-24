"use client";
/**
 * Everything the inside pages show comes through here. Two kinds of source:
 *  live    weather, government mandi prices, satellite: the site's own server routes.
 *  sample  the farm, its money and its stock: the fixtures in lib/demo plus what this device has added (lib/store).
 * The sample farm was written on 6 December 2026. Its dates are moved so that day is always today; what the farmer adds keeps its real date.
 * When the backend is connected, only this file changes. Every value is shown with where it came from.
 */
import { useMemo } from "react";
import { LEDGER_SEED } from "@/lib/demo/money";
import { catalog, useFarm, useSeasons } from "@/lib/data"; import { useLiveWeather, useMarketReport } from "@/lib/data/live"; import { DEFAULT_POINT, type LiveWeather } from "@/lib/weather"; import { useDemo, useHydrated } from "@/lib/store";
import { findSprayWindow, sprayOkHours } from "@/lib/maps/agro"; import type { FarmTask, Field, LedgerEntry, Season, Observation, IndexObservation } from "@/lib/demo/types"; import type { MarketReport } from "@/lib/market-report"; import { addDays, daysTo, useToday } from "./now";

export const SAMPLE_DAY = "2026-12-06";
export type Kind = "live" | "sample" | "estimate" | "none";
/** Where a figure came from and when: shown directly under it. */
export interface From { kind: Kind; name: string; at?: string }

/** How many days the sample farm has moved. */
export const useShift = () => daysTo(SAMPLE_DAY, useToday());
const move = (iso: string, n: number) => (n ? addDays(iso, n) + iso.slice(10) : iso);
export { move as moveDay };

const seeded = new Set(catalog.TASKS.map((t) => t.id)); export type Job = FarmTask & { local?: boolean; field?: Field };
export function useFields(): Field[] { const farm = useFarm().data!; const extra = useDemo((s) => s.customFields); const n = useShift(); return useMemo(() => [...catalog.FIELDS.filter((f) => farm.fieldIds.includes(f.id)).map((f) => ({ ...f, sowDate: f.sowDate && move(f.sowDate, n), transplantDate: f.transplantDate && move(f.transplantDate, n), geometryUpdated: move(f.geometryUpdated, n), lastObservation: f.lastObservation && move(f.lastObservation, n) })), ...extra.filter((f) => f.farmId === farm.id)], [farm, extra, n]); }
export const useField = (id: string) => useFields().find((f) => f.id === id);
export function useJobs(): Job[] {
  const fields = useFields(); const status = useDemo((s) => s.taskStatus); const own = useDemo((s) => s.localTasks); const n = useShift();
  return useMemo(() => [...catalog.TASKS.map((t) => ({ ...t, due: move(t.due, n) })), ...own.map((t): Job => ({ ...t, title: { en: t.title }, reason: { en: "You added this." }, status: "todo", basis: "observation", priority: "normal", source: catalog.SRC.farmer, local: true }))]
    .filter((t) => fields.some((f) => f.id === t.fieldId)).map((t) => ({ ...t, status: status[t.id] ?? t.status, field: fields.find((f) => f.id === t.fieldId) })).sort((a, b) => a.due.localeCompare(b.due) || Number(b.priority === "high") - Number(a.priority === "high")), [fields, status, own, n]);
}
export const isSampleJob = (id: string) => seeded.has(id);
export function useFarmSeasons(): Season[] { const s = useSeasons().data!; const n = useShift(); return useMemo(() => s.map((x) => ({ ...x, start: move(x.start, n), end: move(x.end, n) })), [s, n]); }
export function useNotes(fieldId?: string): Observation[] { const n = useShift(); const own = useDemo((s) => s.observations); return useMemo(() => [...own.map((o): Observation => ({ id: o.id, fieldId: o.fieldId, date: o.date, recordedAt: o.date, type: { en: o.type }, value: o.value, unit: o.unit, note: o.note ? { en: o.note } : undefined, source: "farmer" })), ...catalog.OBSERVATIONS.map((o) => ({ ...o, date: move(o.date, n), recordedAt: move(o.recordedAt, n) }))].filter((o) => !fieldId || o.fieldId === fieldId).sort((a, b) => b.date.localeCompare(a.date)), [own, n, fieldId]); }
export function useHealth(fieldId?: string): IndexObservation[] { const n = useShift(); return useMemo(() => catalog.INDICES.filter((i) => !fieldId || i.fieldId === fieldId).map((i) => ({ ...i, date: move(i.date, n) })), [n, fieldId]); }

// ---- money: seeded entries move with the sample farm, the farmer's own keep their dates
const seeds = new Set(LEDGER_SEED.map((e) => e.id)); // whatever else is in the ledger, the farmer or the assistant put there, on its real day
const seededMoney = (id: string) => seeds.has(id);
export function useMoney(): LedgerEntry[] { const l = useDemo((s) => s.ledger); const n = useShift(); return useMemo(() => l.map((e) => (seededMoney(e.id) ? { ...e, date: move(e.date, n) } : e)), [l, n]); }
export { useHydrated };

// ---- live
export interface Weather { data: LiveWeather | null; status: "loading" | "ready" | "error"; reload: () => void; spray: { start: string; end: string } | null; ok: boolean[]; from: From }
export function useWeather(lat = DEFAULT_POINT.lat, lon = DEFAULT_POINT.lon): Weather {
  const w = useLiveWeather(lat, lon); const live = w.data; const hours = useMemo(() => (live?.hourly ?? []).map((h) => ({ time: h.time.slice(0, 16), tempC: h.tempC, rainMm: h.rainMm, rainProbPct: h.rainProb, windKmh: h.windKmh ?? null })), [live]); const at = live?.current.time.slice(0, 16) ?? "";
  return { ...w, spray: useMemo(() => findSprayWindow(hours, at), [hours, at]), ok: useMemo(() => sprayOkHours(hours, at), [hours, at]), from: { kind: w.data ? "live" : "none", name: "Open-Meteo", at: w.data?.current.time } };
}
export type PriceRow = MarketReport["rows"][number];
export function usePrices(day = "latest") { const m = useMarketReport(day); return { ...m, rows: m.data?.rows ?? [], from: { kind: m.data ? "live" : "none", name: "Government mandi report", at: m.data?.day } as From }; }
export { DEFAULT_POINT, catalog };
export { useFarm, useDemo };
