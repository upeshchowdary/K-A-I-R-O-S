"use client";
/** What Maps shows. The page reads only from here and from ground.ts, so connecting the backend later changes these files and nothing else. */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useSpotData } from "@/features/atlas/data/useSpotData";
import { localJson } from "@/lib/api/client";
import type { ImageryInfo } from "@/app/api/maps/imagery/route";
import type { PlaceAt } from "@/app/api/maps/reverse/route";
import type { SatelliteSceneSummary } from "@/lib/maps/types";
import { dayIst } from "../words";
import type { View } from "./glass";

export type Point = [lng: number, lat: number];

/** Where the page opens before the farmer has saved a field: the canal's bend and the small fields north-east of Vijayawada. */
export const OPENING = { wide: { center: [80.8622, 16.5982] as Point, zoom: 14.6 }, tall: { center: [80.8552, 16.5968] as Point, zoom: 14.15 } };

const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
const shortMonth = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "Asia/Kolkata" });
const month = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/** The newest day the satellite passed with a mostly clear sky. Asked again only when the map has gone far. */
export function useCropDay([lng, lat]: Point, now: number) {
  const today = dayIst(now);
  const [found, setFound] = useState<{ day: string; seen: boolean } | null>(null);
  const cell = `${(Math.round(lng * 5) / 5).toFixed(1)},${(Math.round(lat * 5) / 5).toFixed(1)}`;
  useEffect(() => {
    let live = true;
    const [x, y] = cell.split(",").map(Number) as [number, number];
    void localJson<{ scenes: SatelliteSceneSummary[] }>(`/api/maps/satellite/search?bbox=${[x - 0.06, y - 0.06, x + 0.06, y + 0.06].map((n) => n.toFixed(2)).join(",")}&provider=auto`)
      .catch(() => null)
      .then((r) => {
        if (!live) return;
        const passes = r?.data?.scenes.filter((s) => s.provider === "sentinel2") ?? [];
        const clear = passes.find((s) => (s.cloudPct ?? 100) <= 25) ?? passes[0];
        setFound(clear ? { day: clear.date, seen: true } : { day: today, seen: false });
      });
    return () => { live = false; };
  }, [cell, today]);
  return found;
}

/** Which day the photograph under the middle of the map was taken. */
function usePhotoDay([lng, lat]: Point, zoom: number, on: boolean) {
  const [info, setInfo] = useState<string | null | undefined>(undefined);
  const where = on ? `lat=${lat.toFixed(2)}&lon=${lng.toFixed(2)}&z=${Math.round(zoom)}` : null;
  useEffect(() => {
    if (!where) return;
    let live = true;
    void localJson<ImageryInfo>(`/api/maps/imagery?${where}`).catch(() => null).then((r) => live && setInfo(r?.data?.date ?? null));
    return () => { live = false; };
  }, [where]);
  return info;
}

/** The two lines at the left of the strip: when, and what. */
export function useTaken(view: View, center: Point, zoom: number, crop: { day: string; seen: boolean } | null, t: Record<"photo" | "crops" | "cropsLately" | "water" | "waterYears" | "roads" | "roadsFrom" | "unknown", string>): [when: string, what: string] {
  const photo = usePhotoDay(center, zoom, view === "photo");
  return useMemo(() => {
    if (view === "photo") return [photo ? month.format(Date.parse(photo)) : photo === null ? t.unknown : "", t.photo];
    if (view === "crops") return [crop ? (crop.seen ? day.format(Date.parse(crop.day)) : t.cropsLately) : "", t.crops];
    return view === "water" ? [t.waterYears, t.water] : [t.roadsFrom, t.roads];
  }, [view, photo, crop, t]);
}

export interface Facts {
  name: string | null;
  area: string;
  busy: { name: boolean; weather: boolean; soil: boolean; water: boolean };
  temp: number | null;
  rain: boolean;
  wind: number | null;
  soil: string | null;
  well: { depth: number; km: number; month: string } | null;
  height: number | null;
}
/** A well further away than this says nothing about the water under this field. */
const NEAR_KM = 15;

/** Three things about one point. Late answers for an older point are dropped. */
export function useFacts(now: number): { load: (at: Point) => void; facts: Facts } {
  const s = useSpotData();
  const today = dayIst(now);
  const [place, setPlace] = useState<{ key: string; is: PlaceAt | null } | null>(null);
  const [asked, setAsked] = useState("");
  const { load: loadSpot } = s;
  const load = useCallback((at: Point) => {
    const key = at.join();
    setAsked(key);
    loadSpot(at[0], at[1]);
    void localJson<PlaceAt>(`/api/maps/reverse?lat=${at[1]}&lon=${at[0]}`).catch(() => null).then((r) => setPlace({ key, is: r?.data ?? null }));
  }, [loadSpot]);
  const facts = useMemo((): Facts => {
    const here = place?.key === asked ? place.is : null;
    const name = here?.village ?? here?.mandal ?? here?.district ?? null;
    const now = s.weather?.current;
    const well = s.ground?.stations.filter((w) => w.latestDepthM !== null && w.latestDate && w.distanceKm !== null && w.distanceKm <= NEAR_KM).sort((a, b) => a.distanceKm! - b.distanceKm!)[0];
    const soil = s.soil?.textureClass?.toLowerCase();
    return {
      name,
      area: [here?.mandal, here?.district].filter((x, i, all) => x && x !== name && all.indexOf(x) === i).join(", "),
      busy: { name: place?.key !== asked, weather: s.weatherLoading, soil: s.soilLoading, water: s.groundLoading || s.weatherLoading },
      temp: now?.tempC ?? null,
      rain: (now?.precipitationMm ?? 0) > 0.1,
      wind: now?.windKmh ?? null,
      soil: soil ? soil[0]!.toUpperCase() + soil.slice(1) : null,
      well: well ? { depth: well.latestDepthM!, km: Math.max(1, Math.round(well.distanceKm!)), month: (Date.parse(today) - Date.parse(well.latestDate!) < 300 * 864e5 ? shortMonth : month).format(Date.parse(well.latestDate!)) } : null,
      height: s.weather?.elevationM ?? null,
    };
  }, [place, asked, s.weather, s.weatherLoading, s.soil, s.soilLoading, s.ground, s.groundLoading, today]);
  return { load, facts };
}

/**
 * The farmer's own field. For now one point kept on this device: the account store (/api/farms/fields) needs a drawn
 * outline and a signed-in farmer, and this page asks for neither.
 */
export interface Mine { at: Point; name: string | null }
const KEY = "kairos.my-field";
const ears = new Set<() => void>();
let memo: { raw: string | null; mine: Mine | null } = { raw: null, mine: null };
export function readMine(): Mine | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { return memo.mine; }
  if (raw === memo.raw) return memo.mine;
  let mine: Mine | null = null;
  try {
    const m = JSON.parse(raw ?? "null") as Mine | null;
    if (m && Array.isArray(m.at) && m.at.length === 2 && m.at.every(Number.isFinite)) mine = { at: m.at, name: typeof m.name === "string" ? m.name : null };
  } catch { /* an unreadable note counts as no field */ }
  memo = { raw, mine };
  return mine;
}
export function keepMine(m: Mine | null) {
  const raw = m && JSON.stringify(m);
  try { if (raw) localStorage.setItem(KEY, raw); else localStorage.removeItem(KEY); } catch { /* private window: kept until the page closes */ }
  memo = { raw, mine: m };
  ears.forEach((f) => f());
}
const listen = (f: () => void) => { ears.add(f); return () => { ears.delete(f); }; };
export const useMine = () => useSyncExternalStore(listen, readMine, () => null);
