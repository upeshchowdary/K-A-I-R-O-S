"use client";
import { useEffect, useRef } from "react";
import type { Map as MLMap } from "maplibre-gl";

/**
 * Where the pointer is: latitude, longitude and (in 3D) height above sea level, updated once a frame straight
 * into the DOM. MapLibre returns terrain height multiplied by the relief scale, so it is divided back here
 * (the old page showed the delta 1.8× too high).
 */
export function CursorReadout({ map, ready, exaggeration, threeD, heightLabel }: { map: MLMap | null; ready: boolean; exaggeration: number; threeD: boolean; heightLabel: string }) {
  const el = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!map || !ready) return;
    let raf = 0;
    let last: { lng: number; lat: number } | null = null;
    const paint = () => {
      raf = 0;
      if (!el.current || !last) return;
      const { lng, lat } = last;
      let text = `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? "N" : "S"}  ${Math.abs(lng).toFixed(5)}° ${lng >= 0 ? "E" : "W"}`;
      if (threeD) {
        const h = map.queryTerrainElevation([lng, lat]);
        if (h !== null && Number.isFinite(h)) text += `  ·  ${heightLabel.replace("{m}", String(Math.round(h / exaggeration)))}`;
      }
      el.current.textContent = text;
    };
    const onMove = (e: { lngLat: { lng: number; lat: number } }) => {
      last = e.lngLat;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const onLeave = () => {
      last = null;
      if (el.current) el.current.textContent = "";
    };
    map.on("mousemove", onMove);
    map.getCanvas().addEventListener("mouseleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      map.off("mousemove", onMove);
      map.getCanvas().removeEventListener("mouseleave", onLeave);
    };
  }, [map, ready, exaggeration, threeD, heightLabel]);

  return <span ref={el} className="atl-cursor num" aria-hidden />;
}
