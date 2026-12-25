"use client";
/**
 * Everything the new pages keep on this phone beside the farm's own record (lib/store), so that Settings, My data and the
 * assistant can all clear it the same way, and My data can hand it to its owner.
 */
import { useAssistantMemory } from "@/lib/assistant/memory";
import { useAssistant } from "@/lib/assistant/store";
import { clearSupply } from "../supply/store";
import { resetTrade } from "../trade/store";

/** Browser databases with photographs: bills from the money pages, labels and quotes from the supply pages. */
export const PHOTOS = [{ name: "kairos-bills", box: "bills" }, { name: "kairos-photos", box: "photos" }] as const;
/** What is not a farm record: emptied through its own door, or a choice about how the site looks and speaks. */
const KEEP = ["kairos-demo", "kairos-trade", "kairos-supply", "kairos-assistant-memory", "kairos-call-lang"];
/** Every other note a page has left on this phone, found by name, so a page added later is cleared too. */
export function ownKeys(): string[] { try { return Object.keys(localStorage).filter((k) => /^kairos[-.]/.test(k) && !KEEP.includes(k)); } catch { return []; } }

const openBox = (name: string, box: string) => new Promise<IDBDatabase>((yes, no) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore(box); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
const run = async <T,>(name: string, box: string, mode: IDBTransactionMode, make: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await openBox(name, box);
  try { return await new Promise<T>((yes, no) => { const t = db.transaction(box, mode), r = make(t.objectStore(box)); t.oncomplete = () => yes(r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); }
};
export const countPhotos = async () => { let n = 0; for (const p of PHOTOS) n += await run(p.name, p.box, "readonly", (s) => s.count()).catch(() => 0); return n; };

/** Clears all that is not in the farm's own store. Returns false when the browser would not let go of the photographs. */
export async function clearOthers(): Promise<boolean> {
  resetTrade();
  clearSupply();
  for (const k of ownKeys()) localStorage.removeItem(k);
  let ok = true;
  for (const p of PHOTOS) await run(p.name, p.box, "readwrite", (s) => s.clear()).catch(() => { ok = false; });
  return ok;
}
export const clearTalk = () => { useAssistantMemory.getState().clearMemory(); useAssistant.setState({ messages: [], threads: [], recentQueries: [], activeThreadId: null }); };
