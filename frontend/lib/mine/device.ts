"use client";
/**
 * Whose things lie in this browser, and how they travel. The pages go on writing where they always wrote, in the browser's own storage, so they are
 * quick and work without a signal; this keeps that storage and the person's account the same. Three rules:
 *  1. The storage belongs to exactly one person at a time (`mine.owner`), or to the demo. Before anybody else comes in it is emptied.
 *  2. Nothing unsaved is thrown away: it is set aside under its owner's name and joined in again when they come back.
 *  3. The server is told whose things are being sent, and refuses if somebody else is signed in by then.
 */
import { localFile, localJson } from "@/lib/api/client";
import { joinText } from "./merge";

const OWNER = "mine.owner", BASE = "mine.base", CHAT = "kairos-assistant-session";
export const DEMO_OWNER = "demo";
/** Kept for the device only: a copy of the public price report. */
const PUBLIC = new Set(["kairos-mandi-last"]);
/** Belongs to the person, but is worked out again rather than saved: satellite readings, and the state of the older farm-book copy. */
const AGAIN = new Set(["kairos.land-seen", "kairos-book"]);
const BOXES = [{ name: "kairos-bills", box: "bills" }, { name: "kairos-photos", box: "photos" }] as const;

interface Item { value: string | null; rev: number }
interface All { items: Record<string, Item>; photos: string[] }
interface Base { items: Record<string, Item>; photos: string[] }
interface Aside { items: Record<string, string>; base: Base; photos: { name: string; blob: Blob }[] }
const EMPTY: Base = { items: {}, photos: [] };

const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } };
export const ownerNow = () => store.get(OWNER) || null;
const base = (): Base => { try { const b = JSON.parse(store.get(BASE) ?? "null") as Base | null; return b?.items ? { items: b.items, photos: b.photos ?? [] } : EMPTY; } catch { return EMPTY; } };
const keepBase = (b: Base) => store.set(BASE, JSON.stringify(b));
const ours = (k: string) => /^kairos[-.]/.test(k) && !PUBLIC.has(k);
const names = () => { try { return Object.keys(localStorage).filter((k) => ours(k) && !AGAIN.has(k)); } catch { return []; } };
export const readText = (k: string) => { try { return k === CHAT ? sessionStorage.getItem(k) : localStorage.getItem(k); } catch { return null; } };
const writeText = (k: string, v: string | null) => { const s = k === CHAT ? sessionStorage : localStorage; if (v === null) s.removeItem(k); else s.setItem(k, v); };

