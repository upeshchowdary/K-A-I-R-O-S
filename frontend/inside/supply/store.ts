"use client";
/**
 * What the supply pages keep on this phone: counted stock, past checks, other shops' prices, bills and slips.
 * Read back through a schema, so an old or broken copy starts clean instead of breaking a page.
 * `clearSupply` empties it; the Settings page calls it together with the sample farm's own reset.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { z } from "zod";
import { useDemo } from "@/lib/store";

const text = (n: number) => z.string().max(n);
const paise = z.number().int().min(0).max(1e11);
const gram = z.number().int().min(0).max(1e8);
const count = z.object({ haveG: gram, needG: gram, day: text(10) });
const own = z.object({ id: text(40), name: text(60), kind: z.enum(["sack", "pouch", "seed", "can"]), wet: z.boolean(), haveG: gram, needG: gram, day: text(10) });
const form = z.object({ productId: text(60), other: text(80), size: text(12), unit: z.enum(["g", "kg", "ml", "l"]), packs: text(4), price: text(14), noPrice: z.boolean(), delivery: text(14), mrp: text(14), expires: text(7), credit: z.boolean(), need: text(12), invoice: text(40).optional(), billId: text(40).optional(), shop: text(80).optional(), day: text(10).optional() });
const val = z.union([text(120), z.object({ g: z.number() }), z.object({ p: z.number() })]);
const past = z.object({ id: text(40), day: text(10), name: text(80), wet: z.boolean(), answer: text(30), form, seals: z.array(z.object({ id: z.enum(["product", "rules", "need", "price"]), state: z.enum(["good", "look", "stop", "open"]), why: text(20), v: z.record(text(12), val) })).length(4), buyingG: gram.nullable(), total: paise.nullable(), perKg: paise.nullable(), bought: z.boolean().optional() });
const quote = z.object({ id: text(40), productId: text(60), shop: text(60), packG: gram, price: paise, delivery: paise, until: text(10).nullable(), sealed: z.boolean(), credit: z.boolean(), day: text(10) });
const bill = z.object({ values: z.record(text(12), text(80)), none: z.array(text(12)).max(12), state: z.enum(["read", "right", "rejected"]), apart: z.boolean().optional() });
const mine = z.object({ id: text(40), day: text(10), name: text(80), photo: z.boolean() });
const slip = z.object({ id: text(40), day: text(10), from: z.enum(["check", "quote", "group"]), href: text(200), productId: text(60), name: text(80), wet: z.boolean(), shop: text(80), packG: gram, packs: z.number().int().min(1).max(9999), goods: paise, delivery: paise, until: text(10).nullable(), credit: z.boolean(), terms: text(200), open: z.array(text(20)).max(6) });
/** What the Eye read on a pack, kept so that the purchase check can use it. */
const pack = z.object({ name: text(80), found: z.enum(["yes", "once", "no"]), rule: z.enum(["ALLOW", "BANNED", "UNKNOWN", "REVIEW_REQUIRED"]), mrp: paise.nullable(), expires: text(7).nullable(), packG: gram.nullable(), wet: z.boolean(), day: text(10) });

const shape = z.object({
  counts: z.record(text(40), count), own: z.array(own).max(40), checks: z.array(past).max(60), draft: form.nullable(), quotes: z.array(quote).max(60),
  bills: z.record(text(40), bill), mine: z.array(mine).max(40), slips: z.array(slip).max(40), pack: pack.nullable(),
});
export type Supply = z.infer<typeof shape>;
export type Count = z.infer<typeof count>; export type Own = z.infer<typeof own>; export type Past = z.infer<typeof past>; export type OwnQuote = z.infer<typeof quote>;
export type BillState = z.infer<typeof bill>; export type OwnBill = z.infer<typeof mine>; export type OwnSlip = z.infer<typeof slip>; export type Pack = z.infer<typeof pack>;
const EMPTY: Supply = { counts: {}, own: [], checks: [], draft: null, quotes: [], bills: {}, mine: [], slips: [], pack: null };

export const useSupply = create<Supply>()(persist(() => EMPTY, {
  name: "kairos-supply", version: 1, storage: createJSONStorage(() => localStorage),
  merge: (saved, now) => { const ok = shape.safeParse({ ...now, ...(saved as object | null) }); return ok.success ? ok.data : now; },
}));
export const clearSupply = () => useSupply.setState(EMPTY, true);

export const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
/** Changes one part and hands back the way to undo it. */
export function keep<K extends keyof Supply>(k: K, make: (old: Supply[K]) => Supply[K]) {
  const old = useSupply.getState()[k];
  useSupply.setState({ [k]: make(old) } as Pick<Supply, K>);
  return () => useSupply.setState({ [k]: old } as Pick<Supply, K>);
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
