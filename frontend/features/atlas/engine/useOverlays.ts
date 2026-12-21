"use client";
import { useEffect } from "react";
import type { ExpressionSpecification, Map as MLMap } from "maplibre-gl";
import { AP_DISTRICTS } from "@/lib/maps/apRegistry";
import { AP_DISTRICT_GEOJSON, acresAndCents } from "@/lib/maps/agro";
import { LAYER_CATALOG } from "@/lib/maps/layerCatalog";
import type { AirQualityStation, GroundwaterStation, MapLayerId, SavedField, SearchPlaceResult } from "@/lib/maps/types";
import { EMPTY, ensureLayer, setVisible, upsertGeoJson, upsertImage, upsertRasterTiles } from "./overlays";
import { FONT } from "./sources";
import type { AtlasView } from "./style";

const PADDY = "#0d7a42";
const AMBER = "#c7820a";
const WATER = "#1f6fb2";

interface Inputs {
  map: MLMap | null;
  ready: boolean;
  view: AtlasView;
  layers: MapLayerId[];
  opacities: Partial<Record<MapLayerId, number>>;
  fields: SavedField[];
  selectedFieldId: string | null;
  search: SearchPlaceResult | null;
  farmland: unknown;
  water: unknown;
  groundwater: GroundwaterStation[] | null;
  air: AirQualityStation[] | null;
  ee: { active: boolean; satIndex: string | null; date: string; attribution: string };
  fallback: { url: string | null; bbox: [number, number, number, number] | null; opacity: number };
  districtAttribution: string;
}

/** Text over imagery is white on a dark halo; over the white map it is ink on white. */
function textPaint(view: AtlasView, color?: string) {
  return view === "satellite"
    ? { "text-color": "#ffffff", "text-halo-color": "rgba(8,12,9,0.82)", "text-halo-width": 1.4, "text-halo-blur": 0.5 }
    : { "text-color": color ?? "#1d211e", "text-halo-color": "#ffffff", "text-halo-width": 1.6, "text-halo-blur": 0 };
}

/**
 * Every data overlay, each in its own effect with only its own inputs, so a weather reload never touches the
 * fields and a date change only swaps one raster's tiles.
 */
