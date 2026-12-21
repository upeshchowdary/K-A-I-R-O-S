"use client";
/**
 * KAIROS Atlas: the live map workspace. See features/atlas/README.md for the design, sources and structure.
 * This file composes the parts; the engine, location, data and UI live in their own folders.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import "./atlas.css";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { LngLatBoundsLike, Map as MLMap, MapMouseEvent, Marker as MLMarker } from "maplibre-gl";
import * as Popover from "@radix-ui/react-popover";
import { ChevronUp, Layers, PanelRightClose, PanelRightOpen, PenTool, Redo2, Ruler, Save, Square, Trash2, Undo2 } from "lucide-react";
import { fmt, useI18n } from "@/lib/i18n";
import { localJson } from "@/lib/api/client";
import { useMotion } from "@/components/layout/Prefs";
import { LARGE_FIELD_ACRES, acresAndCents } from "@/lib/maps/agro";
import { padBbox } from "@/lib/maps/geometry";
import { LAYER_CATALOG } from "@/lib/maps/layerCatalog";
import { useMapControl, type MapCommandRequest } from "@/lib/maps/mapControlStore";
import { hasWebGL } from "@/lib/maps/webgl";
import type { MapLayerId, SavedField, SearchPlaceResult, SessionAccount } from "@/lib/maps/types";
import { SpotCard } from "@/components/maps/SpotCard";
import { LayerManagerPanel } from "@/components/maps/LayerManagerPanel";
import { FieldManagerPanel } from "@/components/maps/FieldManagerPanel";
import { FieldSaveDialog } from "@/components/maps/FieldSaveDialog";
import { EnvironmentInspectorPanel, type LandSubTab } from "@/components/maps/EnvironmentInspectorPanel";
import { useAtlasMap } from "./engine/useAtlasMap";
import { useOverlays } from "./engine/useOverlays";
import { applyView, setLabelsVisible, type AtlasView } from "./engine/style";
import { applyDetail, applyTerrain } from "./engine/overlays";
import { DEFAULT_CENTER, imageryTileSize } from "./engine/sources";
import type { ImageryInfo } from "@/app/api/maps/imagery/route";
import { useLiveLocation } from "./location/useLiveLocation";
import { LocationPuck } from "./location/puck";
import { useSpotData } from "./data/useSpotData";
import { useSatellite } from "./data/useSatellite";
import { useFields } from "./data/useFields";
import { useFieldDraw } from "./draw/useFieldDraw";
import { CameraRail } from "./ui/CameraRail";
import { CursorReadout } from "./ui/CursorReadout";
import { SearchBox } from "./ui/SearchBox";
import { Timeline } from "./ui/Timeline";

const SAT_INDEX: Partial<Record<MapLayerId, string>> = {
  sat_true_colour: "true_colour",
  sat_false_colour: "false_colour",
  sat_ndvi: "ndvi",
  sat_evi: "evi",
  sat_ndmi: "ndmi",
  sat_ndre: "ndre",
  sat_savi: "savi",
  sat_cloud: "cloud",
  sat_radar: "radar",
};
const DEFAULT_LAYERS: MapLayerId[] = ["admin_boundaries", "my_fields"];
const isSatRaster = (id: MapLayerId) => LAYER_CATALOG.find((c) => c.id === id)?.exclusiveGroup === "satellite_raster";

type Tab = "weather" | "land" | "fields";
type Sheet = "peek" | "open";
const noop = () => () => {};

export function Atlas() {
  const { d } = useI18n();
  const a = d.atlas;
  const ui = d.mapUi;
  const motion = useMotion();
  const duration = motion === "full" ? 600 : 0;
  const webgl = useSyncExternalStore(noop, () => !window.location.search.includes("nowebgl=1") && hasWebGL(), () => true);

  // ── view state
  const [view, setView] = useState<AtlasView>("satellite");
  const [labelsOn, setLabelsOn] = useState(true);
  const [threeD, setThreeD] = useState(false);
  const [exaggeration, setExaggeration] = useState(1.5);
  const [layers, setLayers] = useState<MapLayerId[]>(DEFAULT_LAYERS);
  const [opacities, setOpacities] = useState<Partial<Record<MapLayerId, number>>>({});
  const [panelOpen, setPanelOpen] = useState(true);
  const [sheet, setSheet] = useState<Sheet>("peek");
  const [tab, setTab] = useState<Tab>("weather");
  const [landSub, setLandSub] = useState<LandSubTab>("soil");
  const [fullscreen, setFullscreen] = useState(false);
  const [searchHit, setSearchHit] = useState<SearchPlaceResult | null>(null);
  const [externalSearch, setExternalSearch] = useState<{ q: string; seq: number } | null>(null);
  const [farmland, setFarmland] = useState<unknown>(null);
  const [water, setWater] = useState<unknown>(null);
  const [refWater, setRefWater] = useState<unknown[]>([]);
  const [selectedGw, setSelectedGw] = useState<string | null>(null);
  const [selectedAq, setSelectedAq] = useState<number | null>(null);
  const [fallbackBox, setFallbackBox] = useState<[number, number, number, number] | null>(null);
  const [overlayFailed, setOverlayFailed] = useState("");
  const [tilesDown, setTilesDown] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [editing, setEditing] = useState<SavedField | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const puckRef = useRef<LocationPuck | null>(null);
  const firstFollowRef = useRef(true);
  const lastFixRef = useRef<unknown>(null);
  const threeDRef = useRef({ on: threeD, exaggeration });
  useEffect(() => {
    threeDRef.current = { on: threeD, exaggeration };
  }, [threeD, exaggeration]);

  const spotData = useSpotData();
  const sat = useSatellite();
  const fieldsApi = useFields(ui.fields.healthFailed);
  const draw = useFieldDraw();
  const loc = useLiveLocation();

  const activeSat = useMemo(() => layers.find((l) => l in SAT_INDEX) ?? null, [layers]);
  const satIndex = activeSat ? SAT_INDEX[activeSat]! : null;
  const selectedField = useMemo(() => fieldsApi.fields.find((f) => f.id === fieldsApi.selectedId) ?? null, [fieldsApi.fields, fieldsApi.selectedId]);

  // ── map
  const clickRef = useRef<(ev: MapMouseEvent, m: MLMap) => void>(() => {});
  const { mapRef, map, ml, ready, failed, move } = useAtlasMap(canvasRef, webgl, "satellite", {
    onClick: (ev, m) => clickRef.current(ev, m),
    onUserGesture: () => loc.release(),
    onLoad: (m) => {
      applyDetail(m);
      draw.attach(m);
    },
    onTileError: (sourceId, url) => {
      if (sourceId === "atlas-sat-image") setOverlayFailed(new URL(url || "/", window.location.origin).searchParams.get("date") ?? "any");
      if (sourceId === "imagery" || sourceId === "omt") setTilesDown(true);
    },
    terrain: () => threeDRef.current,
  });

  // ── spot: the point the panel describes
  const focusPoint = spotData.load;
  const refreshCatalog = sat.refresh;
  useEffect(() => {
    const t = window.setTimeout(() => {
      focusPoint(DEFAULT_CENTER[0], DEFAULT_CENTER[1], "Andhra Pradesh", "Guntur");
      void refreshCatalog([80.54, 16.42, 80.7, 16.55]);
      void localJson<{ features?: { properties?: { kind?: string }; geometry?: unknown }[] }>("/regional/reference.json").then((r) => {
        const feats = r.ok && r.data?.features ? r.data.features.filter((f) => f.properties?.kind === "water" && f.geometry) : [];
        setRefWater(feats);
      });
    }, 0);
    return () => window.clearTimeout(t);
    // first load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const focusField = useCallback(
    (f: SavedField) => {
      fieldsApi.setSelectedId(f.id);
      setTab("fields");
      setPanelOpen(true);
      mapRef.current?.fitBounds([[f.bbox[0], f.bbox[1]], [f.bbox[2], f.bbox[3]]], { padding: 72, duration, maxZoom: 17.5 });
      focusPoint(f.centroid[0], f.centroid[1]);
      void refreshCatalog(padBbox(f.bbox, 0.015), sat.provider);
      fieldsApi.loadStats(f);
    },
    [duration, fieldsApi, focusPoint, mapRef, refreshCatalog, sat.provider],
  );

  const flyToHit = useCallback(
    (hit: SearchPlaceResult) => {
      setSearchHit(hit);
      if (hit.fieldId) fieldsApi.setSelectedId(hit.fieldId);
      loc.release();
      const m = mapRef.current;
      if (m) {
        if (hit.bbox) m.fitBounds([[hit.bbox[0], hit.bbox[1]], [hit.bbox[2], hit.bbox[3]]] as LngLatBoundsLike, { padding: 64, duration: duration ? 1400 : 0, maxZoom: hit.fieldId ? 17 : 14.5 });
        else m.flyTo({ center: hit.center, zoom: 14, duration: duration ? 1400 : 0, essential: true });
      }
      focusPoint(hit.center[0], hit.center[1]);
      void refreshCatalog(hit.bbox ?? [hit.center[0] - 0.06, hit.center[1] - 0.06, hit.center[0] + 0.06, hit.center[1] + 0.06], sat.provider);
    },
    [duration, fieldsApi, focusPoint, loc, mapRef, refreshCatalog, sat.provider],
  );

  // clicks: a field, a well or a station opens its details; anywhere else becomes the spot
  useEffect(() => {
    clickRef.current = (ev, m) => {
      const dm = draw.drawRef.current?.getMode();
      if (dm && dm !== "static" && dm !== "select" && dm !== "render") return;
      if (draw.mode !== "idle") return;
      const layerIds = ["atlas-fields-fill", "atlas-gw-dot", "atlas-aq-dot"].filter((l) => m.getLayer(l));
      const hit = layerIds.length ? m.queryRenderedFeatures(ev.point, { layers: layerIds })[0] : undefined;
      if (hit?.layer.id === "atlas-fields-fill") {
        const f = fieldsApi.fields.find((x) => x.id === String(hit.properties?.id ?? ""));
        if (f) return focusField(f);
      }
      if (hit?.layer.id === "atlas-gw-dot") {
        setSelectedGw(String(hit.properties?.stationCode ?? ""));
        setTab("land");
        setLandSub("groundwater");
        setPanelOpen(true);
        return;
      }
      if (hit?.layer.id === "atlas-aq-dot") {
        setSelectedAq(Number(hit.properties?.id ?? 0));
        setTab("land");
        setLandSub("air");
        setPanelOpen(true);
        return;
      }
      focusPoint(Number(ev.lngLat.lng.toFixed(5)), Number(ev.lngLat.lat.toFixed(5)));
    };
  }, [draw.drawRef, draw.mode, fieldsApi.fields, focusField, focusPoint]);

  // ── view, names, relief
  useEffect(() => {
    if (!map) return;
    applyView(map, view, { buildings3d: threeD, threeD });
  }, [map, view, threeD]);

  useEffect(() => {
    if (!map) return;
    setLabelsVisible(map, labelsOn);
  }, [map, labelsOn]);

  useEffect(() => {
    if (!map) return;
    applyTerrain(map, threeD, exaggeration);
  }, [map, threeD, exaggeration]);

  const toggle3D = useCallback(() => {
    const m = mapRef.current;
    setThreeD((on) => {
      const next = !on;
      if (m) {
        if (next) m.easeTo({ pitch: 62, bearing: m.getBearing() || -18, duration: duration ? 1100 : 0 });
        else m.easeTo({ pitch: 0, duration: duration ? 700 : 0 });
      }
      return next;
    });
  }, [duration, mapRef]);

  // ── live location: the puck, following, and the compass
  const [clock, setClock] = useState(0);
  useEffect(() => {
    if (!loc.fix) return;
    const t = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, [loc.fix]);
  const heading = loc.compass ?? loc.fix?.heading ?? null;
  const stale = loc.fix ? (clock || loc.fix.at) - loc.fix.at > 60_000 : false;

  useEffect(() => {
    const m = map;
    if (!m || !ml) return;
    if (!puckRef.current) puckRef.current = new LocationPuck(m, ml, a.location.you);
    puckRef.current.update(loc.fix, heading, { stale, animate: motion !== "off" });
  }, [map, ml, loc.fix, heading, stale, motion, a.location.you]);

  useEffect(() => () => puckRef.current?.remove(), []);

  useEffect(() => {
    const m = map;
    const fix = loc.fix;
    if (!m || !fix || (loc.mode !== "follow" && loc.mode !== "compass")) {
      if (loc.mode === "off" || loc.mode === "shown") {
        firstFollowRef.current = true;
        lastFixRef.current = null;
      }
      return;
    }
    // act once per new fix, never on unrelated re-renders (each camera move re-renders this component)
    if (lastFixRef.current === fix) return;
    lastFixRef.current = fix;
    if (firstFollowRef.current) {
      firstFollowRef.current = false;
      // a precise fix lands at field zoom; a rough one only shows the area it could be in
      const zoom = fix.quality === "precise" ? Math.max(m.getZoom(), 16.5) : Math.min(Math.max(m.getZoom(), 12), 14);
      m.flyTo({ center: [fix.lon, fix.lat], zoom, duration: duration ? 1600 : 0, essential: true });
      focusPoint(Number(fix.lon.toFixed(5)), Number(fix.lat.toFixed(5)));
      void refreshCatalog([fix.lon - 0.03, fix.lat - 0.03, fix.lon + 0.03, fix.lat + 0.03], sat.provider);
    } else {
      m.easeTo({ center: [fix.lon, fix.lat], duration: duration ? 650 : 0 });
    }
  }, [map, loc.fix, loc.mode, duration, focusPoint, refreshCatalog, sat.provider]);

  useEffect(() => {
    if (!map || loc.mode !== "compass" || loc.compass === null) return;
    map.easeTo({ bearing: loc.compass, duration: 180, easing: (t) => t });
  }, [map, loc.mode, loc.compass]);

  // ── the pin on the spot
  const spot = spotData.spot;
  const spotOnMe = Boolean(loc.fix && Math.abs(loc.fix.lon - spot[0]) < 2e-4 && Math.abs(loc.fix.lat - spot[1]) < 2e-4);
  useEffect(() => {
    const m = map;
    // on your own position the blue dot already marks the spot; a pin over it would hide it
    if (!m || !ml || spotOnMe) return;
    const el = document.createElement("div");
    el.className = "atl-spot";
    el.innerHTML = '<span class="atl-spot-stem"></span><span class="atl-spot-head"></span>';
    const mk: MLMarker = new ml.Marker({ element: el, anchor: "bottom" }).setLngLat(spot).addTo(m);
    return () => void mk.remove();
  }, [map, ml, spot, spotOnMe]);

  // ── OSM vectors for the view (only when their layer is on)
  const farmlandOn = layers.includes("agricultural_land");
  const canalsOn = layers.includes("irrigation_canals");
  const boundsKey = move.bounds.map((v) => v.toFixed(3)).join(",");
  useEffect(() => {
    if (!ready || (!farmlandOn && !canalsOn)) return;
    const t = window.setTimeout(() => {
      if (farmlandOn) void localJson<unknown>(`/api/maps/boundaries?kind=farmland&bbox=${boundsKey}`).then((r) => r.ok && setFarmland(r.data));
      if (canalsOn) void localJson<{ features?: unknown[] }>(`/api/maps/boundaries?kind=water&bbox=${boundsKey}`).then((r) => r.ok && setWater(r.data));
    }, 450);
    return () => window.clearTimeout(t);
  }, [ready, farmlandOn, canalsOn, boundsKey]);
  const waterFc = useMemo(
    () => ({ type: "FeatureCollection", features: [...refWater, ...(((water as { features?: unknown[] } | null)?.features) ?? [])] }),
    [refWater, water],
  );

  // ── which photograph is on screen: its date, pixel size and position accuracy (satellite views only)
  const [imagery, setImagery] = useState<ImageryInfo | null>(null);
  const imgKey = view === "satellite" ? `${move.center[1].toFixed(2)},${move.center[0].toFixed(2)},${Math.min(19, Math.round(move.zoom + (imageryTileSize() === 128 ? 1 : 0)))}` : "";
  useEffect(() => {
    if (!imgKey) return;
    const [lat, lon, z] = imgKey.split(",");
    let live = true;
    const t = window.setTimeout(() => {
      void localJson<ImageryInfo>(`/api/maps/imagery?lat=${lat}&lon=${lon}&z=${z}`).then((r) => live && setImagery(r.ok ? r.data : null));
    }, 500);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [imgKey]);

  // ── Copernicus picture box (Earth Engine off): the middle of the view, snapped so small pans reuse it
  useEffect(() => {
    if (!ready || sat.earthEngine || !activeSat || move.zoom < 12) return;
    const [w, s, e, n] = move.bounds;
    const [cx, cy] = move.center;
    const half = 0.08;
    const cell = 0.02;
    const down = (v: number) => Number((Math.floor(v / cell) * cell).toFixed(4));
    const up = (v: number) => Number((Math.ceil(v / cell) * cell).toFixed(4));
    const t = window.setTimeout(() => {
      setOverlayFailed("");
      setFallbackBox([down(Math.max(w, cx - half)), down(Math.max(s, cy - half)), up(Math.min(e, cx + half)), up(Math.min(n, cy + half))]);
    }, 350);
    return () => window.clearTimeout(t);
  }, [ready, sat.earthEngine, activeSat, move]);

  useOverlays({
    map,
    ready,
    view,
    layers,
    opacities,
    fields: fieldsApi.fields,
    selectedFieldId: fieldsApi.selectedId,
    search: searchHit,
    farmland,
    water: waterFc,
    groundwater: spotData.ground?.stations ?? null,
    air: spotData.air?.stations ?? null,
    ee: { active: sat.earthEngine, satIndex, date: sat.date, attribution: ui.eeAttribution },
    fallback: {
      url: !sat.earthEngine && satIndex && fallbackBox && sat.date ? `/api/maps/satellite/render?bbox=${fallbackBox.join(",")}&date=${sat.date}&index=${satIndex}` : null,
      bbox: fallbackBox,
      opacity: activeSat ? (opacities[activeSat] ?? 0.88) : 0.88,
    },
    districtAttribution: ui.attribution,
  });

  // ── layers
  const toggleLayer = useCallback(
    (id: MapLayerId) => {
      if (id === "terrain_3d") return toggle3D();
      setLayers((cur) => {
        if (cur.includes(id)) return cur.filter((x) => x !== id);
        return [...(isSatRaster(id) ? cur.filter((x) => !isSatRaster(x)) : cur), id];
      });
    },
    [toggle3D],
  );
  const layerList = useMemo(() => (threeD ? [...layers, "terrain_3d" as MapLayerId] : layers), [layers, threeD]);

  // the three ways to look: the photograph, crop health on it, or the drawn map
  const mode: "satellite" | "health" | "map" = activeSat && view === "satellite" ? "health" : view;
  const pickMode = (next: "satellite" | "health" | "map") => {
    setView(next === "map" ? "map" : "satellite");
    setLayers((cur) => {
      const rest = cur.filter((x) => !isSatRaster(x));
      return next === "health" ? [...rest, "sat_ndvi"] : rest;
    });
    const m = mapRef.current;
    if (next === "health" && m && m.getZoom() < 13) m.easeTo({ center: spot, zoom: 14, duration });
  };

  // ── drawing
  const startDraw = useCallback(
    (kind: "polygon" | "rectangle") => {
      const m = mapRef.current;
      // corners tapped on a tilted, relief-lifted view land off the ground, so drawing is flat and north-up
      setThreeD(false);
      setView("satellite");
      loc.release();
      m?.jumpTo({ pitch: 0, bearing: 0, ...(m.getZoom() < 16 ? { zoom: 17, center: spot } : {}) });
      draw.setMode(kind);
    },
    [draw, loc, mapRef, spot],
  );
  const startMeasure = () => {
    setThreeD(false);
    mapRef.current?.jumpTo({ pitch: 0 });
    draw.setMode("measure");
  };
  const cancelDraw = () => {
    draw.clear();
    setEditing(null);
    setSaveError(null);
  };

  const submitField = async (payload: { farmId?: string; farmName?: string; name: string; crop: string; variety: string; plantingDate: string; notes: string; isDefault: boolean }) => {
    setSaveBusy(true);
    setSaveError(null);
    const body = JSON.stringify({ ...payload, coordinates: draw.ring });
    const res = editing
      ? await localJson<{ field: SavedField }>(`/api/farms/fields/${editing.id}`, { method: "PATCH", body })
      : await localJson<{ field: SavedField }>("/api/farms/fields", { method: "POST", body });
    setSaveBusy(false);
    if (!res.ok || !res.data) {
      setSaveError(res.error ?? a.draw.saveFailed);
      return;
    }
    const list = await fieldsApi.refresh();
    setSaveOpen(false);
    cancelDraw();
    focusField(list.find((x) => x.id === res.data!.field.id) ?? res.data.field);
  };

  // ── full screen
  useEffect(() => {
    const on = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.().catch(() => {});
  };

  // ── Ask KAIROS bridge: telemetry out, commands in
  const pending = useMapControl((s) => s.pendingCommands);
  const shiftCommand = useMapControl((s) => s.shiftCommand);
  const setTelemetry = useMapControl((s) => s.setTelemetry);
  useEffect(() => {
    setTelemetry({
      center: move.center,
      zoom: move.zoom,
      baseStyle: view === "map" ? "standard" : "hybrid",
      activeLayers: layerList,
      layerOpacities: opacities,
      satelliteProvider: sat.provider,
      activeScene: sat.scenes.find((s) => s.date === sat.date) ?? sat.scenes[0] ?? null,
      selectedField,
      nearestGroundwater: spotData.ground?.stations[0] ?? null,
      nearestAirQuality: spotData.air?.stations[0] ?? null,
      soil: spotData.soil,
      planetStatus: sat.planet,
    });
  }, [move, view, layerList, opacities, sat.provider, sat.scenes, sat.date, sat.planet, selectedField, spotData.ground, spotData.air, spotData.soil, setTelemetry]);

  const runCommand = useCallback(
    (cmd: MapCommandRequest) => {
      const notes: string[] = [];
      if (cmd.baseStyle) {
        setView(cmd.baseStyle === "satellite" || cmd.baseStyle === "hybrid" ? "satellite" : "map");
        notes.push(`View: ${cmd.baseStyle}`);
      }
      if (cmd.resetLayers) {
        setLayers(DEFAULT_LAYERS);
        setThreeD(false);
        notes.push("Layers reset");
      }
      if (cmd.disableLayers?.length) {
        setLayers((cur) => cur.filter((x) => !cmd.disableLayers!.includes(x)));
        if (cmd.disableLayers.includes("terrain_3d")) setThreeD(false);
        notes.push(`Off: ${cmd.disableLayers.join(", ")}`);
      }
      if (cmd.enableLayers?.length) {
        if (cmd.enableLayers.includes("terrain_3d")) setThreeD(true);
        setLayers((cur) => {
          let next = [...cur];
          for (const id of cmd.enableLayers!) {
            if (id === "terrain_3d") continue;
            if (isSatRaster(id)) next = next.filter((x) => !isSatRaster(x));
            if (!next.includes(id)) next.push(id);
          }
          return next;
        });
        const first = cmd.enableLayers[0]!;
        if (first === "groundwater" || first === "air_quality" || first === "soil_properties") {
          setTab("land");
          setLandSub(first === "groundwater" ? "groundwater" : first === "air_quality" ? "air" : "soil");
          setPanelOpen(true);
        } else if (first.startsWith("weather_")) {
          setTab("weather");
          setPanelOpen(true);
        } else if (first in SAT_INDEX) setView("satellite");
        notes.push(`On: ${cmd.enableLayers.join(", ")}`);
      }
      if (cmd.layerOpacity) setOpacities((o) => ({ ...o, [cmd.layerOpacity!.layer]: cmd.layerOpacity!.opacity }));
      if (cmd.satelliteProvider) sat.setProvider(cmd.satelliteProvider);
      if (cmd.satelliteDate) sat.setDate(cmd.satelliteDate);
      if (typeof cmd.compareDates === "boolean") sat.setCompareOn(cmd.compareDates);
      if (typeof cmd.threeD === "boolean" && cmd.threeD !== threeD) toggle3D();
      if (cmd.searchQuery) {
        setExternalSearch((s) => ({ q: cmd.searchQuery!, seq: (s?.seq ?? 0) + 1 }));
        notes.push(`Searching "${cmd.searchQuery}"`);
      }
      if (cmd.focusCoords) {
        const [lon, lat, zz] = cmd.focusCoords;
        loc.release();
        mapRef.current?.flyTo({ center: [lon, lat], zoom: zz ?? 13, duration: duration ? 1400 : 0 });
        focusPoint(lon, lat);
        notes.push(`Focused ${lat.toFixed(3)}, ${lon.toFixed(3)}`);
      }
      if (cmd.focusFieldQuery) {
        const fq = cmd.focusFieldQuery.toLowerCase();
        const fs = fieldsApi.fields;
        const found = fs.find((f) => f.name.toLowerCase().includes(fq)) ?? (fq.includes("second") ? fs[1] : undefined) ?? fs.find((f) => f.isDefault) ?? fs[0];
        if (found) focusField(found);
        notes.push(found ? `Field ${found.name}` : `No field matches "${cmd.focusFieldQuery}"`);
      }
      if (cmd.fitSavedFields && fieldsApi.fields[0]) focusField(fieldsApi.fields[0]);
      if (cmd.triggerLocate) {
        loc.locate();
        notes.push("Locating");
      }
      if (cmd.drawMode) {
        if (cmd.drawMode === "polygon" || cmd.drawMode === "rectangle") startDraw(cmd.drawMode);
        else draw.setMode(cmd.drawMode);
        setTab("fields");
        notes.push(`Drawing: ${cmd.drawMode}`);
      }
      setTelemetry({ lastActionNote: notes.join("; ") || "Map updated" });
    },
    [draw, duration, fieldsApi.fields, focusField, focusPoint, loc, mapRef, sat, setTelemetry, startDraw, threeD, toggle3D],
  );
  useEffect(() => {
    if (!pending.length) return;
    const next = pending[0]!;
    const t = window.setTimeout(() => {
      shiftCommand(next.id);
      runCommand(next);
    }, 0);
    return () => window.clearTimeout(t);
  }, [pending, shiftCommand, runCommand]);

  // ── passes that suit the layer: radar for radar, optical (with a cloud figure) for everything else.
  // On a layer change the date moves to the newest clear pass (≤ 30 % cloud), else the newest pass.
  const passes = useMemo(
    () => (activeSat ? sat.scenes.filter((sc) => (activeSat === "sat_radar" ? sc.cloudPct === null : sc.cloudPct !== null)) : sat.scenes),
    [activeSat, sat.scenes],
  );
  const setSatDate = sat.setDate;
  useEffect(() => {
    if (!activeSat || !passes.length || passes.some((p) => p.date === sat.date)) return;
    const byNew = [...passes].sort((x, y) => y.date.localeCompare(x.date));
    const clear = byNew.find((p) => p.cloudPct === null || p.cloudPct <= 30) ?? byNew[0]!;
    const t = window.setTimeout(() => setSatDate(clear.date), 0);
    return () => window.clearTimeout(t);
  }, [activeSat, passes, sat.date, setSatDate]);

  // tiles for a satellite layer take a few seconds to be made the first time: say so instead of showing nothing
  const [satBusy, setSatBusy] = useState(false);
  useEffect(() => {
    if (!map) return;
    const onLoading = (e: object) => {
      const id = (e as { sourceId?: string }).sourceId;
      if (id && (id.startsWith("atlas-ee") || id === "atlas-sat-image")) setSatBusy(true);
    };
    const onIdle = () => setSatBusy(false);
    map.on("dataloading", onLoading);
    map.on("idle", onIdle);
    return () => {
      map.off("dataloading", onLoading);
      map.off("idle", onIdle);
    };
  }, [map]);

  // ── derived bits for the chrome
  const layerMeta = activeSat ? LAYER_CATALOG.find((l) => l.id === activeSat) : null;
  const placing = draw.mode === "polygon" || draw.mode === "rectangle";
  const shaped = !placing && draw.ring.length >= 3;
  const drawing = draw.mode !== "idle" || draw.ring.length >= 3;
  const locNote = locationNote(loc, a.location, stale);

  return (
    <div ref={rootRef} className="atl" data-view={mode} data-panel={panelOpen ? "open" : "closed"} data-sheet={sheet} data-fullscreen={fullscreen || undefined}>
      {/* the map's own element is never reused for anything else: MapLibre owns its children */}
      {webgl && <div ref={canvasRef} className="atl-canvas" role="region" aria-label={a.mapLabel} data-drawing={placing || draw.mode === "measure" || undefined} />}
      {(!webgl || failed) && (
        <section className="atl-nogl" role="status">
          <p className="atl-nogl-title">{a.noWebgl.title}</p>
          <p>{a.noWebgl.body}</p>
        </section>
      )}

      {/* top: find, then how to look */}
      <div className="atl-top">
        <SearchBox
          t={a.search}
          external={externalSearch}
          onPick={flyToHit}
          onMyLocation={() => loc.locate()}
          onClear={() => setSearchHit(null)}
          near={move.center}
        />
        <div className="atl-modes" role="radiogroup" aria-label={ui.views.label}>
          {(["satellite", "health", "map"] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => pickMode(v)}>
              {ui.views[v]}
            </button>
          ))}
        </div>
        <Popover.Root>
          <Popover.Trigger asChild>
            <button type="button" className="atl-pill" aria-label={ui.tabs.layers}>
              <Layers aria-hidden /> <span>{ui.tabs.layers}</span>
              {layers.length > DEFAULT_LAYERS.length && <span className="atl-pill-count num">{layers.length - DEFAULT_LAYERS.length}</span>}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="atl-layers-pop" sideOffset={10} align="start" collisionPadding={12} aria-label={ui.tabs.layers}>
              <label className="atl-switch">
                <input type="checkbox" checked={labelsOn} onChange={(e) => setLabelsOn(e.target.checked)} />
                <span className="atl-switch-track" aria-hidden />
                <span>{a.names}</span>
              </label>
              <LayerManagerPanel
                activeLayers={layerList}
                onToggleLayer={toggleLayer}
                opacities={opacities}
                onOpacityChange={(id, v) => setOpacities((o) => ({ ...o, [id]: v }))}
                onResetLayers={() => {
                  setLayers(DEFAULT_LAYERS);
                  if (threeD) toggle3D();
                }}
                scenes={sat.scenes}
                selectedDate={sat.date}
                onSelectDate={sat.setDate}
                compareDate={sat.compareDate}
                onCompareDate={sat.setCompareDate}
                compareEnabled={sat.compareOn}
                onToggleCompare={() => sat.setCompareOn((c) => !c)}
                fallbackReason={sat.fallbackReason}
                earthEngine={sat.earthEngine}
              />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>

      {(locNote || tilesDown) && (
        <div className="atl-toasts" aria-live="polite">
          {locNote && (
            <p className="atl-toast" data-tone={locNote.tone}>
              {locNote.text}
              {locNote.dismiss && (
                <button type="button" className="atl-toast-x" onClick={loc.clearError} aria-label={a.dismiss}>
                  ×
                </button>
              )}
            </p>
          )}
          {tilesDown && (
            <p className="atl-toast" data-tone="warn">
              {a.tilesDown}
              <button type="button" className="atl-toast-x" onClick={() => setTilesDown(false)} aria-label={a.dismiss}>
                ×
              </button>
            </p>
          )}
        </div>
      )}

      <CameraRail
        map={map}
        ready={ready}
        threeD={threeD}
        onToggle3D={toggle3D}
        exaggeration={exaggeration}
        onExaggeration={setExaggeration}
        locateMode={loc.mode}
        onLocate={() => void loc.cycle()}
        fullscreen={fullscreen}
        onFullscreen={toggleFullscreen}
        duration={duration}
        t={a.camera}
      />

      {/* bottom: where the pointer is, the location fix, the satellite passes, the field tools */}
      <div className="atl-foot">
        <div className="atl-foot-left">
          {loc.fix && (
            <button type="button" className="atl-fix" data-quality={loc.fix.quality} data-stale={stale || undefined} onClick={() => loc.locate()}>
              <span className="atl-fix-dot" aria-hidden />
              <span>
                {a.location.you} · <span className="num">±{fmtMeters(loc.fix.accuracyM)}</span>
                <span className="atl-fix-sub"> {loc.fix.quality === "precise" ? a.location.gps : a.location.approx}</span>
              </span>
            </button>
          )}
          {view === "satellite" && imagery?.resolutionM && (
            <p className="atl-imgchip" data-old={imageryAgeYears(imagery.date) >= 2 || undefined} title={[imagery.product, imagery.provider].filter(Boolean).join(" · ")}>
              <span className="atl-imgchip-k">{a.imagery.label}</span>
              {imagery.date && <span>{fmt(a.imagery.taken, { date: fmtDate(imagery.date) })}</span>}
              <span className="num">{fmtDetail(imagery.resolutionM, a.imagery)}</span>
              {imagery.accuracyM !== null && <span className="num">{fmt(a.imagery.accuracy, { m: Math.round(imagery.accuracyM) })}</span>}
            </p>
          )}
          <CursorReadout map={map} ready={ready} exaggeration={exaggeration} threeD={threeD} heightLabel={a.height} />
        </div>

        <div className="atl-foot-mid">
          {layerMeta && passes.length > 0 && !drawing && (
            <div className="atl-hud">
              {layerMeta.legend && (
                <div className="atl-legend">
                  <span className="atl-legend-title">
                    {layerMeta.label}
                    {satBusy && <span className="atl-legend-busy">{a.loadingLayer}</span>}
                  </span>
                  <span className="atl-legend-ramp" style={{ background: `linear-gradient(90deg, ${layerMeta.legend.map((l) => l.color).join(", ")})` }} aria-hidden />
                  <span className="atl-legend-ends">
                    <span>{layerMeta.legend[0]!.label}</span>
                    <span>{layerMeta.legend.at(-1)!.label}</span>
                  </span>
                </div>
              )}
              <Timeline
                scenes={passes}
                date={sat.date}
                onDate={sat.setDate}
                label={ui.layers.pass}
                older={a.timeline.older}
                newer={a.timeline.newer}
                failed={overlayFailed === (sat.date || "any")}
                failedText={ui.layers.failed}
              />
            </div>
          )}

          {!drawing ? (
            <div className="atl-actions" role="toolbar" aria-label={ui.draw.toolbar}>
              <button type="button" className="atl-action" data-primary onClick={() => startDraw("polygon")}>
                <PenTool aria-hidden /> {ui.fields.draw}
              </button>
              <button type="button" className="atl-action" onClick={startMeasure}>
                <Ruler aria-hidden /> {ui.draw.measure}
              </button>
            </div>
          ) : (
            <div className="atl-draw" data-placing={placing || undefined} role="toolbar" aria-label={ui.draw.toolbar}>
              <p className="atl-draw-text" aria-live="polite">
                {draw.mode === "measure"
                  ? draw.line.length >= 2
                    ? fmtDistance(draw.distanceM, a.draw)
                    : ui.draw.measureHint
                  : draw.validation.areaSqm > 0 && draw.ring.length >= 3
                    ? `${fmt(ui.fields.area, acresAndCents(draw.validation.areaAcres))} · ${draw.validation.areaHectares.toFixed(2)} ha · ${Math.round(draw.validation.perimeterM)} m`
                    : draw.mode === "rectangle"
                      ? ui.draw.boxHint
                      : ui.draw.cornerHint}
              </p>
              {shaped && draw.validation.areaAcres > LARGE_FIELD_ACRES && <p className="atl-draw-warn">{ui.fields.tooBig}</p>}
              {shaped && !draw.validation.valid && <p className="atl-draw-warn">{draw.validation.reason}</p>}
              <div className="atl-draw-row">
                {placing && (
                  <button type="button" className="atl-btn atl-btn-quiet" onClick={() => startDraw(draw.mode === "polygon" ? "rectangle" : "polygon")}>
                    {draw.mode === "polygon" ? <Square aria-hidden /> : <PenTool aria-hidden />}
                    {draw.mode === "polygon" ? ui.draw.box : ui.draw.corners}
                  </button>
                )}
                {shaped && (
                  <>
                    <button type="button" className="atl-icon-btn" disabled={!draw.canUndo} onClick={draw.stepBack} aria-label={a.draw.undo} title={a.draw.undo}>
                      <Undo2 aria-hidden />
                    </button>
                    <button type="button" className="atl-icon-btn" disabled={!draw.canRedo} onClick={draw.stepForward} aria-label={a.draw.redo} title={a.draw.redo}>
                      <Redo2 aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="atl-btn atl-btn-primary"
                      onClick={() => {
                        setSaveError(null);
                        setSaveOpen(true);
                      }}
                    >
                      <Save aria-hidden /> {editing ? a.draw.update : a.draw.save}
                    </button>
                  </>
                )}
                <button type="button" className="atl-btn atl-btn-quiet" onClick={cancelDraw}>
                  <Trash2 aria-hidden /> {ui.fields.cancel}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {sat.compareOn && activeSat && satIndex && sat.date && sat.compareDate && (sat.catalogBox || fallbackBox) && (
        <div className="atl-compare" role="region" aria-label={a.compare}>
          {[sat.date, sat.compareDate].map((dt) => (
            <figure key={dt}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/maps/satellite/render?bbox=${(fallbackBox ?? sat.catalogBox)!.join(",")}&date=${dt}&index=${satIndex}`}
                alt={`${layerMeta?.label ?? ""} ${dt}`}
              />
              <figcaption className="num">{dt}</figcaption>
            </figure>
          ))}
        </div>
      )}

      {/* the panel: floating on the right on desktop, a bottom sheet on phones */}
      {panelOpen ? (
        <aside className="atl-panel" aria-label={ui.panel}>
          <button type="button" className="atl-sheet-handle" onClick={() => setSheet((s) => (s === "peek" ? "open" : "peek"))} aria-label={sheet === "peek" ? a.sheet.expand : a.sheet.collapse} aria-expanded={sheet === "open"}>
            <span aria-hidden />
            <ChevronUp aria-hidden />
          </button>
          <button type="button" className="atl-panel-close" onClick={() => setPanelOpen(false)} aria-label={ui.hide} title={ui.hide}>
            <PanelRightClose aria-hidden />
          </button>
          <SpotCard
            tempC={spotData.weather?.current.tempC ?? null}
            spot={spot}
            elevationM={spotData.weather?.elevationM ?? null}
            gpsAccuracyM={spotOnMe && loc.fix ? loc.fix.accuracyM : null}
          />
          <div className="atl-tabs" role="tablist" aria-label={ui.panel}>
            {(
              [
                ["weather", ui.tabs.weather],
                ["land", ui.tabs.land],
                ["fields", ui.tabs.fields],
              ] as [Tab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  setSheet("open");
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="atl-panel-body">
            {tab === "fields" ? (
              <FieldManagerPanel
                account={fieldsApi.account}
                authBusy={fieldsApi.authBusy}
                authError={fieldsApi.authError}
                onDemoLogin={fieldsApi.demoLogin}
                onCredentialsLogin={fieldsApi.login}
                onRegister={fieldsApi.register}
                onLogout={fieldsApi.logout}
                onToggleLocationConsent={async (granted) => {
                  const res = await localJson<{ account: SessionAccount }>("/api/auth/session", { method: "PATCH", body: JSON.stringify({ consentLocation: granted }) });
                  if (res.ok && res.data) fieldsApi.setAccount(res.data.account);
                }}
                farms={fieldsApi.farms}
                fields={fieldsApi.fields}
                selectedFieldId={fieldsApi.selectedId}
                onSelectField={focusField}
                onStartDrawPolygon={() => startDraw("polygon")}
                onEditGeometry={(f) => {
                  setEditing(f);
                  focusField(f);
                  draw.setMode("edit", f.ring);
                }}
                onEditMetadata={(f) => {
                  setEditing(f);
                  draw.setRing(f.ring);
                  setSaveError(null);
                  setSaveOpen(true);
                }}
                onSetDefault={async (f) => {
                  await localJson(`/api/farms/fields/${f.id}`, { method: "PATCH", body: JSON.stringify({ isDefault: true }) });
                  await fieldsApi.refresh();
                }}
                onDeleteField={async (f) => {
                  const res = await localJson(`/api/farms/fields/${f.id}`, { method: "DELETE" });
                  if (res.ok) {
                    if (fieldsApi.selectedId === f.id) fieldsApi.setSelectedId(null);
                    await fieldsApi.refresh();
                  }
                }}
                fieldStats={fieldsApi.stats}
                statsLoading={fieldsApi.statsLoading}
              />
            ) : (
              <EnvironmentInspectorPanel
                section={tab}
                landSubTab={landSub}
                onLandSubTab={setLandSub}
                weather={spotData.weather}
                weatherLoading={spotData.weatherLoading}
                groundwater={spotData.ground}
                selectedGwCode={selectedGw}
                onSelectGw={(s) => {
                  setSelectedGw(s.stationCode);
                  mapRef.current?.easeTo({ center: [s.lon, s.lat], zoom: 12.5, duration });
                }}
                gwLoading={spotData.groundLoading}
                airQuality={spotData.air}
                selectedAqId={selectedAq}
                onSelectAq={(s) => {
                  setSelectedAq(s.id);
                  mapRef.current?.easeTo({ center: [s.lon, s.lat], zoom: 12.5, duration });
                }}
                aqLoading={spotData.airLoading}
                soil={spotData.soil}
                soilLoading={spotData.soilLoading}
              />
            )}
          </div>
        </aside>
      ) : (
        <button type="button" className="atl-pill atl-panel-open" onClick={() => setPanelOpen(true)} aria-label={ui.show}>
          <PanelRightOpen aria-hidden /> <span>{ui.show}</span>
        </button>
      )}

      <FieldSaveDialog
        key={editing?.id ?? (saveOpen ? "new-open" : "closed")}
        open={saveOpen}
        onOpenChange={(o) => {
          setSaveOpen(o);
          if (!o) setSaveError(null);
        }}
        validation={draw.validation}
        farms={fieldsApi.farms}
        editingField={editing}
        busy={saveBusy}
        error={saveError}
        authenticated={Boolean(fieldsApi.account)}
        onQuickSignIn={() => fieldsApi.demoLogin("primary")}
        onSubmit={submitField}
      />
    </div>
  );
}

function fmtMeters(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1)} km` : `${Math.round(m)} m`;
}

function fmtDistance(m: number, t: { distanceM: string; distanceKm: string }) {
  return m >= 1000 ? t.distanceKm.replace("{km}", (m / 1000).toFixed(2)) : t.distanceM.replace("{m}", String(Math.round(m)));
}

type LocText = { locating: string; denied: string; unavailable: string; timeout: string; unsupported: string; insecure: string; approxNote: string };

function locationNote(
  loc: { mode: string; error: string | null; fix: { quality: string; accuracyM: number } | null },
  t: LocText,
  stale: boolean,
): { text: string; tone: "info" | "warn"; dismiss: boolean } | null {
  if (loc.error) return { text: t[loc.error as keyof LocText] ?? t.unavailable, tone: "warn", dismiss: true };
  if (loc.mode === "locating") return { text: t.locating, tone: "info", dismiss: false };
  if (loc.fix && loc.fix.quality === "approximate" && (loc.mode === "follow" || loc.mode === "compass") && !stale)
    return { text: t.approxNote.replace("{d}", fmtMeters(loc.fix.accuracyM)), tone: "info", dismiss: false };
  return null;
}

function fmtDate(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function imageryAgeYears(iso: string | null) {
  if (!iso) return 0;
  const t = new Date(`${iso}T00:00:00`).getTime();
  return Number.isNaN(t) ? 0 : (Date.now() - t) / (365.25 * 86_400_000);
}

function fmtDetail(m: number, t: { cm: string; m: string }) {
  return m < 1 ? t.cm.replace("{n}", String(Math.round(m * 100))) : t.m.replace("{n}", m < 10 ? m.toFixed(1) : String(Math.round(m)));
}
