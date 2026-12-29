"use client";
/** Keeps the farm's book on this phone and the one on the KAIROS backend the same, once the farmer has said yes. The phone always comes first: every page works without the server. */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { z } from "zod";
import { readLand, subscribeLand } from "@/inside/maps/land";
import { useTrade } from "@/inside/trade/store";
import { catalog } from "@/lib/data";
import { localJson as call } from "@/lib/api/client";
import { useDemo } from "@/lib/store";
import { consentsSchema, type Consents, type Sent as Reply, type ServerBook } from "./contract";
import { moved, news, toSend, type Farm, type Sent } from "./map";

const kept = z.object({ consents: consentsSchema.nullable(), sent: z.record(z.string(), z.string()), refused: z.record(z.string(), z.string()), at: z.number().nullable() });
type Kept = z.infer<typeof kept>;
const NONE: Kept = { consents: null, sent: {}, refused: {}, at: null };
interface BookState { farms: Record<string, Kept>; /** the farmer has said "not now" */ later: boolean }
const shape = z.object({ farms: z.record(z.string(), kept), later: z.boolean() });
export const useKeptBook = create<BookState>()(persist(() => ({ farms: {}, later: false }) as BookState, {
  name: "kairos-book", version: 1, storage: createJSONStorage(() => localStorage),
  merge: (x, now) => { const ok = shape.safeParse(x); return ok.success ? ok.data : now; },
}));

export type Phase = "none" | "off" | "busy" | "same" | "away" | "asks" | "field";
/** none: this site has no backend. off: it has one, the farmer has not said yes. field: money waits for a first field. */
export const useBookState = create<{ phase: Phase; book: ServerBook | null; waiting: number }>(() => ({ phase: "none", book: null, waiting: 0 }));
const show = useBookState.setState;

/** No request may hang for ever: a slow line counts as "away", and is tried again. */
const localJson = <T,>(path: string, init: RequestInit = {}) => call<T>(path, { ...init, signal: AbortSignal.timeout(init.method === "POST" ? 45_000 : 15_000) });
const today = () => new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
const farmId = () => useDemo.getState().farmId;
const mine = (id: string) => useKeptBook.getState().farms[id] ?? NONE;
const put = (id: string, x: Partial<Kept>) => useKeptBook.setState((s) => ({ farms: { ...s.farms, [id]: { ...(s.farms[id] ?? NONE), ...x } } }));
export function farmNow(id = farmId()): Farm {
  const demo = useDemo.getState(), trade = useTrade.getState();
  return {
    id, ledger: demo.ledger, due: trade.due, paid: trade.paid, today: today(), seasons: catalog.SEASONS.filter((x) => x.farmId === id), fields: [...catalog.FIELDS, ...demo.customFields].filter((x) => x.farmId === id),
    // land drawn on the real map is the farmer's own, never the sample farm's
    drawn: id === "farm-empty" ? readLand().map((l) => ({ id: l.id, ring: l.ring, acres: l.acres, made: l.made })) : [],
  };
}

/** The words for an entry that was written on another phone. Set by the page that starts the book, so no text lives here. */
let nameOf: (category: string, sale: boolean) => { en: string } = (c) => ({ en: c });
let running: Promise<void> | null = null, again = false, timer: ReturnType<typeof setTimeout> | undefined, here = false;

async function read(id: string, c: Consents): Promise<{ book: ServerBook | null; why?: "away" | "asks" }> {
  const q = new URLSearchParams({ farm: id, records: c.records, money: c.money, seasons: catalog.SEASONS.filter((x) => x.farmId === id).map((x) => x.id).join(",") });
  const r = await localJson<ServerBook>(`/api/farm?${q}`).catch(() => null);
  return r?.data?.entries ? { book: r.data } : { book: null, why: r && r.status >= 400 && r.status < 500 ? "asks" : "away" };
}
function take(id: string, book: ServerBook) {
  const n = news(book, mine(id).sent, nameOf), demo = useDemo.getState();
  put(id, { sent: { ...mine(id).sent, ...n.learnt } });
  for (const e of n.add) demo.addLedger(e);
  for (const x of n.back) useDemo.getState().reverseLedger(x, today());
  if (Object.keys(n.due).length || Object.keys(n.paid).length) useTrade.setState((t) => ({ due: Object.fromEntries(Object.entries({ ...t.due, ...n.due }).filter(([k]) => !n.paid[k])), paid: { ...t.paid, ...n.paid } }));
}

