"use client";
/**
 * KAIROS data layer — the ONLY module pages import data from.
 *
 * Every hook returns the `Result<T>` envelope (status, data, source, asOf…). Today the demo adapter
 * reads local fixtures synchronously. To wire the real backend, replace the adapter functions below
 * (e.g. with SWR/React Query calls to the FarmMargin API returning the same shapes); pages stay unchanged
 * and already render loading / empty / error states from `status`.
 */
import { useMemo } from "react";
import { useDemo } from "@/lib/store";
import type { Result, SourceRef } from "@/lib/demo/types";
import * as farm from "@/lib/demo/farm";
import * as money from "@/lib/demo/money";
import * as mk from "@/lib/demo/markets";
import * as inp from "@/lib/demo/inputs";
import * as dc from "@/lib/demo/decide";
import { NOTIFICATIONS } from "@/lib/demo/notifications";
import { FIELD_GEOMETRY, CONTEXT_PLOTS, CANAL_POLYGON } from "@/lib/demo/geo.generated";

const ok = <T,>(data: T, extra: Partial<Result<T>> = {}): Result<T> => ({ status: "ok", data, demoOnly: true, ...extra });
const DEMO_ASOF = "2026-12-06T03:30:00Z";

// ------------------------------------------------------------------ farm (F01)
export function useFarm() {
  const farmId = useDemo((s) => s.farmId);
  return ok(farm.FARMS.find((f) => f.id === farmId) ?? farm.FARMS[0]!, { asOf: DEMO_ASOF });
}
export const useFarms = () => ok(farm.FARMS);
export function useFields() {
  const f = useFarm().data!;
  const custom = useDemo((s) => s.customFields);
  const data = useMemo(
    () => [...farm.FIELDS.filter((x) => f.fieldIds.includes(x.id)), ...custom.filter((x) => x.farmId === f.id)],
    [f, custom],
  );
  return ok(data, { status: data.length ? "ok" : "empty", asOf: DEMO_ASOF });
}
export function useField(id: string) {
  const custom = useDemo((s) => s.customFields);
  const x = farm.FIELDS.find((f) => f.id === id) ?? custom.find((f) => f.id === id);
  return x ? ok(x) : ({ status: "empty", data: null, demoOnly: true } as Result<typeof x>);
}
export function useAllFields() {
  const custom = useDemo((s) => s.customFields);
  return ok(useMemo(() => [...farm.FIELDS, ...custom], [custom]));
}
export function useScenariosList() {
  const custom = useDemo((s) => s.customScenarios);
  return ok(useMemo(() => [...custom, ...dc.SCENARIOS], [custom]));
}
export function useSeasons() { const f = useFarm().data!; return ok(farm.SEASONS.filter((s) => s.farmId === f.id)); }
export const useSeason = (id: string) => ok(farm.SEASONS.find((s) => s.id === id) ?? null);
export const useIndices = (fieldId?: string) => ok(fieldId ? farm.INDICES.filter((i) => i.fieldId === fieldId) : farm.INDICES, { source: farm.SRC.s2 });
export const useSoil = (fieldId: string) => ok(farm.SOIL.filter((s) => s.fieldId === fieldId));
export const useObservations = (fieldId?: string) => ok(fieldId ? farm.OBSERVATIONS.filter((o) => o.fieldId === fieldId) : farm.OBSERVATIONS);
export const useTasks = () => ok(farm.TASKS, { source: farm.SRC.calendar });
export const useWeather = () => ok({ days: farm.WEATHER, warnings: farm.WARNINGS }, { source: farm.SRC.forecast, asOf: farm.WEATHER.find((w) => w.kind === "forecast")?.issued });
export const useSources = () => ok(farm.SRC);
export const useGeometry = () => ok({ fields: FIELD_GEOMETRY, context: CONTEXT_PLOTS, canal: CANAL_POLYGON });

// ------------------------------------------------------------------ money (F07)
export const useLedger = () => ok(useDemo((s) => s.ledger));
export function useMargin(seasonId: string, basis: "actual" | "planned" | "committed" = "actual") {
  const ledger = useDemo((s) => s.ledger);
  return ok(useMemo(() => money.margin(ledger, seasonId, basis), [ledger, seasonId, basis]));
}
export const useAttribution = () => ok(money.ATTRIBUTION);
export const useOutcomes = () => ok(money.OUTCOMES);
export const useCashContext = () => ok({ opening: money.CASH_OPENING, scenarios: money.CASH_SCENARIOS });
export const costCategories = money.COST_CATEGORIES;

// ------------------------------------------------------------------ markets (F04/F08)
export const useMarkets = () => ok(mk.MARKETS, { source: mk.MARKET_SOURCE as SourceRef });
export const useMarketDefaults = () => ok(mk.MARKET_DEFAULTS);
export const useCrops = () => ok(mk.CROPS);
export const usePriceSeries = (id: string, variety?: string, grade?: string) => ok(useMemo(() => mk.priceSeries(id, variety, grade), [id, variety, grade]), { source: mk.MARKET_SOURCE as SourceRef });
export const useForecast = (id: string, variety?: string, grade?: string) => ok(useMemo(() => mk.forecast(id, variety, grade), [id, variety, grade]));
export const useBids = (id: string) => ok(mk.BIDS[id] ?? []);
export const useHarvestPlan = () => ok({ context: mk.HARVEST_CONTEXT, options: mk.HARVEST_OPTIONS });
export const useSupply = (week: string) => ok(useMemo(() => mk.supplyForWeek(week), [week]), { source: mk.SUPPLY_SOURCE as SourceRef });
export const supplyWeeks = mk.SUPPLY_WEEKS;
export const marketReportDates = mk.MARKET_REPORT_DATES;
export { lastReported, netProceeds } from "@/lib/demo/markets";

