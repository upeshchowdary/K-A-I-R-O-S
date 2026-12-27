"use client";
/** What Maps shows. The page reads only from here and from ground.ts, so connecting the backend later changes these files and nothing else. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSpotData } from "@/features/atlas/data/useSpotData";
import { localJson } from "@/lib/api/client";
import type { ImageryInfo } from "@/app/api/maps/imagery/route";
import type { PlaceAt } from "@/app/api/maps/reverse/route";
import { dayIst } from "../words";
import type { View } from "./glass";

export type Point = [lng: number, lat: number];

const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
const shortMonth = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "Asia/Kolkata" });
const month = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/** Which day the photograph under the middle of the map was taken. */
function usePhotoDay([lng, lat]: Point, zoom: number, on: boolean) {
  const [info, setInfo] = useState<{ where: string; date: string | null } | null>(null);
  const where = on ? `lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}&z=${Math.round(zoom)}` : null;
  useEffect(() => {
    if (!where) return;
    let live = true;
    const timer = setTimeout(() => {
      void localJson<ImageryInfo>(`/api/maps/imagery?${where}`).catch(() => null).then((r) => live && setInfo({ where, date: r?.data?.date ?? null }));
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [where]);
  return info && info.where === where ? info.date : undefined;
}

/** The two lines at the left of the strip: when, and what. */
export function useTaken(view: View, center: Point, zoom: number, endDay: string, t: Record<"photo" | "crops" | "cropsLately" | "water" | "waterYears" | "roads" | "roadsFrom" | "unknown", string>): [when: string, what: string] {
  const photo = usePhotoDay(center, zoom, view === "photo");
  return useMemo(() => {
    if (view === "photo") return [photo ? month.format(Date.parse(photo)) : photo === null ? t.unknown : "", t.photo];
    if (view === "crops") return [`${day.format(Date.parse(endDay) - 30 * 864e5)} – ${day.format(Date.parse(endDay))}`, t.crops];
    return view === "water" ? [t.waterYears, t.water] : [t.roadsFrom, t.roads];
  }, [view, photo, endDay, t]);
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
  const latest = useRef(0);
  const load = useCallback((at: Point) => {
    const request = ++latest.current;
    const key = at.join();
    setAsked(key);
    loadSpot(at[0], at[1]);
    void localJson<PlaceAt>(`/api/maps/reverse?lat=${at[1]}&lon=${at[0]}`).catch(() => null).then((r) => { if (request === latest.current) setPlace({ key, is: r?.data ?? null }); });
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