async function round() {
  const id = farmId(), k = mine(id);
  if (!k.consents) { show({ phase: here ? "off" : "none", book: null, waiting: 0 }); return; }
  show({ phase: "busy" });
  const before = await read(id, k.consents);
  if (!before.book) { show({ phase: before.why, book: null, waiting: toSend(farmNow(id), k.sent).items.length }); return; }
  // seasons the server already has count as sent. Its entries are not taken yet: a new phone holds the same ones without knowing it,
  // so everything is offered first (the server answers with the ids it already gave) and only what is still unknown is new.
  put(id, { sent: { ...mine(id).sent, ...Object.fromEntries(Object.keys(before.book.seasons).map((x) => [`season/${x}`, x])) } });
  const { items, needsField } = toSend(farmNow(id), mine(id).sent), refused: Sent = {};
  // many entries gone at once is a cleared phone, not a farmer taking entries back: never carry that over
  const gone = items.filter((x) => x.kind === "CORRECT" && x.key.startsWith("undo/") && !useDemo.getState().ledger.some((e) => `undo/${e.id}` === x.key));
  if (gone.length > 5) { await forgetBook(); return; }
  for (let i = 0; i < items.length; i += 60) {
    const part = items.slice(i, i + 60), refs: Sent = {};
    for (const x of part) { const ref = x.kind === "CORRECT" ? x.target : x.kind === "EXPENSE" || x.kind === "SALE" ? x.money.settles : undefined, to = ref && mine(id).sent[ref]; if (to) refs[ref] = to; }
    const r = await localJson<Reply>("/api/farm", { method: "POST", body: JSON.stringify({ farm: id, consents: k.consents, items: part, refs }) }).catch(() => null);
    if (r?.data) { put(id, { sent: { ...mine(id).sent, ...r.data.done } }); Object.assign(refused, r.data.refused); }
    if (!r?.data || r.data.why) { show({ phase: r?.data?.why === "asks" ? "asks" : "away", book: before.book, waiting: toSend(farmNow(id), mine(id).sent).items.length }); return; }
  }
  const after = items.length ? await read(id, k.consents) : before;
  if (after.book) take(id, after.book);
  put(id, { refused, at: Date.now() });
  show({ phase: needsField ? "field" : "same", book: after.book ?? before.book, waiting: Object.keys(refused).length });
}
/** One round at a time; a change during a round asks for one more. */
export function syncNow(): Promise<void> {
  if (running) { again = true; return running; }
  running = round().catch(() => show({ phase: "away" })).finally(() => { running = null; if (again) { again = false; void syncNow(); } });
  return running;
}
/** Waits until the "Undo" note has gone: what is undone at once is never sent. */
const soon = (ms = 9000) => { clearTimeout(timer); timer = setTimeout(() => void syncNow(), ms); };

export async function sayYes(): Promise<boolean> {
  const id = farmId(), r = await localJson<{ consents: Consents }>("/api/farm", { method: "PUT", body: JSON.stringify({ farm: id, on: true }) }).catch(() => null);
  if (!r?.data) { show({ phase: "away" }); return false; }
  put(id, { consents: r.data.consents }); await syncNow(); return true;
}
export const notNow = () => useKeptBook.setState({ later: true });
/** Ends the farmer's yes. The server keeps what it has and shows it to no one; on this phone nothing changes. False when the server could not be told. */
export async function sayNo(id = farmId()): Promise<boolean> {
  const k = mine(id);
  if (!k.consents) return true;
  const r = await localJson("/api/farm", { method: "PUT", body: JSON.stringify({ farm: id, on: false, consents: k.consents }) }).catch(() => null);
  if (!r?.ok) return false;
  put(id, { consents: null, refused: {} }); useKeptBook.setState({ later: true }); show({ phase: here ? "off" : "none", book: null, waiting: 0 }); return true;
}
/** Before this phone is emptied: ends every yes, so that an empty phone is not filled again and nothing is taken back on the server. */
export async function forgetBook() {
  clearTimeout(timer);
  await Promise.all(Object.keys(useKeptBook.getState().farms).map((id) => sayNo(id)));
  useKeptBook.setState({ farms: {}, later: true }); show({ phase: here ? "off" : "none", book: null, waiting: 0 });
}

/** Does the server's own sum for a season agree with this phone's? null while it cannot be said. */
export function agrees(season: string): { phone: number; server: number; entries: number } | null {
  const s = useBookState.getState().book?.seasons[season], m = moved(farmNow(), season);
  return s ? { phone: m.net, server: s.net, entries: m.entries } : null;
}

/** Starts when the inside of KAIROS opens. Hands back the way to stop. */
export function startBook(name: typeof nameOf): () => void {
  nameOf = name;
  let stopped = false, last = 0;
  const look = async () => {
    if (stopped || Date.now() - last < 30_000) return;
    last = Date.now(); here = !!(await localJson<{ here: boolean }>("/api/farm").catch(() => null))?.data?.here;
    if (stopped) return;
    if (here || mine(farmId()).consents) await syncNow(); else show({ phase: "none" });
  };
  void look();
  const offs = [
    useDemo.subscribe((a, b) => { if (a.farmId !== b.farmId) soon(50); else if (a.ledger !== b.ledger || a.customFields !== b.customFields) soon(); }),
    useTrade.subscribe((a, b) => { if (a.due !== b.due || a.paid !== b.paid) soon(); }), subscribeLand(() => soon()),
  ];
  const back = () => { if (document.visibilityState === "visible") void look(); }, every = setInterval(() => { if (useBookState.getState().phase === "away") void look(); }, 60_000);
  addEventListener("online", back); document.addEventListener("visibilitychange", back);
  return () => { stopped = true; clearTimeout(timer); clearInterval(every); offs.forEach((f) => f()); removeEventListener("online", back); document.removeEventListener("visibilitychange", back); };
}
