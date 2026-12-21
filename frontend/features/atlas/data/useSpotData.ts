"use client";
import { useCallback, useRef, useState } from "react";
import { localJson } from "@/lib/api/client";
import { findDistrictByPoint } from "@/lib/maps/apRegistry";
import type { AirQualityStation, GroundwaterStation, SoilProfile } from "@/lib/maps/types";
import type { WeatherResponsePayload } from "@/components/maps/EnvironmentInspectorPanel";
import { DEFAULT_CENTER } from "../engine/sources";

export interface GroundwaterPayload {
  stations: GroundwaterStation[];
  state: string;
  district: string;
  source: string;
  disclaimer: string;
}

export interface AirQualityPayload {
  stations: AirQualityStation[];
  openAqConfigured: boolean;
  openAqError?: string;
  regionalModel: {
    source: string;
    spatialCoverage: string;
    time: string;
    pm25: number | null;
    pm10: number | null;
    co: number | null;
    no2: number | null;
    so2: number | null;
    o3: number | null;
    europeanAqi: number | null;
  } | null;
}

/**
 * The spot: the one point every number in the panel belongs to. Setting it fetches weather, soil, air and
 * groundwater for that point; answers for an older spot are dropped when they arrive late.
 */
export function useSpotData() {
  const [spot, setSpot] = useState<[number, number]>(DEFAULT_CENTER);
  const seq = useRef(0);
  const [weather, setWeather] = useState<WeatherResponsePayload | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [soil, setSoil] = useState<SoilProfile | null>(null);
  const [soilLoading, setSoilLoading] = useState(false);
  const [air, setAir] = useState<AirQualityPayload | null>(null);
  const [airLoading, setAirLoading] = useState(false);
  const [ground, setGround] = useState<GroundwaterPayload | null>(null);
  const [groundLoading, setGroundLoading] = useState(false);

  const load = useCallback((lon: number, lat: number, state?: string, district?: string) => {
    const my = ++seq.current;
    const current = () => my === seq.current;
    setSpot([lon, lat]);
    const dist = findDistrictByPoint(lon, lat);
    const effState = state ?? (dist ? "Andhra Pradesh" : undefined);
    const effDistrict = district ?? dist?.name;

    setWeatherLoading(true);
    void localJson<WeatherResponsePayload>(`/api/maps/weather?lon=${lon}&lat=${lat}`)
      .then((r) => current() && setWeather(r.ok ? r.data : null))
      .finally(() => current() && setWeatherLoading(false));

    setSoilLoading(true);
    void localJson<SoilProfile>(`/api/maps/soil?lon=${lon}&lat=${lat}`)
      .then((r) => current() && setSoil(r.ok ? r.data : null))
      .finally(() => current() && setSoilLoading(false));

    setAirLoading(true);
    void localJson<AirQualityPayload>(`/api/maps/air-quality?lon=${lon}&lat=${lat}`)
      .then((r) => current() && setAir(r.ok ? r.data : null))
      .finally(() => current() && setAirLoading(false));

    setGroundLoading(true);
    const q = new URLSearchParams({ lon: String(lon), lat: String(lat) });
    if (effState) q.set("state", effState);
    if (effDistrict) q.set("district", effDistrict);
    void localJson<GroundwaterPayload>(`/api/maps/groundwater?${q}`)
      .then((r) => current() && setGround(r.ok ? r.data : null))
      .finally(() => current() && setGroundLoading(false));
  }, []);

  return { spot, load, weather, weatherLoading, soil, soilLoading, air, airLoading, ground, groundLoading };
}
