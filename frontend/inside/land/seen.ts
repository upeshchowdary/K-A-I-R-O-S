"use client";
/** What the satellite measured of each marked field in the last weeks. Asked one field after another, kept on this device for some hours. */
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { localJson } from "@/lib/api/client";
import type { IndexObservation } from "@/lib/demo/types";
import { readLand, type Land } from "../maps/land";

export interface Pass { date: string; green: number | null; wet: number | null; clear: number }
export interface Looked { key: string; at: number; passes: Pass[] }
type Status = "wait" | "failed" | "seen";
const KEY = "kairos.land-seen", FRESH = 6 * 3_600_000, AGAIN = 2 * 60_000;
/** The clearest reading a farmer can trust: at least four tenths of the field without cloud. */
const CLEAR = 40;
export const outline = (l: Pick<Land, "ring">) => l.ring.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(";");

const useStore = create<{ by: Record<string, Looked>; status: Record<string, Status> }>(() => ({ by: {}, status: {} }));
let read = false;
function fromDevice() {
  if (read || typeof window === "undefined") return;
  read = true;
  try { const x = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Looked>; if (x && typeof x === "object") useStore.setState({ by: Object.fromEntries(Object.entries(x).filter(([, v]) => v && typeof v.key === "string" && Array.isArray(v.passes))) }); } catch { /* unreadable: ask again */ }
}
interface Reply { points: { date: string; ndviMean: number | null; ndmiMean: number | null; validPct: number }[]; error?: string }
const tried = new Map<string, number>();
let line: Promise<void> = Promise.resolve();
/** The server answers twelve such questions a minute, so they stand in one line. */
export function askLooks(lands: Land[], force = false) {
  fromDevice();
  for (const l of lands) {
    const key = outline(l), have = useStore.getState().by[l.id], now = Date.now();
    if (!force && ((have?.key === key && now - have.at < FRESH) || now - (tried.get(key) ?? 0) < AGAIN)) continue;
    tried.set(key, now);
    if (have?.key !== key || force) useStore.setState((s) => ({ status: { ...s.status, [l.id]: "wait" } }));
    line = line.then(async () => {
      if (!readLand().some((x) => x.id === l.id && outline(x) === key)) return; // removed or changed while it waited
      const r = await localJson<Reply>("/api/maps/satellite/stats", { method: "POST", body: JSON.stringify({ ring: l.ring, days: 90 }), signal: AbortSignal.timeout(60_000) }).catch(() => null);
      if (!r?.ok || !r.data || r.data.error || !Array.isArray(r.data.points)) { useStore.setState((s) => ({ status: { ...s.status, [l.id]: "failed" } })); return; }
      // two passes on one day: the clearer one counts
      const days = new Map<string, Pass>();
      for (const p of r.data.points) { const x = { date: p.date, green: p.ndviMean, wet: p.ndmiMean, clear: p.validPct }, old = days.get(p.date); if (!old || old.clear < x.clear) days.set(p.date, x); }
      useStore.setState((s) => ({ by: { ...s.by, [l.id]: { key, at: Date.now(), passes: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)) } }, status: { ...s.status, [l.id]: "seen" } }));
      const mine = new Set(readLand().map((x) => x.id));
      try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(useStore.getState().by).filter(([id]) => mine.has(id))))); } catch { /* no room: asked again next time */ }
    });
  }
}
/** Readings by field, for the outline it has now. */
export function useLooks(lands: Land[]) {
  const { by, status } = useStore();
  const key = lands.map((l) => l.id + outline(l)).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says everything about the fields that the question depends on
  useEffect(() => { askLooks(lands); }, [key]);
  return useMemo(() => Object.fromEntries(lands.map((l) => { const x = by[l.id], ok = x?.key === outline(l); return [l.id, { passes: ok ? x.passes : [], status: ok ? ("seen" as const) : status[l.id] === "failed" ? ("failed" as const) : ("wait" as const) }]; })), [lands, by, status]);
}
export const clearOnes = (passes: Pass[]) => passes.filter((p): p is Pass & { green: number } => p.green !== null && p.clear >= CLEAR);

/** The same readings in the form the farm pages use for every picture from above. */
export function asReadings(id: string, passes: Pass[]): IndexObservation[] {
  return passes.flatMap((p) => (["NDVI", "NDMI"] as const).map((index): IndexObservation => { const v = index === "NDVI" ? p.green : p.wet, value = v !== null && p.clear >= CLEAR ? v : null; return { id: `${id}-${index}-${p.date}`, fieldId: id, index, date: p.date, value, sensor: "Sentinel-2", resolutionM: 10, coveragePct: Math.round(p.clear), quality: value === null ? "cloudy" : "valid" }; }));
}