// ------------------------------------------------------------------ inputs (F03)
export const useProducts = () => ok(inp.PRODUCTS);
export const useInventory = () => ok(inp.INVENTORY);
export const useSampleDocs = () => ok(inp.SAMPLE_DOCS);
export const useQuotes = () => ok(inp.QUOTES);
export { checkPurchase, deliveredPerKg, additionalNeedG } from "@/lib/demo/inputs";

// ------------------------------------------------------------------ misc
export const useNotifications = () => ok(NOTIFICATIONS);

// ------------------------------------------------------------------ catalog (single adapter boundary)
/**
 * Demo adapter: everything a screen needs, from ONE place. Replace this object (or the hook below)
 * with backend-backed data when the FarmMargin API is wired; component code does not change.
 */
const demoAdapter = {
  // NOTE: keep this the only object that references lib/demo fixtures.
  FARMS: farm.FARMS, FIELDS: farm.FIELDS, SEASONS: farm.SEASONS, INDICES: farm.INDICES, SOIL: farm.SOIL,
  OBSERVATIONS: farm.OBSERVATIONS, TASKS: farm.TASKS, WEATHER: farm.WEATHER, WARNINGS: farm.WARNINGS, SRC: farm.SRC,
  FIELD_GEOMETRY, CONTEXT_PLOTS, CANAL_POLYGON,
  ATTRIBUTION: money.ATTRIBUTION, OUTCOMES: money.OUTCOMES, COST_CATEGORIES: money.COST_CATEGORIES, CASH_OPENING: money.CASH_OPENING, CASH_SCENARIOS: money.CASH_SCENARIOS,
  margin: money.margin,
  marginPath: money.marginPath,
  MARKETS: mk.MARKETS, CROPS: mk.CROPS, BIDS: mk.BIDS, HARVEST_OPTIONS: mk.HARVEST_OPTIONS, HARVEST_CONTEXT: mk.HARVEST_CONTEXT,
  MARKET_DEFAULTS: mk.MARKET_DEFAULTS, MARKET_SOURCE: mk.MARKET_SOURCE as SourceRef, SUPPLY_SOURCE: mk.SUPPLY_SOURCE as SourceRef,
  SUPPLY_REGIONS: mk.SUPPLY_REGIONS, SUPPLY_WEEKS: mk.SUPPLY_WEEKS, MARKET_REPORT_DATES: mk.MARKET_REPORT_DATES,
  priceSeries: mk.priceSeries, forecast: mk.forecast, lastReported: mk.lastReported, netProceeds: mk.netProceeds, supplyForWeek: mk.supplyForWeek,
  PRODUCTS: inp.PRODUCTS, INVENTORY: inp.INVENTORY, SAMPLE_DOCS: inp.SAMPLE_DOCS, QUOTES: inp.QUOTES,
  checkPurchase: inp.checkPurchase, deliveredPerKg: inp.deliveredPerKg, additionalNeedG: inp.additionalNeedG,
  NOTIFICATIONS, WEATHER_CELL: farm.WEATHER_CELL, DEMO_ASOF,
  SCENARIOS: dc.SCENARIOS, GROUPS: dc.GROUPS, allocate: dc.allocate, myGroupCost: dc.myGroupCost, GUIDANCE: dc.GUIDANCE,
  SCHEMES: dc.SCHEMES, FACT_LABELS: dc.FACT_LABELS, evalRule: dc.evalRule, ACTIONS: dc.ACTIONS, NEXT_STATES: dc.NEXT, termsHash: dc.termsHash, ASK_SCRIPTS: dc.ASK_SCRIPTS,
};
export type Catalog = typeof demoAdapter;
export const catalog: Catalog = demoAdapter; // for non-component helpers
export function useCatalog(): Catalog { return demoAdapter; }
export type { HarvestOption } from "@/lib/demo/markets";
export type { SampleDoc } from "@/lib/demo/inputs";
export type { Scenario, ScenarioOption, Group, Guidance, Scheme, DemoAction, Rule, Tri } from "@/lib/demo/decide";

/** Season to report money for: the farm's season with the most recent actual sale (falls back to the selected season). */
export function useReportingSeason(): string {
  const ledger = useDemo((s) => s.ledger);
  const selected = useDemo((s) => s.seasonId);
  const seasons = useSeasons().data ?? [];
  const ids = new Set(seasons.map((s) => s.id));
  const latest = ledger.filter((x) => ids.has(x.seasonId) && x.kind === "sale" && x.basis === "actual").sort((a, b) => b.date.localeCompare(a.date))[0];
  return latest?.seasonId ?? (ids.has(selected) ? selected : seasons[0]?.id ?? selected);
}

/** The sample farm and its active season (used by "Use sample farm" actions). */
export function sampleSelection(): { farmId: string; seasonId: string } {
  const f = farm.FARMS.find((x) => x.kind === "main") ?? farm.FARMS[0]!;
  const s = farm.SEASONS.find((x) => x.farmId === f.id && x.status === "active") ?? farm.SEASONS.find((x) => x.farmId === f.id);
  return { farmId: f.id, seasonId: s?.id ?? "" };
}
