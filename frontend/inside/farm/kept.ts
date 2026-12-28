"use client";
/** Small things a page remembers on this device: one key in the browser's storage, read safely, the same everywhere on the page. */
import { useCallback, useSyncExternalStore } from "react";

export function keep<T extends object>(key: string, empty: T) {
  const listeners = new Set<() => void>();
  let raw: string | null = null, value: T = empty;
  const read = (): T => {
    let now: string | null = null;
    try { now = localStorage.getItem(key); } catch { return value; }
    if (now !== raw) { raw = now; try { const v: unknown = now ? JSON.parse(now) : empty; value = v && typeof v === "object" && !Array.isArray(v) ? { ...empty, ...(v as T) } : empty; } catch { value = empty; } }
    return value;
  };
  const write = (next: T) => { value = next; raw = JSON.stringify(next); try { localStorage.setItem(key, raw); } catch { /* no storage: it stays for this visit */ } listeners.forEach((f) => f()); };
  return function useKept() {
    const now = useSyncExternalStore((f) => { const elsewhere = (e: StorageEvent) => { if (e.key === key) f(); }; listeners.add(f); addEventListener("storage", elsewhere); return () => { listeners.delete(f); removeEventListener("storage", elsewhere); }; }, read, () => empty);
    return [now, useCallback((change: (was: T) => T) => write(change(read())), [])] as const;
  };
}
