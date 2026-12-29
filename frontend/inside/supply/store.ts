"use client";
/**
 * What the supply pages keep on this phone: counted stock, past checks, other shops' prices, bills and slips.
 * Read back through a schema, so an old or broken line is left out instead of breaking a page.
 * `clearSupply` empties it; the Settings page calls it together with the sample farm's own reset.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { z } from "zod";
import { useDemo } from "@/lib/store";

const text = (n: number) => z.string().max(n);
// wider than what the forms let through (MOST_G and MOST_PAISE in judge.ts), so a sum of two allowed figures is never refused here
const paise = z.number().int().min(0).max(1e14);
const gram = z.number().int().min(0).max(1e11);
const count = z.object({ haveG: gram, needG: gram, day: text(10) });
const own = z.object({ id: text(40), name: text(60), kind: z.enum(["sack", "pouch", "seed", "can"]), wet: z.boolean(), haveG: gram, needG: gram, day: text(10) });
const line = text(80); // a corrected line of a bill comes in as long as it was typed
const form = z.object({ productId: text(60), other: line, size: line, unit: z.enum(["g", "kg", "ml", "l"]), packs: line, price: line, noPrice: z.boolean(), delivery: line, mrp: line, expires: line, credit: z.boolean(), need: line, invoice: line.optional(), billId: text(40).optional(), shop: line.optional(), day: line.optional() });
const val = z.union([text(500), z.object({ g: z.number() }), z.object({ p: z.number() })]);
const past = z.object({ id: text(40), day: text(10), name: text(80), wet: z.boolean(), answer: text(30), form, seals: z.array(z.object({ id: z.enum(["product", "rules", "need", "price"]), state: z.enum(["good", "look", "stop", "open"]), why: text(20), v: z.record(text(12), val) })).length(4), buyingG: gram.nullable(), total: paise.nullable(), perKg: paise.nullable(), bought: z.boolean().optional() });
const quote = z.object({ id: text(40), productId: text(60), shop: text(60), packG: gram, price: paise, delivery: paise, until: text(10).nullable(), sealed: z.boolean(), credit: z.boolean(), day: text(10) });
const bill = z.object({ values: z.record(text(12), text(80)), none: z.array(text(12)).max(12), state: z.enum(["read", "right", "rejected"]), apart: z.boolean().optional() });
const mine = z.object({ id: text(40), day: text(10), name: text(80), photo: z.boolean() });
const slip = z.object({ id: text(40), day: text(10), from: z.enum(["check", "quote", "group"]), href: text(200), productId: text(60), name: text(80), wet: z.boolean(), shop: text(80), packG: gram, packs: z.number().int().min(1).max(1e9), goods: paise, delivery: paise, until: text(10).nullable(), credit: z.boolean(), terms: text(200), open: z.array(text(20)).max(6) });
/** What the Eye read on a pack, kept so that the purchase check can use it. */
const pack = z.object({ name: text(80), found: z.enum(["yes", "once", "no"]), rule: z.enum(["ALLOW", "BANNED", "UNKNOWN", "REVIEW_REQUIRED"]), mrp: paise.nullable(), expires: text(7).nullable(), packG: gram.nullable(), wet: z.boolean(), day: text(10) });

export type Count = z.infer<typeof count>; export type Own = z.infer<typeof own>; export type Past = z.infer<typeof past>; export type OwnQuote = z.infer<typeof quote>;
export type BillState = z.infer<typeof bill>; export type OwnBill = z.infer<typeof mine>; export type OwnSlip = z.infer<typeof slip>; export type Pack = z.infer<typeof pack>;
export interface Supply { counts: Record<string, Count>; own: Own[]; checks: Past[]; draft: z.infer<typeof form> | null; quotes: OwnQuote[]; bills: Record<string, BillState>; mine: OwnBill[]; slips: OwnSlip[]; pack: Pack | null }
const EMPTY: Supply = { counts: {}, own: [], checks: [], draft: null, quotes: [], bills: {}, mine: [], slips: [], pack: null };