// ---- photos: two boxes in the browser's own database, and one more for what is set aside
const open = (name: string, box: string) => new Promise<IDBDatabase>((yes, no) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore(box); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
const inBox = async <T,>(name: string, box: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) => { const db = await open(name, box); try { return await new Promise<T>((yes, no) => { const t = db.transaction(box, mode), r = run(t.objectStore(box)); t.oncomplete = () => yes(r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); } };
const boxOf = (name: string) => { const i = name.indexOf("/"), b = BOXES.find((x) => x.name === name.slice(0, i)); return b ? { ...b, id: name.slice(i + 1) } : null; };
const photoNames = async () => (await Promise.all(BOXES.map((b) => inBox(b.name, b.box, "readonly", (s) => s.getAllKeys()).then((k) => k.map((id) => `${b.name}/${String(id)}`), () => [] as string[])))).flat();
const photo = async (name: string) => { const b = boxOf(name); return b ? inBox<Blob | undefined>(b.name, b.box, "readonly", (s) => s.get(b.id)).catch(() => undefined) : undefined; };
const putPhoto = async (name: string, blob: Blob) => { const b = boxOf(name); if (b) await inBox(b.name, b.box, "readwrite", (s) => s.put(blob, b.id)); };
const dropPhoto = async (name: string) => { const b = boxOf(name); if (b) await inBox(b.name, b.box, "readwrite", (s) => s.delete(b.id)); };
const aside = { get: (o: string) => inBox<Aside | undefined>("mine-aside", "owners", "readonly", (s) => s.get(o)).catch(() => undefined), put: (o: string, a: Aside) => inBox("mine-aside", "owners", "readwrite", (s) => s.put(a, o)), drop: (o: string) => inBox("mine-aside", "owners", "readwrite", (s) => s.delete(o)).catch(() => undefined) };

/** What differs from the last copy the server had. */
function changed(b: Base) {
  const out: { name: string; value: string | null; was: Item | undefined }[] = [];
  for (const name of new Set([...names(), ...Object.keys(b.items).filter((k) => k !== CHAT), CHAT])) {
    const value = readText(name), was = b.items[name]; if (value === (was?.value ?? null)) continue;
    if (name === CHAT && value === null) continue; // a new window starts without the chat: that is not a wish to delete it
    out.push({ name, value, was });
  }
  return out;
}

async function clearDevice() {
  for (const k of Object.keys(localStorage)) if (ours(k)) localStorage.removeItem(k);
  sessionStorage.removeItem(CHAT); store.set(BASE, null); for (const b of BOXES) await inBox(b.name, b.box, "readwrite", (s) => s.clear()).catch(() => {});
}
/** Empties the browser for the next person. What the account does not have yet, and all of the demo's, is set aside first. */
async function vacate(owner: string) {
  const b = base(), all = owner === DEMO_OWNER, items: Record<string, string> = {}; for (const c of all ? names().map((name) => ({ name, value: readText(name) })) : changed(b)) if (c.value !== null) items[c.name] = c.value;
  const shots: Aside["photos"] = []; for (const name of await photoNames()) if (all || !b.photos.includes(name)) { const blob = await photo(name); if (blob) shots.push({ name, blob }); }
  if (Object.keys(items).length || shots.length) await aside.put(owner, { items, base: b, photos: shots });
  store.set(OWNER, ""); await clearDevice();
}

/** A farm of their own, with nothing in it yet. How the letters are set stays as it was on this device. */
function fresh(look: string | null): string {
  let st: Record<string, unknown> = {}; try { st = (JSON.parse(look ?? "{}") as { state?: Record<string, unknown> }).state ?? {}; } catch { /* the usual size */ }
  return JSON.stringify({ state: { onboarded: true, farmId: "farm-empty", seasonId: "ssn-own-rabi-2026", motion: st.motion ?? null, quality: st.quality ?? "auto", fontSize: st.fontSize ?? "normal", ledger: [], taskStatus: {}, groupMember: {}, customConsents: [] }, version: 4 });
}

const head = (owner: string) => ({ "x-kairos-owner": owner });
const fetchAll = async (owner: string) => (await localJson<All>("/api/mine", { headers: head(owner), signal: AbortSignal.timeout(20_000) }).catch(() => null));

/** Brings a person's things into this browser. True when something was changed, so an open page must be read again. Throws, with everything still in place, when the account cannot be read. */
export async function moveIn(user: string): Promise<boolean> {
  const was = ownerNow() ?? DEMO_OWNER; if (was === user) return false;
  const got = await fetchAll(user); if (!got?.data) throw new Error("away");
  const look = store.get("kairos-demo"); if (store.get(OWNER) !== "") await vacate(was); else await clearDevice(); // "" : a move that was cut short, already set aside
  const back = await aside.get(user), items = got.data.items;
  for (const [name, it] of Object.entries(items)) if (it.value !== null) writeText(name, it.value);
  for (const [name, mine] of Object.entries(back?.items ?? {})) writeText(name, joinText(back!.base.items[name]?.value ?? null, mine, items[name]?.value ?? null));
  if (store.get("kairos-demo") === null) writeText("kairos-demo", fresh(look));
  for (const p of back?.photos ?? []) await putPhoto(p.name, p.blob).catch(() => {});
  keepBase({ items, photos: [] }); if (!Object.keys(items).length && !back) { store.set(ASK, "1"); writeText(TOUR, "new"); } store.set(OWNER, user); if (back) await aside.drop(user); return true;
}

// ---- the short guide (inside/help/Tour): "new" until it was seen or skipped, then "seen", on every device of the account. Who came before it was made has neither.
const TOUR = "kairos-tour";
export const tourWaits = () => store.get(TOUR) === "new";
export const tourSeen = () => { if (tourWaits()) try { store.set(TOUR, "seen"); } catch { /* no room left: it comes once more */ } };
/** Before the demo is opened by its button: somebody who was never in here, neither with an account nor in the demo, is new too. */
export const newInDemo = () => { try { if (store.get(OWNER) === null && names().length === 0) store.set(TOUR, "new"); } catch { /* storage closed: no guide */ } };

// ---- somebody tried the demo, wrote things of their own there, and then opened an account
const ASK = "mine.ask";
interface Tried { fields: number; entries: number }
const parsed = (x: string | undefined) => { try { return JSON.parse(x ?? "null") as unknown; } catch { return null; } };
const demoState = (a: Aside | undefined) => ((parsed(a?.items["kairos-demo"]) as { state?: Record<string, unknown> } | null)?.state ?? {}) as { ledger?: { id: string }[]; localTasks?: unknown[]; observations?: unknown[]; customFields?: unknown[] };
/** What a new account may bring along from the demo on this device; null when there is nothing, or it was asked before. `sample` says which entries are the sample farm's. */
export async function tried(sample: (id: string) => boolean): Promise<Tried | null> {
  if (store.get(ASK) !== "1") return null; const a = await aside.get(DEMO_OWNER), st = demoState(a), land = parsed(a?.items["kairos.my-land"]); const n = { fields: (Array.isArray(land) ? land.length : 0) + (st.customFields?.length ?? 0), entries: (st.ledger ?? []).filter((e) => !sample(e.id)).length };
  if (n.fields + n.entries === 0) { store.set(ASK, null); return null; } return n;
}
export const leaveTried = () => store.set(ASK, null);
/** Moves the visitor's own things over and takes them out of the demo, so the next person on this device does not get them too. The page is read again afterwards. */
export async function bringTried(sample: (id: string) => boolean) {
  const a = await aside.get(DEMO_OWNER); if (a) {
    const st = demoState(a), mine = { state: { ledger: (st.ledger ?? []).filter((e) => !sample(e.id)), localTasks: st.localTasks ?? [], observations: st.observations ?? [], customFields: st.customFields ?? [] }, version: 4 };
    writeText("kairos-demo", joinText(null, readText("kairos-demo"), JSON.stringify(mine))); for (const [k, v] of Object.entries(a.items)) if (!["kairos-demo", "kairos-assistant-memory", TOUR, CHAT].includes(k)) writeText(k, joinText(null, readText(k), v));
    for (const p of a.photos) await putPhoto(p.name, p.blob).catch(() => {}); await aside.drop(DEMO_OWNER);
  } leaveTried();
}
/** Back to the demo, with what this browser's demo had before. */
export async function enterDemo() {
  const was = ownerNow(); if (was === DEMO_OWNER) return; if (was !== null) await vacate(was); else if (store.get(OWNER) === null) { store.set(OWNER, DEMO_OWNER); return; } // never used by an account: what lies here is the demo's
  const back = await aside.get(DEMO_OWNER); for (const [k, v] of Object.entries(back?.items ?? {})) writeText(k, v); for (const p of back?.photos ?? []) await putPhoto(p.name, p.blob).catch(() => {});
  store.set(OWNER, DEMO_OWNER); if (back) await aside.drop(DEMO_OWNER);
}

export type Done = "saved" | "away" | "stranger" | "full";
/** Puts a value from elsewhere where the pages read it, and tells them. Set by Mine.tsx, which knows the pages' stores. */
let tell: (name: string) => void = () => {}; export const onArrive = (f: typeof tell) => { tell = f; };
const place = (name: string, value: string | null) => { writeText(name, value); tell(name); };

/** Two megabytes over a weak village signal. Without an end, one dead connection would stop all saving until the page is closed. */
const PHOTO_MS = 120_000;
/** The copy another device saved first, as the server hands it back. */
const newer = (x: unknown): x is { rev: number; value?: string | null } => typeof (x as { rev?: unknown } | null)?.rev === "number";
async function round(user: string, look: boolean): Promise<Done> {
  let full = false;
  for (let go = 0; go < 4; go++) { // again only when another device was faster
    let again = false;
    for (const c of changed(base())) {
      const r = await localJson<{ rev: number }>("/api/mine", { method: "PUT", headers: head(user), body: JSON.stringify({ name: c.name, value: c.value, base: c.was?.rev ?? 0 }), signal: AbortSignal.timeout(20_000) }).catch(() => null);
      if (!r || r.status >= 500) return "away"; if (r.status === 401 || r.status === 403) return "stranger"; if (r.status === 413 || r.status === 400) { full = true; continue; } // one thing that is not accepted must not hold back the others
      if (ownerNow() !== user) return "stranger"; const b = base();
      if (r.ok && r.data) keepBase({ ...b, items: { ...b.items, [c.name]: { value: c.value, rev: r.data.rev } } });
      else if (r.status === 409 && newer(r.refusal)) { const theirs = { value: r.refusal.value ?? null, rev: r.refusal.rev }; place(c.name, joinText(c.was?.value ?? null, readText(c.name), theirs.value)); keepBase({ ...b, items: { ...b.items, [c.name]: theirs } }); again = true; }
      else return "away";
    }
    if (!again) break;
  }
  // photos: new ones go up, removed ones go away
  const here = await photoNames(); let b = base();
  for (const name of here) if (!b.photos.includes(name)) { const blob = await photo(name); if (!blob) continue; const type = blob.type || "image/jpeg"; const r = await localFile(`/api/mine/photo?name=${encodeURIComponent(name)}`, { method: "PUT", headers: { ...head(user), "content-type": type }, body: blob, signal: AbortSignal.timeout(PHOTO_MS) }); if (ownerNow() !== user) return "stranger"; if (r.ok) { b = base(); keepBase({ ...b, photos: [...b.photos, name] }); } else if (r.status === 413 || r.status === 400) full = true; else return r.status === 401 || r.status === 403 ? "stranger" : "away"; }
  for (const name of base().photos) if (!here.includes(name)) { const r = await localFile(`/api/mine/photo?name=${encodeURIComponent(name)}`, { method: "DELETE", headers: head(user), signal: AbortSignal.timeout(20_000) }); if (!r.ok) return "away"; b = base(); keepBase({ ...b, photos: b.photos.filter((x) => x !== name) }); }
  if (!look) return full ? "full" : "saved";

  const got = await fetchAll(user); if (!got || got.status >= 500) return "away"; if (!got.data) return "stranger"; if (ownerNow() !== user) return "stranger";
  for (const [name, it] of Object.entries(got.data.items)) { b = base(); const was = b.items[name]; if (was && was.rev >= it.rev) continue; const mine = readText(name); if (!(name === CHAT && mine === null)) place(name, joinText(was?.value ?? null, mine, it.value)); keepBase({ ...b, items: { ...b.items, [name]: it } }); }
  b = base(); for (const name of b.photos) if (!got.data.photos.includes(name)) { await dropPhoto(name).catch(() => {}); b = base(); keepBase({ ...b, photos: b.photos.filter((x) => x !== name) }); }
  for (const name of got.data.photos) if (!base().photos.includes(name)) { const { blob } = await localFile(`/api/mine/photo?name=${encodeURIComponent(name)}`, { headers: head(user), signal: AbortSignal.timeout(PHOTO_MS) }); if (!blob) continue; if (ownerNow() !== user) return "stranger"; await putPhoto(name, blob).catch(() => {}); b = base(); keepBase({ ...b, photos: [...b.photos, name] }); }
  return full ? "full" : "saved";
}
let running: Promise<Done> | null = null, gone = false;
/** Saves what changed; with `look` also fetches what other devices saved. One at a time, over all windows of this browser. */
export function save(user: string, look = false): Promise<Done> {
  if (gone) return Promise.resolve("saved");
  if (running) return look ? running.then(() => save(user, true)) : running;
  const go = async () => (ownerNow() === user ? round(user, look) : ("stranger" as const));
  running = Promise.resolve(navigator.locks ? navigator.locks.request("kairos-mine", go) : go()).catch(() => "away" as const).finally(() => { running = null; }); return running;
}
export const unsaved = () => changed(base()).length > 0;
/** Before signing out: everything saved, then this browser is left as if nobody had been here. False when the last changes could not be saved for now.
 *  What the account has no room for ("full") never will be: it is set aside under its owner's name (vacate) rather than keeping them signed in for ever. */
export async function saveAll(user: string): Promise<boolean> { const r = await save(user); return (r === "saved" && !unsaved()) || r === "stranger" || r === "full"; }
/** The account has been deleted: nothing of it is set aside, this browser forgets it, and nothing more is sent. */
export async function forget(user: string) {
  gone = true; await running?.catch(() => {}); if (ownerNow() === user) { store.set(OWNER, ""); await clearDevice(); } store.set(ASK, null); await aside.drop(user); await enterDemo();
}
export async function moveOut() { const o = ownerNow(); if (o && o !== DEMO_OWNER) { await enterDemo(); } }