export function useOverlays(i: Inputs) {
  const { map: m, ready, view } = i;
  const on = (id: MapLayerId) => i.layers.includes(id);
  const op = (id: MapLayerId, fallback: number) => i.opacities[id] ?? fallback;

  // districts: outline plus a name at the district's label point
  const districtsOn = on("admin_boundaries");
  const districtOpacity = op("admin_boundaries", 0.85);
  useEffect(() => {
    if (!m || !ready) return;
    const sat = view === "satellite";
    upsertGeoJson(m, "atlas-districts", districtsOn ? AP_DISTRICT_GEOJSON : EMPTY, i.districtAttribution);
    ensureLayer(m, {
      id: "atlas-districts-line",
      type: "line",
      source: "atlas-districts",
      layout: { "line-join": "round" },
      paint: {
        "line-color": sat ? "#f3f1e4" : "#3d5a47",
        "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.8, 10, 1.4, 14, 2.2],
        "line-opacity": districtOpacity * (sat ? 0.75 : 0.6),
        "line-dasharray": [5, 2.5],
      },
    }, "shapes");
    upsertGeoJson(m, "atlas-district-names", {
      type: "FeatureCollection",
      features: districtsOn ? AP_DISTRICTS.map((d) => ({ type: "Feature", properties: { name: d.shortLabel }, geometry: { type: "Point", coordinates: d.labelCenter } })) : [],
    });
    ensureLayer(m, {
      id: "atlas-district-names",
      type: "symbol",
      source: "atlas-district-names",
      minzoom: 6.5,
      maxzoom: 10.5,
      layout: { "text-field": ["upcase", ["get", "name"]], "text-font": [...FONT.bold], "text-size": 11, "text-letter-spacing": 0.12, "text-max-width": 10 },
      paint: { ...textPaint(view, "#3d5a47"), "text-opacity": 0.9 },
    }, "points");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, ready, view, districtsOn, districtOpacity]);

  // the searched place's outline
  const search = i.search;
  useEffect(() => {
    if (!m || !ready) return;
    const sat = view === "satellite";
    upsertGeoJson(m, "atlas-search", search?.geojson ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: search.geojson }] } : EMPTY);
    ensureLayer(m, { id: "atlas-search-fill", type: "fill", source: "atlas-search", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": sat ? "#ffffff" : PADDY, "fill-opacity": 0.06 } }, "shapes");
    ensureLayer(m, { id: "atlas-search-line", type: "line", source: "atlas-search", layout: { "line-join": "round" }, paint: { "line-color": sat ? "#ffe08a" : PADDY, "line-width": 2.4, "line-opacity": 0.95 } }, "shapes");
  }, [m, ready, view, search]);

  // saved fields, with their name and size written inside
  const fieldsOn = on("my_fields");
  const { fields, selectedFieldId } = i;
  useEffect(() => {
    if (!m || !ready) return;
    const sat = view === "satellite";
    const feats = fieldsOn
      ? fields.map((f) => {
          const ac = acresAndCents(f.areaAcres ?? 0);
          return {
            type: "Feature",
            id: f.id,
            properties: { id: f.id, name: f.name, size: f.areaAcres ? `${ac.acres} ac ${ac.cents} c` : "", sel: f.id === selectedFieldId ? 1 : 0 },
            geometry: { type: "Polygon", coordinates: [f.ring] },
          };
        })
      : [];
    upsertGeoJson(m, "atlas-fields", { type: "FeatureCollection", features: feats });
    const sel = ["==", ["get", "sel"], 1] as ExpressionSpecification;
    ensureLayer(m, { id: "atlas-fields-fill", type: "fill", source: "atlas-fields", paint: { "fill-color": ["case", sel, AMBER, PADDY], "fill-opacity": ["case", sel, 0.22, sat ? 0.14 : 0.18] } }, "shapes");
    ensureLayer(m, {
      id: "atlas-fields-line",
      type: "line",
      source: "atlas-fields",
      layout: { "line-join": "round" },
      paint: { "line-color": ["case", sel, "#ffd166", sat ? "#ffffff" : PADDY], "line-width": ["case", sel, 3.2, 2], "line-opacity": 0.95 },
    }, "shapes");
    ensureLayer(m, {
      id: "atlas-fields-label",
      type: "symbol",
      source: "atlas-fields",
      minzoom: 13,
      layout: {
        "text-field": ["format", ["get", "name"], { "font-scale": 1 }, "\n", {}, ["get", "size"], { "font-scale": 0.82 }],
        "text-font": [...FONT.bold],
        "text-size": 12.5,
        "text-max-width": 9,
        "text-allow-overlap": false,
      },
      paint: textPaint(view, "#08341f"),
    }, "points");
  }, [m, ready, view, fieldsOn, fields, selectedFieldId]);

  // OSM farmland and canals fetched for the view (heavier, so only when switched on)
  const farmlandOn = on("agricultural_land");
  const farmlandOpacity = op("agricultural_land", 0.32);
  const farmland = i.farmland;
  useEffect(() => {
    if (!m || !ready) return;
    upsertGeoJson(m, "atlas-farmland", farmlandOn && farmland ? farmland : EMPTY);
    ensureLayer(m, { id: "atlas-farmland-fill", type: "fill", source: "atlas-farmland", paint: { "fill-color": "#65a30d", "fill-opacity": farmlandOpacity } }, "shapes");
  }, [m, ready, farmlandOn, farmlandOpacity, farmland]);

  const canalsOn = on("irrigation_canals");
  const canalOpacity = op("irrigation_canals", 0.85);
  const water = i.water;
  useEffect(() => {
    if (!m || !ready) return;
    const sat = view === "satellite";
    upsertGeoJson(m, "atlas-water", canalsOn && water ? water : EMPTY);
    ensureLayer(m, { id: "atlas-water-fill", type: "fill", source: "atlas-water", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#38bdf8", "fill-opacity": canalOpacity * 0.35 } }, "shapes");
    ensureLayer(m, {
      id: "atlas-water-line",
      type: "line",
      source: "atlas-water",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": sat ? "#7dd3fc" : WATER, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.2, 15, 3], "line-opacity": canalOpacity },
    }, "shapes");
  }, [m, ready, view, canalsOn, canalOpacity, water]);

  // groundwater wells and air stations: dots with a short reading beside them
  const gwOn = on("groundwater");
  const gw = i.groundwater;
  useEffect(() => {
    if (!m || !ready) return;
    upsertGeoJson(m, "atlas-gw", {
      type: "FeatureCollection",
      features:
        gwOn && gw
          ? gw.map((s) => ({
              type: "Feature",
              properties: { stationCode: s.stationCode, depthM: s.latestDepthM ?? -1, label: `${s.stationName.slice(0, 18)} · ${s.latestDepthM !== null ? `${s.latestDepthM} m` : "—"}` },
              geometry: { type: "Point", coordinates: [s.lon, s.lat] },
            }))
          : [],
    });
    ensureLayer(m, {
      id: "atlas-gw-dot",
      type: "circle",
      source: "atlas-gw",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 4, 13, 7.5],
        "circle-color": ["step", ["get", "depthM"], "#94a3b8", 0, "#38bdf8", 5, WATER, 15, "#1e3a8a"],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
        "circle-pitch-alignment": "map",
      },
    }, "points");
    ensureLayer(m, {
      id: "atlas-gw-label",
      type: "symbol",
      source: "atlas-gw",
      minzoom: 9.5,
      layout: { "text-field": ["get", "label"], "text-font": [...FONT.regular], "text-size": 11.5, "text-anchor": "left", "text-offset": [0.9, 0], "text-optional": true },
      paint: textPaint(view, WATER),
    }, "points");
  }, [m, ready, view, gwOn, gw]);

  const aqOn = on("air_quality");
  const aq = i.air;
  useEffect(() => {
    if (!m || !ready) return;
    upsertGeoJson(m, "atlas-aq", {
      type: "FeatureCollection",
      features:
        aqOn && aq
          ? aq.map((s) => ({
              type: "Feature",
              properties: { id: s.id, naqi: s.naqi ?? -1, label: `${s.name.split(",")[0]!.slice(0, 18)} · ${s.naqi !== null ? `AQI ${s.naqi}` : "—"}` },
              geometry: { type: "Point", coordinates: [s.lon, s.lat] },
            }))
          : [],
    });
    ensureLayer(m, {
      id: "atlas-aq-dot",
      type: "circle",
      source: "atlas-aq",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 4, 13, 7.5],
        // India's National AQI bands
        "circle-color": ["step", ["get", "naqi"], "#94a3b8", 0, "#16a34a", 51, "#84cc16", 101, "#eab308", 201, "#f97316", 301, "#dc2626", 401, "#7f1d1d"],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
        "circle-pitch-alignment": "map",
      },
    }, "points");
    ensureLayer(m, {
      id: "atlas-aq-label",
      type: "symbol",
      source: "atlas-aq",
      minzoom: 9.5,
      layout: { "text-field": ["get", "label"], "text-font": [...FONT.regular], "text-size": 11.5, "text-anchor": "left", "text-offset": [0.9, 0], "text-optional": true },
      paint: textPaint(view),
    }, "points");
  }, [m, ready, view, aqOn, aq]);

  // Earth Engine: the chosen satellite index, and each catalogue layer that is switched on
  const { active: eeOn, satIndex, date, attribution } = i.ee;
  const satOpacity = i.layers.find((l) => LAYER_CATALOG.find((c) => c.id === l)?.exclusiveGroup === "satellite_raster");
  const satOp = satOpacity ? op(satOpacity, 0.88) : 0.88;
  useEffect(() => {
    if (!m || !ready) return;
    upsertRasterTiles(m, "atlas-ee-sat", eeOn && satIndex && date ? `/api/maps/ee/tiles/${satIndex}/{z}/{x}/{y}?date=${date}` : null, { opacity: satOp, attribution });
  }, [m, ready, eeOn, satIndex, date, satOp, attribution]);

  const eeKey = LAYER_CATALOG.filter((d) => d.earthEngine && on(d.id))
    .map((d) => `${d.id}:${op(d.id, d.defaultOpacity)}`)
    .join("|");
  useEffect(() => {
    if (!m || !ready) return;
    const today = new Date().toISOString().slice(0, 10);
    const enabled = new Map(eeKey.split("|").filter(Boolean).map((s) => [s.split(":")[0]!, Number(s.split(":")[1])]));
    for (const def of LAYER_CATALOG) {
      if (!def.earthEngine) continue;
      const opacity = enabled.get(def.id);
      upsertRasterTiles(m, `atlas-ee-${def.id}`, eeOn && opacity !== undefined ? `/api/maps/ee/tiles/${def.earthEngine}/{z}/{x}/{y}?date=${date || today}` : null, {
        opacity: opacity ?? def.defaultOpacity,
        minzoom: def.minZoom ?? 0,
        attribution,
      });
    }
  }, [m, ready, eeOn, eeKey, date, attribution]);

  // Copernicus / Planet picture of the area when Earth Engine is not signed in
  const { url: fbUrl, bbox: fbBox, opacity: fbOp } = i.fallback;
  const fbKey = fbBox?.join(",");
  useEffect(() => {
    if (!m || !ready) return;
    upsertImage(m, "atlas-sat-image", fbUrl, fbBox, fbOp);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, ready, fbUrl, fbKey, fbOp]);

  // when a label set is switched off, its dots go too
  useEffect(() => {
    if (!m || !ready) return;
    setVisible(m, ["atlas-gw-dot", "atlas-gw-label"], gwOn);
    setVisible(m, ["atlas-aq-dot", "atlas-aq-label"], aqOn);
  }, [m, ready, gwOn, aqOn]);
}
