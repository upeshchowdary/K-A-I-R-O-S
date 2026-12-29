"use client";
/** Every figure on the dashboard. The farm, its money and its stock are samples; the weather is live. Connecting the backend changes only this file. */
import { useMemo } from "react";
import { moveDay, useMoney, usePrices, useShift, useWeather } from "@/grain/app/data";
import { addDays, daysTo, useNow, useToday } from "@/grain/app/now";
import { BIDS, HARVEST_CONTEXT, HARVEST_OPTIONS, netProceeds } from "@/lib/demo/markets";
import { CASH_OPENING, COST_CATEGORIES } from "@/lib/demo/money";
import { BAG_KG, SUPPORT, SUPPORT_SALE } from "@/lib/demo/support";
import type { LedgerEntry } from "@/lib/demo/types";
import { bookSeason, useMarked, useOwnFarm } from "../land/own";
import { cheapest, useShed, useShops } from "../supply/data";
import { around, NEAR, splitOdd } from "../trade/mandi";
import { tabOf, useSlips } from "../supply/slipdata";
import { hourStart } from "../words";
import { wetness, type Wet } from "./wet";

export type SeasonId = "ssn-kharif-2026" | "ssn-rabi-2026";
export const SEASONS: { id: SeasonId; name: string }[] = [{ id: "ssn-kharif-2026", name: "Kharif 2026" }, { id: "ssn-rabi-2026", name: "Rabi 2026–27" }];
const R = (paise: number) => paise / 100;
export interface Month { month: string; sales: number; costs: number; planSales: number; planCosts: number }
export interface Point { day: string; value: number; what?: string[] }
const trade = (e: LedgerEntry) => e.kind === "sale" || e.kind === "expense";
const words = (e: LedgerEntry) => e.description.en.replace(/\s*[(—].*$/, "");
const byDay = (a: LedgerEntry, b: LedgerEntry) => a.date.localeCompare(b.date);
function walk(rows: LedgerEntry[], from: number, sign: (e: LedgerEntry) => number): Point[] {
  const out: Point[] = [];
  let v = from;
  for (const e of [...rows].sort(byDay)) { v += sign(e) * R(e.amount); const l = out.at(-1); if (l?.day === e.date) { l.value = v; l.what!.push(words(e)); } else out.push({ day: e.date, value: v, what: [words(e)] }); }
  return out;
}

export type Books = ReturnType<typeof useBooks>;
export function useBooks(of: SeasonId) {
  const money = useMoney(), own = useOwnFarm(), season = bookSeason(of);
  const today = useToday();
  return useMemo(() => {
    const mine = money.filter((e) => e.seasonId === season);
    // an entry made twice and then taken back is one non-event
    const real = mine.filter((e) => e.basis === "actual" && e.status === "posted" && trade(e));
    const plan = mine.filter((e) => e.basis !== "actual" && trade(e));
    const net = (e: LedgerEntry) => (e.kind === "sale" ? 1 : -1);
    const profit = walk(real, 0, net);
    const now = profit.at(-1)?.value ?? 0;
    const planned = walk(plan, now, net);
    const sales = real.filter((e) => e.kind === "sale");
    const spends = real.filter((e) => e.kind === "expense");
    const sold = sales.reduce((a, e) => a + R(e.amount), 0);
    const spent = spends.reduce((a, e) => a + R(e.amount), 0);
    const quintal = sales.reduce((a, e) => a + (e.qty ?? 0), 0);
    const sale = plan.find((e) => e.kind === "sale");
    const perQ = sale?.qty ? R(sale.amount) / sale.qty : 0;
    const end = planned.at(-1);
    const range = !own && end && sale?.qty ? ([end.value - (sale.qty - HARVEST_CONTEXT.expectedRangeQ[0]) * perQ, end.value + (HARVEST_CONTEXT.expectedRangeQ[1] - sale.qty) * perQ] as const) : null;

    // cash belongs to the farm, whatever season is chosen: everything promised or planned from today on, never a subsidy that has not come
    const ahead = money.filter((e) => e.basis !== "actual" && e.kind !== "subsidy" && e.date >= today);
    const inHand = own ? 0 : R(CASH_OPENING.amount);
    const cash: Point[] = [{ day: today, value: inHand, what: [] }, ...walk(ahead, inHand, (e) => (e.kind === "sale" || e.kind === "loan-receipt" ? 1 : -1))];
    const low = cash.reduce((a, p) => (p.value < a.value ? p : a));
    const loan = money.find((e) => e.kind === "loan-repayment" && e.date >= today);
    const before = loan ? inHand + ahead.filter((e) => e.id !== loan.id && e.date <= loan.date).reduce((a, e) => a + (e.kind === "sale" || e.kind === "loan-receipt" ? 1 : -1) * R(e.amount), 0) : 0;
    const month = addDays(today, -30);
    const recent = (rows: LedgerEntry[]) => rows.filter((e) => e.date > month).reduce((a, e) => a + R(e.amount), 0);
    // the day the season's profit rose above nothing and stayed there
    const under = profit.findLastIndex((p) => p.value < 0);
    const since = now > 0 && under >= 0 ? profit[under + 1]?.day ?? null : null;

    const months = new Map<string, Omit<Month, "month">>();
    for (const e of [...real, ...plan]) { const m = e.date.slice(0, 7); const x = months.get(m) ?? { sales: 0, costs: 0, planSales: 0, planCosts: 0 }; x[e.basis === "actual" ? (e.kind === "sale" ? "sales" : "costs") : e.kind === "sale" ? "planSales" : "planCosts"] += R(e.amount); months.set(m, x); }
    const keys = [...months.keys()].sort();
    const all: Month[] = [];
    if (keys.length) for (let d = `${keys[0]}-01`; d.slice(0, 7) <= keys.at(-1)!; d = `${addDays(d, 32).slice(0, 7)}-01`) all.push({ month: d.slice(0, 7), ...(months.get(d.slice(0, 7)) ?? { sales: 0, costs: 0, planSales: 0, planCosts: 0 }) });

    const planSold = plan.filter((e) => e.kind === "sale").reduce((a, e) => a + R(e.amount), 0);
    const parts = COST_CATEGORIES.map((id) => ({ id: id as string, spent: spends.filter((e) => e.category === id).reduce((a, e) => a + R(e.amount), 0), planned: plan.filter((e) => e.kind === "expense" && e.category === id).reduce((a, e) => a + R(e.amount), 0) })).filter((c) => c.spent + c.planned > 0).sort((a, b) => b.spent + b.planned - a.spent - a.planned);
    return {
      profit, planned, range, now, sold, spent, quintal, months: all, parts, since, planSold, planSpent: plan.filter((e) => e.kind === "expense").reduce((a, e) => a + R(e.amount), 0),
      sales: walk(sales, 0, () => 1), salesAhead: walk(plan.filter((e) => e.kind === "sale"), sold, () => 1), spends: walk(spends, 0, () => 1), spendsAhead: walk(plan.filter((e) => e.kind === "expense"), spent, () => 1),
      events: [...real, ...plan].map((e) => ({ day: e.date, sale: e.kind === "sale", amount: R(e.amount), plan: e.basis !== "actual" })),
      perBag: quintal ? { cost: Math.round(perBag((spent + plan.filter((e) => e.kind === "expense").reduce((a, e) => a + R(e.amount), 0)) / (quintal + (sale?.qty ?? 0)))), price: Math.round(perBag(sold / quintal)) } : null,
      recent: { profit: recent(sales) - recent(spends), sold: recent(sales), spent: recent(spends) },
      bills: { have: real.filter((e) => e.proof === "verified-receipt").length, all: real.length },
      /** set by Home.tsx: nobody has counted the cash */ unknownCash: false as boolean,
      cash, inHand, low, loan: loan ? { amount: R(loan.amount), day: loan.date, days: daysTo(today, loan.date), have: before, covered: before >= R(loan.amount) } : null,
      missing: sales.find((e) => e.proof !== "verified-receipt") ?? null,
      entries: [...real].sort((a, b) => b.date.localeCompare(a.date)).map((e) => ({ id: e.id, day: e.date, what: words(e), kind: e.kind, category: e.category as string, bill: e.proof === "verified-receipt", amount: net(e) * R(e.amount) })),
    };
  }, [money, season, today, own]);
}

/** What the shed holds, counted by the farmer where they did, and the cheapest way to cover what is short. The short ones come first. */
export function useStock() {
  const shed = useShed().filter((x) => x.needG > 0).sort((a, b) => b.shortG / b.needG - a.shortG / a.needG);
  const first = shed.find((x) => x.shortG > 0), shops = useShops(first?.id ?? "");
  const deal = first ? cheapest(shops, first.shortG) : null;
  return shed.slice(0, 3).map((x) => ({ id: x.id, name: x.name, wet: x.wet, need: x.needG / 1000, have: x.haveG / 1000, coming: x.comingG / 1000, short: x.shortG / 1000, buy: deal && x.id === first?.id ? { seller: deal.s.shop, n: deal.c.packs, pack: deal.s.packG / 1000, total: R(deal.c.total) } : null }));
}

const WAY: Record<string, string> = { "ho-a": "guntur", "ho-b": "tenali", "ho-c": "mill", "ho-d": "store" };
const BAGS = (quintal: number) => (quintal * 100) / BAG_KG;
export const perBag = (perQuintal: number) => (perQuintal * BAG_KG) / 100;
export const support = { price: R(SUPPORT.common), gradeA: R(SUPPORT.gradeA), season: SUPPORT.season, water: SUPPORT.maxMoisturePct, url: SUPPORT.url };
export function useWays() {
  const shift = useShift(), own = useOwnFarm();
  return useMemo(() => {
    if (own) return []; // the sample's harvest, offers and lorry prices say nothing about this farm; its own ways are in ../trade/data.ts
    // a buyer's offer has a last day; one that ends before the grain can be there is no offer, however good
    const offer = moveDay(BIDS["mkt-tenali"]?.[0]?.validTo.slice(0, 10) ?? "9999-12-31", shift);
    // the government centre buys only dry grain: the weight that leaves with the water is part of the sum
    const wet = HARVEST_CONTEXT.moisturePct, dry = SUPPORT.maxMoisturePct;
    const lossDry = Math.max(0, 1 - (100 - wet) / (100 - dry)), q = Math.round(HARVEST_CONTEXT.expectedQ * (1 - lossDry) * 100) / 100, gross = R(Math.round(q * SUPPORT.common)), cost = R(SUPPORT_SALE.transport) + R(SUPPORT_SALE.drying);
    const govt = { id: "govt", day: addDays(moveDay(HARVEST_CONTEXT.window[0], shift), SUPPORT_SALE.daysAfterHarvest), price: R(SUPPORT.common), kept: gross - cost, cost, gross, quintal: q, loss: Math.round(lossDry * 1000) / 10, basis: "support", parts: [{ id: "transport", value: R(SUPPORT_SALE.transport) }, { id: "drying", value: R(SUPPORT_SALE.drying) }] };
    return [govt, ...HARVEST_OPTIONS.map((o) => {
    const n = netProceeds(o);
    const parts = [["transport", o.transport], ["fees", o.fees], ["storage", o.storage], ["drying", o.drying], ["grade", -o.gradeAdj]] as const;
    return { id: WAY[o.id] ?? o.id, day: moveDay(o.saleDate, shift), price: R(o.pricePerQ), kept: R(n.net), cost: R(n.costs), gross: R(n.gross), quintal: o.expectedQ / 100, loss: o.lossPct, basis: o.priceBasis as string, parts: parts.filter(([, v]) => v !== 0).map(([id, v]) => ({ id: id as string, value: R(v) })) };
    })].map((w) => ({ ...w, bags: BAGS(w.quintal), keptBags: BAGS(w.quintal) * (w.kept / w.gross), ends: w.id === "mill" ? offer : null, over: w.id === "mill" && offer < w.day })).sort((a, b) => Number(a.over) - Number(b.over) || b.kept - a.kept);
  }, [shift, own]);
}
export type Way = ReturnType<typeof useWays>[number];

/** Orders and requests that wait for the farmer's word. */
export function useWaiting() {
  return useSlips().filter((x) => tabOf(x.state) === "wait").map((x) => ({ id: x.id, title: x.title, total: R(x.total), to: x.to }));
}

export function useHours() {
  const w = useWeather(), from = hourStart(useNow().getTime());
  return useMemo(() => ({ status: w.status, reload: w.reload, now: w.data?.current ?? null, window: w.spray, hours: (w.data?.hourly ?? []).slice(0, 48).map((h, i) => ({ t: Date.parse(h.time), temp: h.tempC, rain: h.rainProb, cloud: h.cloudPct ?? null, wind: h.windKmh ?? null, ok: !!w.ok[i] })).filter((h) => h.t >= from) }), [w, from]);
}

export { wetness };
export type { Wet };
/** The next ten days, and how long it stays dry. */
export function useDaysAhead() {
  const w = useWeather();
  const today = useToday();
  return useMemo(() => {
    const days = (w.data?.days ?? []).flatMap((d) => (d.date >= today && d.rainMm !== null ? [{ day: d.date, max: d.tMax, min: d.tMin, mm: d.rainMm, chance: d.rainProb ?? null, wet: wetness(d.rainMm) }] : [])).slice(0, 10); // a day whose rain is not known is not a dry day
    const first = days.findIndex((d) => d.wet);
    return { days, dry: first < 0 ? days.length : first, rain: first < 0 ? null : days[first]!, lastDry: first > 0 ? days[first - 1]!.day : null };
  }, [w.data, today]);
}

/** The districts round the farm, whose mandis a hired tractor can reach. Null on an own farm until a field says where it lies: then nothing may be called near. */
export function useNear(): string[] | null {
  const own = useOwnFarm(), lands = useMarked();
  return useMemo(() => (own ? around(lands.map((l) => l.place?.district)) : NEAR), [own, lands]);
}
export interface MandiPrice { id: string; name: string; district: string; day: string; low: number; now: number; high: number }
/** Today's paddy prices from the government's own mandi report, a mandi once, its newest day first and then its best grade. Rupees a quintal.
 *  `all`: the mandis near the farm, or the whole state (`state`) while nobody knows where the farm is (`near` false). */
export function useLivePaddy() {
  const m = usePrices(), near = useNear();
  return useMemo(() => {
    const by = new Map<string, MandiPrice>();
    for (const r of m.rows) {
      const day = r.reportedDay ?? m.data?.day;
      if (!r.crop.startsWith("paddy") || !day) continue;
      const [low, now, high] = [r.min, r.modal, r.max].map(Number) as [number, number, number];
      if (![low, now, high].every((v) => Number.isFinite(v) && v > 0)) continue;
      const old = by.get(r.id);
      if (old && (old.day > day || (old.day === day && old.now >= now))) continue;
      by.set(r.id, { id: r.id, name: r.market.replace(/ APMC$/, "").replace(/\s*\(.*$/, ""), district: r.district, day, low: Math.min(low, now), now, high: Math.max(high, now) });
    }
    // a slip of the pen may not lead the page
    const state = splitOdd([...by.values()]).good.sort((a, b) => b.now - a.now || a.name.localeCompare(b.name)), all = near ? state.filter((r) => near.includes(r.district)) : state;
    return { all, state, near: !!near, status: m.status, reload: m.reload, day: all.reduce((d, r) => (r.day > d ? r.day : d), "") };
  }, [m, near]);
}
