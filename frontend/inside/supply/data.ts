"use client";
/**
 * Everything the supply pages show comes through here: the sample farm's stock, shops and groups with their dates moved to today,
 * and what this phone has added. When the backend is connected, only this file changes.
 */
import { useMemo } from "react";
import { moveDay, useDemo, useMoney, useShift } from "@/grain/app/data";
import { useToday } from "@/grain/app/now";
import { allocate, GROUPS, type Group } from "@/lib/demo/decide";
import { deliveredPerKg, INVENTORY, PRODUCTS, QUOTES, SAMPLE_DOCS, type SampleDoc } from "@/lib/demo/inputs";
import type { LedgerEntry } from "@/lib/demo/types";
import { paisePerKg, type Paise } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Known, Offer } from "./judge";
import { useOwnFarm } from "../land/own";
import { shortDay } from "../words";
import { tidy } from "./say";
import { useSupply } from "./store";

export type Kind = "sack" | "pouch" | "seed" | "can";
export const GROUP_BAG_G = 45_000;
/** The rest of the sample shed: things the sample farm bought earlier in the year and still has enough of. */
const MORE = [{ productId: "shelf-potash", requiredG: 25_000, onHandG: 25_000, committedG: 0, asOf: "2026-12-05" }, { productId: "shelf-zinc", requiredG: 10_000, onHandG: 10_000, committedG: 0, asOf: "2026-12-05" }];
const SHAPE: Record<string, { kind: Kind; packG: number }> = { "prd-ins-a": { kind: "pouch", packG: 500 }, "prd-urea": { kind: "sack", packG: 45_000 }, "prd-herb-y": { kind: "can", packG: 1000 }, "shelf-potash": { kind: "sack", packG: 25_000 }, "shelf-zinc": { kind: "sack", packG: 10_000 } };
/** Plain fertilisers every shop sells under one name. */
const PLAIN = ["prd-urea", "shelf-potash", "shelf-zinc"];
/** "Urea" that the farmer wrote into the shed is the urea on the list: the same word for the same plain thing, and only then. */
export const listed = (o: { name: string; kind: Kind } | undefined, names: Record<string, string>) => (o && o.kind !== "can" ? PLAIN.find((id) => names[id]!.toLowerCase() === o.name.trim().toLowerCase()) : undefined);
/** One line of a sack is a round weight, never more than 28 of them. */
export const lineOf = (needG: number) => [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000].find((u) => needG / u <= 28) ?? 100_000;

// ---- buying with the neighbours
/** Below this many farmers a total would tell what one neighbour uses, so it stays hidden. */
export const ENOUGH_FARMERS = 5;
export function groupNow(g: Group, member: { joined: boolean; qtyKg: number } | undefined, sharing: boolean, at = 0) {
  const joined = sharing && (member ? member.joined : true);
  // the sample's own share was written down in kilograms, everything since then in the group's unit
  const said = member ? (g.unit === "bag" && member.qtyKg >= GROUP_BAG_G / 1000 ? member.qtyKg / (GROUP_BAG_G / 1000) : member.qtyKg) : g.myQty;
  const mine = joined ? said : 0, farmers = g.others.length + (joined ? 1 : 0), open = farmers >= ENOUGH_FARMERS;
  const o = g.offers[at] ?? g.offers[0]!, sum = mine + g.others.reduce((a, b) => a + b, 0), least = Math.max(g.minOrder, o.minQty);
  const goods = (o.unitPrice * mine) as Paise, share = open && mine > 0 ? allocate(o.delivery, [mine, ...g.others])[0]! : null;
  return { joined, said, mine, farmers, open, total: open ? sum : null, least, ready: open ? sum >= least && sum <= o.stock : null, offer: o, goods, share, cost: share === null ? null : ((goods + share) as Paise) };
}
export function useGroups() {
  const member = useDemo((s) => s.groupMember), sharing = useDemo((s) => s.consent.groupBuying), shift = useShift(), mine = useOwnFarm();
  return useMemo(() => (mine ? [] : GROUPS).map((g) => ({ ...g, deadline: moveDay(g.deadline, shift).slice(0, 10), offers: g.offers.map((o) => ({ ...o, expires: moveDay(o.expires, shift).slice(0, 10) })) })).map((g) => ({ g, sharing, now: (at = 0) => groupNow(g, member[g.id], sharing, at) })), [member, sharing, shift, mine]);
}

/** Days written inside a sample's words ("14 Dec") move with the farm, like its other dates. */
export function useMovedWords() { const shift = useShift(); return (x: string) => x.replace(/\b(\d{1,2}) Dec\b/g, (_, n: string) => shortDay(moveDay(`2026-12-${n.padStart(2, "0")}`, shift)).replace(" ", "\u00a0")); }
/** Changes the farmer's own share and hands back the way to undo it. */
export function setShare(id: string, joined: boolean, amount: number) { const s = useDemo.getState(), old = s.groupMember; s.setGroupMember(id, joined, amount); return () => useDemo.getState().set("groupMember", old); }

