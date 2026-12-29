"use client";
/**
 * What Ask KAIROS is told about the farm with each question. Every figure is counted by the same sums as on the pages, so an
 * answer and a page never disagree. On the farmer's own farm nothing of the sample farm goes along.
 */
import { moveDay, near, SAMPLE_DAY } from "@/grain/app/data";
import { dayIN, daysTo } from "@/grain/app/now";
import { placesOf } from "@/inside/land/cut";
import { aged, bookSeason, fieldOf, OWN } from "@/inside/land/own";
import { readLand } from "@/inside/maps/land";
import { GROUP_BAG_G, groupNow } from "@/inside/supply/data";
import { useSupply } from "@/inside/supply/store";
import { useTrade } from "@/inside/trade/store";
import { cashInHand, moneyAhead, walkCash, type Move } from "@/inside/trade/sums";
import { catalog } from "@/lib/data";
import { GROUPS } from "@/lib/demo/decide";
import { INVENTORY } from "@/lib/demo/inputs";
import { CASH_OPENING, LEDGER_SEED } from "@/lib/demo/money";
import { lt, type Field, type LedgerEntry } from "@/lib/demo/types";
import { supply as supplyWords } from "@/lib/i18n/inside-supply";
import { useMapControl } from "@/lib/maps/mapControlStore";
import { cleanAnswers, shareable } from "@/lib/schemes/facts";
import { useDemo } from "@/lib/store";
import type { CashView, ClientSnapshot } from "./types";

/** The calendar day in India. What a person writes down belongs to the day they write it. */
export const todayIn = () => dayIN(Date.now());
const SEEDS = new Set(LEDGER_SEED.map((e) => e.id)), BOOK = new Set(["ssn-kharif-2026", "ssn-rabi-2026"]);
/** As on the Cash flow page: "the buyer pays late" means five weeks. */
const LATE_DAYS = 35;

/** The fields of the farm that is open now, the same ones the pages list. */
export function farmFields(): Field[] {
  const { farmId, customFields: typed } = useDemo.getState(), today = todayIn(), customFields = typed.map((f) => aged(f, today));
  if (farmId !== OWN.farmId) { const ids = catalog.FARMS.find((f) => f.id === farmId)?.fieldIds ?? []; return [...catalog.FIELDS.filter((f) => ids.includes(f.id)), ...customFields.filter((f) => f.farmId === farmId)]; }
  const lands = readLand(), marked = new Set(lands.map((l) => l.id));
  return [...lands.map((l) => fieldOf(l, today)), ...customFields.filter((f) => !marked.has(f.id))];
}

/** Only paddy's stages are known from its planting day. For another crop, or a field nobody has told about, the pages name none either. */
const stageOf = (f: Field) => (f.untold ? "not recorded" : f.crop && f.stage === "tillering" && !/^(?:paddy|rice)/i.test(f.crop.en) ? "growing" : f.stage);

/** Jobs put off to another day, by hand, on the Jobs page. */
function movedJobs(): Record<string, string> {
  try { return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem("kairos-moved") ?? "{}") as Record<string, number>).filter(([, at]) => Number.isFinite(at)).map(([id, at]) => [id, dayIN(at)])); } catch { return {}; }
}

function cashNow(book: LedgerEntry[], own: boolean, today: string): ClientSnapshot["cash"] {
  const { due, paid, count } = useTrade.getState(), rows = book.filter((e) => BOOK.has(e.seasonId)), debt = { due, paid };
  const inHand = cashInHand(rows, debt, count, own ? 0 : CASH_OPENING.amount, today);
  const view = (moves: Move[]): CashView => { const steps = walkCash(inHand, moves), low = steps.reduce((a, p) => (p.left < a.left ? p : a), { day: today, left: inHand }); return { end: steps.at(-1)?.left ?? inHand, low: low.left, lowDay: low.day, outDay: inHand < 0 ? today : steps.find((p) => p.left < 0)?.day ?? null }; };
  const plan = moneyAhead(rows, debt, today), sale = plan.filter((m) => m.kind === "sale").reduce<Move | null>((a, m) => (a && a.paise >= m.paise ? a : m), null);
  return { inHand: own && !count ? null : inHand, plan: view(plan), late: sale ? view(moneyAhead(rows, debt, today, { id: sale.id, days: LATE_DAYS })) : null };
}

