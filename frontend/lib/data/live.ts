"use client";
/** Live data hooks (weather route and local satellite layers). Pages read live data only through these. */
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { getLocal, getWeather } from "@/lib/api/client";
import { liveWeatherSchema } from "@/lib/weather";
import { marketReport } from "@/lib/market-report";

export type LiveState<T> = { status: "loading" | "ready" | "error"; data: T | null; reload: () => void };

/** Two readers of the same path within a few seconds share one request (Today's brief and its sky card). */
const shared = new Map<string, { at: number; text: Promise<string> }>();
function fetchShared(path: string): Promise<string> {
  const hit = shared.get(path);
  if (hit && Date.now() - hit.at < 5_000) return hit.text;
  const at = /^\/api\/weather\?lat=([-\d.]+)&lon=([-\d.]+)$/.exec(path);
  const text = at ? getWeather(Number(at[1]), Number(at[2])) : getLocal(path).then((r) => r.text());
  text.catch(() => shared.delete(path));
  shared.set(path, { at: Date.now(), text });
  return text;
}

function useJson<T>(path: string, schema: z.ZodType<T>, everyMs: number): LiveState<T> {
  const [state, setState] = useState<{ path: string; status: LiveState<T>["status"]; data: T | null; text?: string }>({ path, status: "loading", data: null });
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const text = await fetchShared(path);
        const data = schema.parse(JSON.parse(text));
        // an unchanged file keeps the same object, so the map is not rebuilt on every poll
        if (!controller.signal.aborted) setState((s) => (s.path === path && s.text === text ? { ...s, status: "ready" } : { path, status: "ready", data, text }));
      } catch {
        // keep the last good reading for this path on screen, marked as failed
        if (!controller.signal.aborted) setState((s) => ({ path, status: "error", data: s.path === path ? s.data : null }));
      }
    };
    void load();
    const timer = window.setInterval(load, everyMs);
    return () => { controller.abort(); clearInterval(timer); };
  }, [path, schema, everyMs, revision]);
  // never show one location's numbers under another while the new request is in flight
  return state.path === path ? { ...state, reload } : { status: "loading", data: null, reload };
}

export function useLiveWeather(lat: number, lon: number) {
  return useJson(`/api/weather?lat=${lat}&lon=${lon}`, liveWeatherSchema, 600_000);
}

export function useMarketReport(day: string) {
  return useJson(`/api/markets?day=${encodeURIComponent(day)}`, marketReport, 900_000);
}

const satelliteSchema = z.object({
  fetchedAt: z.string(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  width: z.number(), height: z.number(),
  demZoom: z.tuple([z.number(), z.number()]),
  scenes: z.array(z.object({ date: z.string(), acquired: z.string(), cloudPct: z.number(), rgb: z.string(), data: z.string() })).min(1),
});
export type Satellite = z.infer<typeof satelliteSchema>;
export const useSatellite = () => useJson("/regional/satellite.json", satelliteSchema, 3_600_000);

const referenceSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(z.object({
    type: z.literal("Feature"),
    properties: z.object({ kind: z.enum(["place", "road", "water"]), name: z.string(), rank: z.number().optional() }),
    geometry: z.union([
      z.object({ type: z.literal("Point"), coordinates: z.tuple([z.number(), z.number()]) }),
      z.object({ type: z.literal("LineString"), coordinates: z.array(z.tuple([z.number(), z.number()])) }),
    ]),
  })),
});
export type Reference = z.infer<typeof referenceSchema>;
export const useReference = () => useJson("/regional/reference.json", referenceSchema, 86_400_000);