// ---- the shed
export interface Shelf { id: string; name: string; kind: Kind; wet: boolean; packG: number; needG: number; haveG: number; comingG: number; shortG: number; line: number; day: string; counted: boolean; own: boolean; group: string | null }
export function useShed(): Shelf[] {
  const { d } = useI18n(), names: Record<string, string> = d.inside.supply.names;
  const counts = useSupply((s) => s.counts), own = useSupply((s) => s.own), groups = useGroups(), shift = useShift(), farm = useOwnFarm();
  return useMemo(() => {
    const sample = (farm ? [] : [...INVENTORY.filter((i) => i.requiredG > 0), ...MORE]).map((i) => {
      const c = counts[i.productId], shape = SHAPE[i.productId]!, mate = groups.find((x) => x.g.productId === i.productId);
      const comingG = mate ? mate.now().mine * (mate.g.unit === "bag" ? GROUP_BAG_G : 1000) : i.committedG;
      return { id: i.productId, name: names[i.productId]!, ...shape, wet: shape.kind === "can", needG: c?.needG ?? i.requiredG, haveG: c?.haveG ?? i.onHandG, comingG, day: c?.day ?? moveDay(i.asOf, shift), counted: !!c, own: false, group: mate && comingG > 0 ? mate.g.id : null };
    });
    return [...sample, ...own.map((o) => ({ ...o, packG: SHAPE[listed(o, names) ?? ""]?.packG ?? 0, comingG: 0, counted: true, own: true, group: null }))]
      .map((x) => ({ ...x, shortG: Math.max(0, x.needG - x.haveG - x.comingG), line: lineOf(Math.max(x.needG, x.haveG + x.comingG)) }))
      .sort((a, b) => Number(b.shortG > 0) - Number(a.shortG > 0));
  }, [counts, own, groups, shift, names, farm]);
}

// ---- what the shops ask
export interface Shop { id: string; productId: string; shop: string; packG: number; price: Paise; delivery: Paise; until: string | null; own: boolean; credit: boolean; terms: string; quality: string; perKg: Paise; /** why it is left out of the comparison */ not: "late" | "loose" | "different" | null }
export function useShops(productId: string): Shop[] {
  const { d } = useI18n(), names: Record<string, string> = d.inside.supply.names, own = useSupply((s) => s.own);
  const mine = useSupply((s) => s.quotes), shift = useShift(), today = useToday(), farm = useOwnFarm();
  return useMemo(() => {
    const thing = (id: string) => listed(own.find((o) => o.id === id), names) ?? id, it = thing(productId);
    return [
    ...QUOTES.filter((q) => !farm && q.productId === productId).map((q): Shop => { const until = moveDay(q.validTo, shift).slice(0, 10); return { id: q.id, productId, shop: tidy(q.seller.en), packG: q.packG * q.packs, price: q.price, delivery: q.delivery, until, own: false, credit: false, terms: q.terms.en, quality: q.quality, perKg: deliveredPerKg(q), not: !q.comparable ? "different" : until < today ? "late" : null }; }),
    ...mine.filter((q) => thing(q.productId) === it).map((q): Shop => ({ id: q.id, productId, shop: q.shop, packG: q.packG, price: q.price as Paise, delivery: q.delivery as Paise, until: q.until, own: true, credit: q.credit, terms: "", quality: "", perKg: paisePerKg((q.price + q.delivery) as Paise, q.packG), not: !q.sealed ? "loose" : q.until && q.until < today ? "late" : null })),
    ];
  }, [mine, own, names, productId, shift, today, farm]);
}
/** What it really costs to bring home at least this much: whole packs, delivery once. */
export function cover(o: Pick<Shop, "packG" | "price" | "delivery">, needG: number) {
  const packs = Math.max(1, Math.ceil(needG / o.packG)), goods = (o.price * packs) as Paise, total = (goods + o.delivery) as Paise, g = packs * o.packG;
  return { packs, goods, total, g, extraG: g - needG, perKg: paisePerKg(total, g) };
}
/** The cheapest way to buy this much among the shops that can be compared. */
export const cheapest = (shops: Shop[], needG: number) => shops.filter((s) => !s.not).map((s) => ({ s, c: cover(s, needG) })).sort((a, b) => a.c.total - b.c.total || a.c.extraG - b.c.extraG)[0] ?? null;

