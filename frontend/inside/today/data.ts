"use client";
/** What Today shows. Pages read only from here, so connecting the backend later changes this file and nothing else. */
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useJobs, useWeather, type Job } from "@/grain/app/data";
import { SPRAY_LIMITS } from "@/lib/maps/agro";
import { HOUR, hourIst, istMs } from "../words";

/** The hour each sample job is best done. The backend's schedule will bring its own. */
const BEST_HOUR: Record<string, number> = { "tsk-drain": 7, "tsk-moisture": 16, "tsk-weeds": 7, "tsk-ledger": 18 };
export interface DayJob { id: string; when: number; job: Job }
export function useDayJobs(moved: Record<string, number>): DayJob[] {
  const jobs = useJobs();
  return useMemo(() => jobs.filter((j) => j.status !== "done").map((job) => ({ id: job.id, job, when: moved[job.id] ?? istMs(job.due.slice(0, 10), BEST_HOUR[job.id] ?? 8) })).sort((a, b) => a.when - b.when), [jobs, moved]);
}

export type Spray = "good" | "rain" | "wind" | "still" | "dark" | "hot" | "unknown" | "later";
export interface Air { temp: number | null; wind: number | null; gust: number | null; sky: 0 | 1 | 2 | 3 | null; spray: Spray }
export function useAir() {
  const w = useWeather();
  return useMemo(() => {
    const hours = w.data?.hourly ?? [];
    const now = w.data?.current;
    const first = hours[0] ? Date.parse(hours[0].time) : 0;
    const L = SPRAY_LIMITS;
    /** The forecast hour this moment lies in. A forecast for 6 am covers 6:00 to 6:59, so it is never rounded up into the dark. */
    const index = (t: number) => Math.floor((t - first) / HOUR);
    const at = (t: number): Air | null => {
      const i = Math.max(0, index(t));
      const h = hours[i];
      if (!h || t < first - HOUR) return null;
      const hour = hourIst(t);
      const wind = h.windKmh ?? null;
      const next = hours.slice(i, i + 1 + L.dryHoursAfter);
      const spray: Spray = hour < L.firstHour || hour >= L.lastHour ? "dark"
        : wind === null || h.tempC === null || next.some((x) => x.rainMm === null && x.rainProb === null) ? "unknown"
        : next.some((x) => (x.rainMm ?? 0) > 0 || (x.rainProb ?? 0) >= L.maxRainProbPct) ? "rain"
        : wind > L.maxWindKmh ? "wind" : wind < L.minWindKmh ? "still" : h.tempC > L.maxTempC ? "hot" : w.ok[i] ? "good" : "unknown";
      const cloud = h.cloudPct ?? null;
      const live = now && Math.abs(t - Date.parse(now.time)) < 1.5 * HOUR && i === Math.max(0, index(Date.parse(now.time)));
      return { temp: h.tempC, wind, gust: live ? now.gustKmh : null, sky: (h.rainMm ?? 0) > 0.1 ? 3 : cloud === null ? null : cloud < 30 ? 0 : cloud < 70 ? 1 : 2, spray };
    };
    return { status: w.status, reload: w.reload, at };
  }, [w]);
}

/** Jobs the farmer has put off, kept on this device until the backend keeps them. */
const KEY = "kairos-moved";
const listeners = new Set<() => void>();
let cached: { raw: string; value: Record<string, number> } = { raw: "{}", value: {} };
const NONE: Record<string, number> = {};
const read = () => { let raw = "{}"; try { raw = localStorage.getItem(KEY) ?? "{}"; } catch { /* storage switched off: nothing was put off */ } if (raw !== cached.raw) { let value = {}; try { value = JSON.parse(raw) as Record<string, number>; } catch { /* unreadable: start clean */ } cached = { raw, value }; } return cached.value; };
export function useMoved() {
  const moved = useSyncExternalStore((f) => { const elsewhere = (e: StorageEvent) => { if (e.key === KEY) f(); }; listeners.add(f); addEventListener("storage", elsewhere); return () => { listeners.delete(f); removeEventListener("storage", elsewhere); }; }, read, () => NONE);
  const set = useCallback((id: string, when: number | undefined) => { const next = { ...read() }; if (when === undefined) delete next[id]; else next[id] = when; try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* stays for this visit only */ cached = { raw: cached.raw, value: next }; } listeners.forEach((f) => f()); }, []);
  return [moved, set] as const;
}
