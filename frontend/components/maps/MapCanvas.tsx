"use client";
/**
 * MapLibre canvas with a fully local style: no tiles, glyphs, sprites or remote requests.
 * Labels are DOM markers (no glyph PBFs needed). Highlight via feature-state; data updates via setData.
 * The instance and listeners are removed on unmount (GPU context released).
 */
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import type { Map as MLMap, Marker, GeoJSONSource, StyleSpecification, LngLatBoundsLike } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

export type MapMode = "field" | "markets" | "regional";
export interface MapFeature { id: string; ring?: [number, number][]; point?: [number, number]; color: string | null; label: string }
export interface MapCanvasHandle { zoomIn(): void; zoomOut(): void; fit(): void; north(): void }

const HATCH = (() => {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas"); c.width = 12; c.height = 12;
  const g = c.getContext("2d")!; g.fillStyle = "#EEF1ED"; g.fillRect(0, 0, 12, 12);
  g.strokeStyle = "#8E9A91"; g.lineWidth = 2; g.beginPath(); g.moveTo(-3, 3); g.lineTo(3, -3); g.moveTo(0, 12); g.lineTo(12, 0); g.moveTo(9, 15); g.lineTo(15, 9); g.stroke();
  return g.getImageData(0, 0, 12, 12);
})();

const STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: "bg", type: "background", paint: { "background-color": "#EEF2EA" } }],
};

const fc = (fs: MapFeature[]) => ({
  type: "FeatureCollection" as const,
  features: fs.map((f) => ({
    type: "Feature" as const, id: f.id, properties: { id: f.id, color: f.color ?? "", nodata: f.color === null ? 1 : 0 },
    geometry: f.ring ? { type: "Polygon" as const, coordinates: [f.ring] } : { type: "Point" as const, coordinates: f.point! },
  })),
});

function bounds(fs: MapFeature[]): LngLatBoundsLike {
  const pts = fs.flatMap((f) => (f.ring ?? (f.point ? [f.point] : [])));
  const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
}

