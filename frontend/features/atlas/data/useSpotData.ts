"use client";
import { useCallback, useRef, useState } from "react";
import { localJson } from "@/lib/api/client";
import type { GroundwaterStation, PlaceWeather, SoilProfile } from "@/lib/maps/types";

export interface GroundwaterPayload {
  stations: GroundwaterStation[];
  state: string;
  district: string;
  source: string;
  disclaimer: string;
}

/**
 * The spot: the one point every number in the panel belongs to. Setting it fetches weather, soil and groundwater for
 * that point. What was known of an older spot goes at once, and its late answers are dropped.
 */
/** a service that says nothing for this long will not answer: the card then says so */
const ask = (): RequestInit => ({ cache: "default", signal: AbortSignal.timeout(20_000) });
const none = () => {};

export function useSpotData() {
  const seq = useRef(0);
  const [weather, setWeather] = useState<PlaceWeather | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [soil, setSoil] = useState<SoilProfile | null>(null);
  const [soilLoading, setSoilLoading] = useState(false);
  const [ground, setGround] = useState<GroundwaterPayload | null>(null);
  const [groundLoading, setGroundLoading] = useState(false);

  const load = useCallback((lon: number, lat: number, state?: string, district?: string) => {
    const my = ++seq.current;
    const current = () => my === seq.current;
    setWeather(null); setSoil(null); setGround(null);
    setWeatherLoading(true);
    void localJson<PlaceWeather>(`/api/maps/weather?lon=${lon}&lat=${lat}`, ask())
      .then((r) => current() && setWeather(r.data), none)
      .finally(() => current() && setWeatherLoading(false));

    setSoilLoading(true);
    void localJson<SoilProfile>(`/api/maps/soil?lon=${lon}&lat=${lat}`, ask())
      .then((r) => current() && setSoil(r.data), none)
      .finally(() => current() && setSoilLoading(false));

    setGroundLoading(true);
    // the outlines of the districts are large: they come with the first question that needs them, not with the page
    void import("@/lib/maps/district").then(({ findDistrictByPoint }) => findDistrictByPoint(lon, lat), () => null).then((dist) => {
      const q = new URLSearchParams({ lon: String(lon), lat: String(lat) });
      const effState = state ?? (dist ? "Andhra Pradesh" : undefined), effDistrict = district ?? dist?.name;
      if (effState) q.set("state", effState);
      if (effDistrict) q.set("district", effDistrict);
      return localJson<GroundwaterPayload>(`/api/maps/groundwater?${q}`, ask());
    })
      .then((r) => current() && setGround(r.data), none)
      .finally(() => current() && setGroundLoading(false));
  }, []);

  return { load, weather, weatherLoading, soil, soilLoading, ground, groundLoading };
}