/** Reads back what was kept. One line that no longer fits is left out by itself: it never takes the counted shed, the prices and the other checks with it. */
export function readSupply(saved: unknown): Supply {
  const x = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
  const one = <T,>(s: z.ZodType<T>, v: unknown): T | null => { const r = s.safeParse(v); return r.success ? r.data : null; };
  const list = <T,>(s: z.ZodType<T>, v: unknown, most: number): T[] => (Array.isArray(v) ? v.flatMap((e) => { const r = s.safeParse(e); return r.success ? [r.data] : []; }).slice(0, most) : []);
  const record = <T,>(s: z.ZodType<T>, v: unknown): Record<string, T> => Object.fromEntries(v && typeof v === "object" ? Object.entries(v).flatMap(([k, e]) => { const r = s.safeParse(e); return r.success && k.length <= 40 ? [[k, r.data]] : []; }) : []);
  return { counts: record(count, x.counts), own: list(own, x.own, 40), checks: list(past, x.checks, 60), draft: one(form, x.draft), quotes: list(quote, x.quotes, 60), bills: record(bill, x.bills), mine: list(mine, x.mine, 40), slips: list(slip, x.slips, 40), pack: one(pack, x.pack) };
}

export const useSupply = create<Supply>()(persist(() => EMPTY, {
  name: "kairos-supply", version: 1, storage: createJSONStorage(() => localStorage),
  merge: (saved) => readSupply(saved),
}));
export const clearSupply = () => useSupply.setState(EMPTY, true);

export const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
/** Changes one part and hands back the way to undo it. */
export function keep<K extends keyof Supply>(k: K, make: (old: Supply[K]) => Supply[K]) {
  const old = useSupply.getState()[k];
  useSupply.setState({ [k]: make(old) } as Pick<Supply, K>);
  return () => useSupply.setState({ [k]: old } as Pick<Supply, K>);
}
/** Writes a slip and hands back its id. The same slip again within a moment is the second tap of a double tap, not a second purchase. */
let lately = { key: "", at: 0, id: "" };
export function makeSlip(x: Omit<OwnSlip, "id">): string {
  const key = JSON.stringify(x), now = Date.now();
  if (lately.key === key && now - lately.at < 3000 && useSupply.getState().slips.some((s) => s.id === lately.id)) return lately.id;
  const id = uid("slip"); lately = { key, at: now, id };
  keep("slips", (o) => [{ id, ...x }, ...o].slice(0, 40));
  return id;
}
/** A note about a crop, kept with the field's other notes in the farm's own store. */
export function keepNote(n: { fieldId: string; date: string; type: string; value: string; unit: string; note?: string }) {
  const id = uid("lobs"), s = useDemo.getState();
  s.set("observations", [...s.observations, { id, ...n }]);
  return () => { const x = useDemo.getState(); x.set("observations", x.observations.filter((o) => o.id !== id)); };
}

// ---- photos stay on this phone, in the browser's own database: they are too large for the store
const db = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("kairos-photos", 1); r.onupgradeneeded = () => r.result.createObjectStore("photos"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const run = async <T,>(mode: IDBTransactionMode, make: (s: IDBObjectStore) => IDBRequest<T>) => { const d = await db(); try { return await new Promise<T>((ok, no) => { const r = make(d.transaction("photos", mode).objectStore("photos")); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } finally { d.close(); } };
/** False when the browser refuses to keep it (private window, no room): the page then says so. */
export const putPhoto = (id: string, b: Blob) => run("readwrite", (s) => s.put(b, id)).then(() => true, () => false);
export const getPhoto = (id: string) => run<Blob | undefined>("readonly", (s) => s.get(id) as IDBRequest<Blob | undefined>).then((b) => b ?? null, () => null);
export const dropPhoto = (id: string) => run("readwrite", (s) => s.delete(id)).then(() => true, () => false);