export function MapCanvas({ mode, features, context, canal, selected, onSelect, onFail, reducedMotion, label, handleRef }: {
  mode: MapMode; features: MapFeature[]; context: [number, number][][]; canal: [number, number][]; selected: string | null;
  onSelect: (id: string | null) => void; onFail: () => void; reducedMotion: boolean; label: string; handleRef: Ref<MapCanvasHandle>;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const ready = useRef(false);
  const prevSel = useRef<string | null>(null);
  const latest = useRef({ features, mode, onSelect, reducedMotion });
  useEffect(() => { latest.current = { features, mode, onSelect, reducedMotion }; });

  const dur = () => (latest.current.reducedMotion ? 0 : 450);
  const fitNow = () => { const m = map.current; if (m && latest.current.features.length) m.fitBounds(bounds(latest.current.features), { padding: 48, duration: dur(), maxZoom: latest.current.mode === "field" ? 17.2 : 10 }); };

  useImperativeHandle(handleRef, () => ({
    zoomIn: () => map.current?.zoomIn({ duration: dur() }),
    zoomOut: () => map.current?.zoomOut({ duration: dur() }),
    fit: fitNow,
    north: () => map.current?.resetNorthPitch({ duration: dur() }),
  }));

  // create once
  useEffect(() => {
    let cancelled = false;
    let m: MLMap | null = null;
    (async () => {
      try {
        const ml = await import("maplibre-gl");
        if (cancelled || !el.current) return;
        ml.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
        m = new ml.Map({
          container: el.current, style: STYLE, center: [0.0004, 0.0009], zoom: 15.5, attributionControl: false,
          cooperativeGestures: true, dragRotate: false, pitchWithRotate: false, maxZoom: 19, minZoom: 6, fadeDuration: 0,
        });
        map.current = m;
        m.getCanvas().setAttribute("aria-label", label);
        m.on("webglcontextlost", () => onFail());
        m.on("error", (e) => { if (String(e.error?.message ?? "").toLowerCase().includes("webgl")) onFail(); });
        m.on("load", () => {
          if (!m) return;
          if (HATCH) m.addImage("hatch", HATCH);
          m.addSource("context", { type: "geojson", data: { type: "FeatureCollection", features: context.map((r, i) => ({ type: "Feature", properties: { i }, geometry: { type: "Polygon", coordinates: [r] } })) } });
          m.addSource("canal", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [canal] } } });
          m.addSource("items", { type: "geojson", data: fc(latest.current.features), promoteId: "id" });
          m.addLayer({ id: "context-fill", type: "fill", source: "context", paint: { "fill-color": "#E1E7DC", "fill-outline-color": "#C6D0C3" } });
          m.addLayer({ id: "canal", type: "fill", source: "canal", paint: { "fill-color": "#9CC7D3" } });
          m.addLayer({ id: "items-fill", type: "fill", source: "items", filter: ["all", ["==", ["geometry-type"], "Polygon"], ["==", ["get", "nodata"], 0]], paint: { "fill-color": ["get", "color"], "fill-opacity": 0.92 } });
          m.addLayer({ id: "items-nodata", type: "fill", source: "items", filter: ["all", ["==", ["geometry-type"], "Polygon"], ["==", ["get", "nodata"], 1]], paint: { "fill-pattern": "hatch" } });
          m.addLayer({ id: "items-line", type: "line", source: "items", filter: ["==", ["geometry-type"], "Polygon"], paint: { "line-color": ["case", ["boolean", ["feature-state", "selected"], false], "#063822", "#ffffff"], "line-width": ["case", ["boolean", ["feature-state", "selected"], false], 4, 1.6] } });
          m.addLayer({ id: "items-point", type: "circle", source: "items", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": ["case", ["boolean", ["feature-state", "selected"], false], 12, 9], "circle-color": ["case", ["==", ["get", "nodata"], 1], "#B9C3BB", ["get", "color"]], "circle-stroke-color": "#063822", "circle-stroke-width": ["case", ["boolean", ["feature-state", "selected"], false], 4, 2] } });
          const pick = (e: { point: { x: number; y: number } }) => {
            const hit = m!.queryRenderedFeatures([e.point.x, e.point.y] as never, { layers: ["items-fill", "items-nodata", "items-point"] })[0];
            latest.current.onSelect(hit ? String(hit.properties?.id) : null);
          };
          m.on("click", pick);
          for (const l of ["items-fill", "items-nodata", "items-point"]) {
            m.on("mouseenter", l, () => { m!.getCanvas().style.cursor = "pointer"; });
            m.on("mouseleave", l, () => { m!.getCanvas().style.cursor = ""; });
          }
          ready.current = true;
          el.current?.setAttribute("data-loaded", "1");
          syncData(); fitNow();
        });
      } catch { onFail(); }
    })();
    return () => {
      cancelled = true;
      markers.current.forEach((mk) => mk.remove()); markers.current = [];
      ready.current = false;
      m?.remove(); map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function syncData() {
    const m = map.current; if (!m || !ready.current) return;
    (m.getSource("items") as GeoJSONSource).setData(fc(latest.current.features));
    // DOM labels (few features → cheap; no glyph downloads)
    markers.current.forEach((mk) => mk.remove()); markers.current = [];
    import("maplibre-gl").then((ml) => {
      for (const f of latest.current.features) {
        const pos = f.point ?? centroid(f.ring!);
        const div = document.createElement("div");
        div.className = "map-label"; div.textContent = f.label; div.setAttribute("aria-hidden", "true");
        markers.current.push(new ml.Marker({ element: div, anchor: f.point ? "left" : "center", offset: f.point ? [14, 0] : [0, 0] }).setLngLat(pos as [number, number]).addTo(m));
      }
    });
    // re-apply selection after data (re)loads — covers selections made before the map was ready
    const sel = prevSel.current;
    if (sel && latest.current.features.some((f) => f.id === sel)) m.setFeatureState({ source: "items", id: sel }, { selected: true });
    const showCtx = latest.current.mode === "field";
    m.setLayoutProperty("context-fill", "visibility", showCtx ? "visible" : "none");
  }

  // data / mode changes
  useEffect(() => { syncData(); }, [features]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready.current) fitNow(); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // selection via feature-state (no source rebuild)
  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) { prevSel.current = selected; return; }
    if (prevSel.current) m.setFeatureState({ source: "items", id: prevSel.current }, { selected: false });
    if (selected && features.some((f) => f.id === selected)) {
      m.setFeatureState({ source: "items", id: selected }, { selected: true });
      const f = features.find((x) => x.id === selected)!;
      m.easeTo({ center: (f.point ?? centroid(f.ring!)) as [number, number], duration: dur() });
    }
    prevSel.current = selected;
  }, [selected, features]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className="map-canvas" role="region" aria-label={label} style={{ position: "absolute", inset: 0 }} />;
}

function centroid(r: [number, number][]): [number, number] {
  const pts = r.slice(0, -1);
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
}

export function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
}
