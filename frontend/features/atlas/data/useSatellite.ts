"use client";
import { useCallback, useEffect, useState } from "react";
import { localJson } from "@/lib/api/client";
import { bboxWidthDeg } from "@/lib/maps/geometry";
import type { PlanetStatus, SatelliteProviderId, SatelliteSceneSummary } from "@/lib/maps/types";

type BBox = [number, number, number, number];

/** Satellite passes over the area in view, the chosen date, and which imagery services are signed in. */
export function useSatellite() {
  const [provider, setProvider] = useState<SatelliteProviderId>("auto");
  const [scenes, setScenes] = useState<SatelliteSceneSummary[]>([]);
  const [fallbackReason, setFallbackReason] = useState<string | undefined>();
  const [date, setDate] = useState("");
  const [compareDate, setCompareDate] = useState("");
  const [compareOn, setCompareOn] = useState(false);
  const [catalogBox, setCatalogBox] = useState<BBox | null>(null);
  const [planet, setPlanet] = useState<PlanetStatus | null>(null);
  const [earthEngine, setEarthEngine] = useState(false);

  const refresh = useCallback(async (bbox: BBox, prov: SatelliteProviderId = "auto") => {
    // the catalogue is per area: over a wide view ask about the middle 13 km, which is what the user is looking at
    const capped: BBox =
      bboxWidthDeg(bbox) > 0.25
        ? [(bbox[0] + bbox[2]) / 2 - 0.06, (bbox[1] + bbox[3]) / 2 - 0.06, (bbox[0] + bbox[2]) / 2 + 0.06, (bbox[1] + bbox[3]) / 2 + 0.06]
        : bbox;
    setCatalogBox(capped);
    const res = await localJson<{ scenes: SatelliteSceneSummary[]; activeProvider: string; fallbackReason?: string }>(
      `/api/maps/satellite/search?bbox=${capped.join(",")}&provider=${prov}`,
    );
    if (!res.ok || !res.data) return;
    const list = res.data.scenes;
    setScenes(list);
    setFallbackReason(res.data.fallbackReason);
    if (list.length) {
      setDate((cur) => (list.some((s) => s.date === cur) ? cur : list[0]!.date));
      setCompareDate((cur) => (list.some((s) => s.date === cur) ? cur : list[Math.min(1, list.length - 1)]!.date));
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void Promise.all([localJson<PlanetStatus>("/api/maps/planet/status"), localJson<{ authenticated: boolean }>("/api/maps/ee/status")]).then(
        ([p, ee]) => {
          if (p.ok && p.data) setPlanet(p.data);
          setEarthEngine(Boolean(ee.ok && ee.data?.authenticated));
        },
      );
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  return {
    provider,
    setProvider,
    scenes,
    fallbackReason,
    date,
    setDate,
    compareDate,
    setCompareDate,
    compareOn,
    setCompareOn,
    catalogBox,
    planet,
    earthEngine,
    refresh,
  };
}