export function buildClientSnapshot(): ClientSnapshot {
  const st = useDemo.getState(), stock = useSupply.getState(), own = st.farmId === OWN.farmId, today = todayIn(), shift = daysTo(SAMPLE_DAY, today);
  // the sample farm's days move with the calendar, on the pages and here
  const book = own ? st.ledger.filter((x) => !SEEDS.has(x.id)).map((x) => ({ ...x, seasonId: bookSeason(x.seasonId) })) : st.ledger.map((x) => (SEEDS.has(x.id) ? { ...x, date: moveDay(x.date, shift) } : x));
  const groups = own ? [] : GROUPS.map((g) => ({ g, now: groupNow(g, st.groupMember[g.id], st.consent.groupBuying) }));
  const place = own ? placesOf(readLand())[0] : undefined, at = place?.lands.find((l) => l.place)?.place, moved = movedJobs(), map = useMapControl.getState().telemetry;
  return {
    ...(own ? { own } : {}),
    ...(place ? { here: { ...near(place.at), name: at?.village ?? at?.mandal ?? at?.district ?? null } } : {}),
    shed: [
      ...(own ? [] : INVENTORY.filter((i) => i.requiredG > 0).map((i) => {
        const c = stock.counts[i.productId], mate = groups.find((x) => x.g.productId === i.productId), coming = mate ? mate.now.mine * (mate.g.unit === "bag" ? GROUP_BAG_G : 1000) : i.committedG;
        return { id: i.productId, name: (supplyWords.names as Record<string, string>)[i.productId] ?? i.productId, haveKg: (c?.haveG ?? i.onHandG) / 1000, needKg: (c?.needG ?? i.requiredG) / 1000, comingKg: coming / 1000 };
      })),
      ...stock.own.map((x) => ({ name: x.name, haveKg: x.haveG / 1000, needKg: x.needG / 1000 })),
    ].slice(0, 40),
    groups: groups.map(({ g, now }) => ({ id: g.id, joined: now.joined, mine: now.mine, total: now.total, least: now.least, ready: now.ready, costPaise: now.cost })),
    cash: cashNow(book, own, today),
    ledgerCount: book.length,
    // on the farmer's own farm the fields marked on the map count too
    customFields: (own ? farmFields() : st.customFields.filter((f) => f.farmId === st.farmId)).slice(0, 60).map((f) => ({ id: f.id, name: lt(f.name, "en"), areaAcres: f.areaAcres, crop: f.crop ? lt(f.crop, "en") : null, stage: stageOf(f), seasonId: f.seasonId })),
    localTasks: st.localTasks.slice(-300).map((t) => ({ id: t.id, fieldId: t.fieldId, title: t.title, due: moved[t.id] ?? t.due, status: st.taskStatus[t.id] ?? "todo" })),
    movedJobs: moved,
    taskStatus: st.taskStatus,
    observations: st.observations.slice(-300),
    localLedger: book.slice(-5000).map((x) => ({ id: x.id, seasonId: x.seasonId, date: x.date, kind: x.kind, basis: x.basis, category: x.category, amount: x.amount, status: x.status, description: lt(x.description, "en"), proof: x.proof })),
    // tax, job, pension and caste answers stay on the phone: only the fact that they were answered is sent
    schemeFacts: shareable(cleanAnswers(st.schemeFacts._known)),
    groupMember: st.groupMember,
    bookmarks: st.bookmarks.slice(0, 200),
    actionStates: Object.fromEntries(Object.entries(st.actions).map(([id, rec]) => [id, rec.state])),
    seasonNotes: st.seasonNotes,
    customScenariosCount: st.customScenarios.length,
    mapTelemetry: {
      center: map.center, zoom: map.zoom, baseStyle: map.baseStyle, activeLayers: map.activeLayers, satelliteProvider: map.satelliteProvider,
      selectedField: map.selectedField ? { id: map.selectedField.id, name: map.selectedField.name, centroid: map.selectedField.centroid, bbox: map.selectedField.bbox, areaAcres: map.selectedField.areaAcres, crop: map.selectedField.crop } : null,
    },
  };
}
