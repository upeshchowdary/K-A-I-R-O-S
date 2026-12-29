"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { buildAtlasStyle, type AtlasView } from "./style";
const WORLD_CENTER: [number, number] = [0, 0];
import { swapToFallbackDem } from "./overlays";

export interface MoveState {
  center: [number, number];
  zoom: number;
  bounds: [number, number, number, number];
}

interface Handlers {
  onClick?: (ev: MapMouseEvent, m: MLMap) => void;
  /** a drag, rotate or zoom that the user made (not a camera animation we started) */
  onUserGesture?: () => void;
  onLoad?: (m: MLMap, ml: typeof import("maplibre-gl")) => void;
  onTileError?: (sourceId: string, url: string) => void;
  terrain: () => { on: boolean; exaggeration: number };
}

/**
 * Creates the MapLibre map once and owns its lifecycle. The component above it re-renders only on `moveend`
 * (the camera state that data depends on); per-frame readouts (compass, cursor) subscribe to the map directly.
 */
export function useAtlasMap(container: RefObject<HTMLDivElement | null>, enabled: boolean, initialView: AtlasView, handlers: Handlers) {
  const mapRef = useRef<MLMap | null>(null);
  const mlRef = useRef<typeof import("maplibre-gl") | null>(null);
  const h = useRef(handlers);
  const [ready, setReady] = useState(false);
  // the live instances as state, so render code never reads a ref
  const [map, setMap] = useState<MLMap | null>(null);
  const [ml, setMl] = useState<typeof import("maplibre-gl") | null>(null);
  const [failed, setFailed] = useState(false);
  const [move, setMove] = useState<MoveState>({ center: WORLD_CENTER, zoom: 1.6, bounds: [-180, -85, 180, 85] });

  useEffect(() => {
    h.current = handlers;
  });

  useEffect(() => {
    if (!enabled || !container.current) return;
    let cancelled = false;
    let m: MLMap | null = null;
    let ro: ResizeObserver | null = null;

    (async () => {
      try {
        const ml = await import("maplibre-gl");
        if (cancelled || !container.current) return;
        mlRef.current = ml;
        ml.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
        // every picture of every map waits in one line, 16 at a time: a dozen satellite pictures that take seconds each
        // would keep the photograph from even being asked for
        ml.setMaxParallelImageRequests(96);
        const coarse = window.matchMedia("(pointer: coarse)").matches;
        m = new ml.Map({
          container: container.current,
          style: buildAtlasStyle(initialView),
          center: WORLD_CENTER,
          zoom: 1.6,
          minZoom: 1.6,
          maxZoom: 20,
          maxPitch: 80,
          attributionControl: false,
          // a phone's single finger scrolls the page only when the map is not the whole screen; ours is
          cooperativeGestures: false,
          fadeDuration: 180,
          pixelRatio: Math.min(window.devicePixelRatio || 1, coarse ? 2 : 2.5),
          canvasContextAttributes: { antialias: true },
          maxTileCacheZoomLevels: 6,
        } as ConstructorParameters<typeof ml.Map>[0]);
        mapRef.current = m;
        m.getCanvas().setAttribute("aria-label", "Interactive map");
        m.addControl(new ml.AttributionControl({ compact: true }), "bottom-right");
        m.addControl(new ml.ScaleControl({ maxWidth: 96, unit: "metric" }), "bottom-left");
        // the credits start folded to their (i) button: opened, they run under the field tools
        m.once("load", () => m?.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"));

        const emitMove = () => {
          if (!m) return;
          const c = m.getCenter();
          const b = m.getBounds();
          setMove({
            center: [Number(c.lng.toFixed(5)), Number(c.lat.toFixed(5))],
            zoom: Math.round(m.getZoom() * 10) / 10,
            bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
          });
        };
        m.on("moveend", emitMove);
        for (const ev of ["dragstart", "rotatestart", "pitchstart"] as const) {
          m.on(ev, (e: { originalEvent?: Event }) => {
            if (e.originalEvent) h.current.onUserGesture?.();
          });
        }
        m.on("wheel", () => h.current.onUserGesture?.());
        m.on("click", (ev) => m && h.current.onClick?.(ev, m));
        // Chrome drops a WebGL context now and then (GPU busy, driver reset) and MapLibre restores it: only a
        // context that stays lost for 3 s means the map cannot be drawn
        let lostTimer = 0;
        m.on("webglcontextlost", () => {
          console.warn("[atlas] WebGL context lost; waiting for it to come back");
          window.clearTimeout(lostTimer);
          lostTimer = window.setTimeout(() => setFailed(true), 3000);
        });
        m.on("webglcontextrestored", () => window.clearTimeout(lostTimer));
        m.on("error", (ev) => {
          const e = ev as unknown as { sourceId?: string; error?: { message?: string; url?: string } };
          const msg = String(e.error?.message ?? "");
          if (!m) return;
          if ((e.sourceId === "dem" || e.sourceId === "dem-terrain") && !msg.includes("AbortError")) {
            const t = h.current.terrain();
            swapToFallbackDem(m, t.on, t.exaggeration);
          }
          if (e.sourceId) h.current.onTileError?.(e.sourceId, e.error?.url ?? "");
        });
        m.on("load", () => {
          if (!m) return;
          container.current?.setAttribute("data-loaded", "1");
          h.current.onLoad?.(m, ml);
          emitMove();
          setMap(m);
          // test scripts read the camera and layers from here; development builds only
          if (process.env.NODE_ENV !== "production") (window as unknown as { __atlasMap?: MLMap }).__atlasMap = m;
          setMl(ml);
          setReady(true);
        });
        if (typeof ResizeObserver !== "undefined") {
          ro = new ResizeObserver(() => m?.resize());
          ro.observe(container.current);
        }
      } catch (err) {
        console.warn("[atlas] the map could not start", err);
        setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      ro?.disconnect();
      setReady(false);
      setMap(null);
      m?.remove();
      mapRef.current = null;
    };
    // the map is created once; the initial view only seeds the style
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return { mapRef, map, ml, ready, failed, move };
}