// ---- what is known for the purchase check
export interface Product { id: string; name: string; kind: Kind; wet: boolean; packG: number }
export function useProducts(): Product[] {
  const { d } = useI18n(), names: Record<string, string> = d.inside.supply.names, pack = useSupply((s) => s.pack), farm = useOwnFarm(), own = useSupply((s) => s.own);
  return useMemo(() => [
    ...(pack ? [{ id: "pack", name: pack.name, kind: pack.wet ? "can" as const : "pouch" as const, wet: pack.wet, packG: pack.packG ?? 0 }] : []),
    ...(farm ? own.map((o) => ({ id: o.id, name: o.name, kind: o.kind, wet: o.wet, packG: SHAPE[listed(o, names) ?? ""]?.packG ?? 0 })) : []),
    ...(farm ? PLAIN.filter((id) => !own.some((o) => listed(o, names) === id)) : ["prd-ins-a", "prd-urea", "shelf-potash", "shelf-zinc", "prd-herb-y"]).map((id) => ({ id, name: names[id]!, ...SHAPE[id]!, wet: SHAPE[id]!.kind === "can" })),
  ], [names, pack, farm, own]);
}
/** Identity and rule. Only the sample list and a pack the Eye has read are known; anything else is not guessed. */
export function useKnown(id: string): Known {
  const { d } = useI18n(), pack = useSupply((s) => s.pack), own = useSupply((s) => s.own);
  const productId = listed(own.find((o) => o.id === id), d.inside.supply.names) ?? id;
  if (productId === "pack" && pack) return { found: pack.found, rule: pack.rule, photo: true };
  if (productId.startsWith("shelf-")) return { found: "yes", rule: "ALLOW" };
  const p = PRODUCTS.find((x) => x.id === productId);
  return p && p.registration === "verified-sample" ? { found: "yes", rule: p.restriction } : { found: "no", rule: "UNKNOWN" };
}
/** Prices to hold this one against: the shops, and for a group's product what buying together costs. */
export function useOffers(productId: string): Offer[] {
  const { d } = useI18n(), group = d.inside.supply.groupShop;
  const shops = useShops(productId), groups = useGroups();
  return useMemo(() => {
    const mate = groups.find((x) => x.g.productId === productId), now = mate?.now();
    const together = now?.cost && now.ready ? [{ shop: group, perKg: paisePerKg(now.cost, now.mine * (mate!.g.unit === "bag" ? GROUP_BAG_G : 1000)) }] : [];
    return [...shops.filter((s) => !s.not).map((s) => ({ shop: s.shop, perKg: s.perKg })), ...together];
  }, [shops, groups, productId, group]);
}

// ---- bills
export const inWords = (e: LedgerEntry) => e.description.en.replace(/\s*[(—].*$/, "");
export interface Bill extends Omit<SampleDoc, "date"> { date: string; twin: { what: string; amount: number; day: string } | null }
/** The sample bills with their days moved, and the entry each one may already be. */
export function useBills(): Bill[] {
  const shift = useShift(), ledger = useMoney(), farm = useOwnFarm();
  return useMemo(() => (farm ? [] : SAMPLE_DOCS).map((b) => {
    const date = moveDay(b.date, shift);
    const e = ledger.find((x) => x.status === "posted" && (x.id === b.duplicateOf || (!!b.invoice && x.description.en.includes(b.invoice))));
    return { ...b, date, seller: tidy(b.seller), fields: b.fields.map((f) => (f.key === "date" ? { ...f, value: date } : f.key === "seller" ? { ...f, value: tidy(f.value) } : f.key === "product" ? { ...f, value: tidy(f.value).replace(/^Herbicide/, "Weedkiller") } : f)), twin: e ? { what: inWords(e), amount: e.amount, day: e.date } : null };
  }), [shift, ledger, farm]);
}
/** An entry in the ledger that may be this very purchase: the same bill number, or the same sum on the same day. */
export function useTwin(x: { invoice?: string; billId?: string; total: number | null; day?: string }) {
  const ledger = useMoney(), bills = useBills(), apart = useSupply((s) => (x.billId ? !!s.bills[x.billId]?.apart : false));
  return useMemo(() => {
    if (apart) return null; // the farmer has said so on the bill itself
    const known = bills.find((b) => b.id === x.billId)?.twin;
    if (known) return { what: known.what, day: known.day };
    const e = ledger.find((l) => l.status === "posted" && l.kind === "expense" && l.basis === "actual" && ((!!x.invoice && x.invoice.length > 2 && l.description.en.includes(x.invoice)) || (x.total !== null && x.total > 0 && !!x.day && l.date === x.day && l.amount === x.total)));
    return e ? { what: inWords(e), day: e.date } : null;
  }, [ledger, bills, apart, x.billId, x.invoice, x.total, x.day]);
}
