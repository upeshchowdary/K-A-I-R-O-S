"use client";
/** The figures behind the business half of Today. Sample farm now; the backend later changes only this file. */
import { useMemo } from "react";
import { moveDay, useFields, useHealth, useJobs, useMoney, useNotes, useShift, useWeather } from "@/grain/app/data";
import { daysTo, useToday } from "@/grain/app/now";
import { HARVEST_CONTEXT, HARVEST_OPTIONS, MARKETS, netProceeds, priceSeries } from "@/lib/demo/markets";
import { COST_CATEGORIES, margin } from "@/lib/demo/money";
import type { LedgerEntry } from "@/lib/demo/types";
import { useMoved } from "../today/data";

const SEASON = "ssn-kharif-2026";
const R = (paise: number) => paise / 100;
const counts = (e: LedgerEntry) => e.seasonId === SEASON && (e.kind === "sale" || e.kind === "expense");
export interface MoneyPoint { day: string; net: number; what: string[] }

export function useSeasonBoard() {
  const money = useMoney();
  const today = useToday();
  return useMemo(() => {
    const m = margin(money, SEASON);
    const walk = (rows: LedgerEntry[], from: number) => {
      const out: MoneyPoint[] = [];
      let net = from;
      for (const e of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
        net += e.kind === "sale" ? R(e.amount) : -R(e.amount);
        const last = out.at(-1);
        const text = e.description.en.replace(/\s*[(—].*$/, "");
        if (last?.day === e.date) { last.net = net; last.what.push(text); } else out.push({ day: e.date, net, what: [text] });
      }
      return out;
    };
    // an entry made twice and then taken back is one non-event, not two steps
    const done = walk(money.filter((e) => counts(e) && e.basis === "actual" && e.status === "posted"), 0);
    const now = done.at(-1)!;
    const plan = walk(money.filter((e) => counts(e) && e.basis === "planned"), now.net);
    const sale = money.find((e) => counts(e) && e.basis === "planned" && e.kind === "sale");
    const end = plan.at(-1);
    const perQ = sale?.qty ? R(sale.amount) / sale.qty : 0;
    const [lo, hi] = HARVEST_CONTEXT.expectedRangeQ;
    const range = end && sale?.qty ? [end.net - (sale.qty - lo) * perQ, end.net + (hi - sale.qty) * perQ] as const : null;
    const loan = money.find((e) => e.kind === "loan-repayment" && e.basis === "committed" && e.date >= today);
    const costs = COST_CATEGORIES.map((id) => ({ id: id as string, amount: R(m.costs[id]) })).filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount);
    return { sold: R(m.revenue), spent: R(m.totalCost), left: R(m.net), done, plan, end: end ?? null, range, costs, loan: loan ? { amount: R(loan.amount), day: loan.date, days: daysTo(today, loan.date) } : null };
  }, [money, today]);
}

const WAY: Record<string, string> = { "ho-a": "guntur", "ho-b": "tenali", "ho-c": "mill", "ho-d": "store" };
export function useWaysToSell() {
  const shift = useShift();
  return useMemo(() => HARVEST_OPTIONS.map((o) => { const n = netProceeds(o); return { id: WAY[o.id] ?? o.id, day: moveDay(o.saleDate, shift), price: R(o.pricePerQ), kept: R(n.net), cost: R(n.costs), gross: R(n.gross) }; }).sort((a, b) => b.kept - a.kept), [shift]);
}

export function useYardPrices() {
  const shift = useShift();
  return useMemo(() => MARKETS.map((m) => ({ id: m.id, name: m.name.en.replace(/ sample mandi$/, ""), km: m.distanceKm, days: priceSeries(m.id).map((p) => ({ day: moveDay(p.date, shift), price: p.status === "reported" && p.modal ? R(p.modal) : null })) })).sort((a, b) => (b.days.findLast((x) => x.price)?.price ?? 0) - (a.days.findLast((x) => x.price)?.price ?? 0)), [shift]);
}

export function useFieldRows() {
  const fields = useFields();
  const health = useHealth();
  const notes = useNotes();
  const jobs = useJobs();
  const [moved] = useMoved();
  const today = useToday();
  return useMemo(() => fields.map((f) => {
    const seen = health.filter((h) => h.fieldId === f.id && h.index === "NDVI").sort((a, b) => a.date.localeCompare(b.date));
    const note = notes.find((n) => n.fieldId === f.id && !notes.some((x) => x.correctionOf === n.id));
    return { id: f.id, name: f.name.en, acres: f.areaAcres, marked: !!f.ring, untold: !!f.untold, crop: f.crop?.en ?? null, stage: f.stage, day: f.transplantDate ? daysTo(f.transplantDate, today) : null, seen: seen.map((h) => ({ day: h.date, value: h.value ?? null })), last: note ? { kind: note.type.en, value: `${note.value}${note.unit === "%" ? "%" : note.unit ? ` ${note.unit}` : ""}` } : null, next: (() => { const j = jobs.find((x) => x.fieldId === f.id && x.status !== "done"); return j ? { id: j.id, title: j.title.en, when: moved[j.id] ?? Date.parse(j.due.slice(0, 10) + "T06:00:00+05:30") } : null; })() };
  }), [fields, health, notes, jobs, moved, today]);
}

export function useWeekAhead() {
  const w = useWeather();
  const today = useToday();
  return useMemo(() => ({ status: w.status, reload: w.reload, days: (w.data?.days ?? []).filter((d) => d.date >= today && d.tMin != null && d.tMax != null).slice(0, 7) as { date: string; tMin: number; tMax: number; rainMm: number | null; rainProb: number | null; windKmh: number | null }[] }), [w, today]);
}
