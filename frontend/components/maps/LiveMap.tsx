"use client";
/**
 * FarmMargin Live Agricultural Mapping Workspace:
 * - Multi-style MapLibre GL JS (Standard OSM, Satellite, Hybrid, Terrain, Light, Dark)
 * - Global Terrarium 3D DEM + hillshade with smooth 2D fallback & WebGL guard
 * - Terra Draw + Turf.js polygon/rectangle drawing, vertex editing, undo/redo & distance measure
 * - Authenticated PostgreSQL + PostGIS persistent saved farms/fields with tenant isolation
 * - PlanetScope (gated), Copernicus Sentinel-2/1, Planetary Computer Landsat, CGWB Groundwater,
 *   OpenAQ v3 + CAMS Air Quality, Open-Meteo Weather, SoilGrids 250 m & OSM district outlines
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { GeoJSONSource, LngLatBoundsLike, Map as MLMap, Marker as MLMarker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import turfCircle from "@turf/circle";
import {
  TerraDraw,
  TerraDrawLineStringMode,
  TerraDrawPolygonMode,
  TerraDrawRectangleMode,
  TerraDrawSelectMode,
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Compass,
  Layers,
  LocateFixed,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Plus,
  Redo2,
  Ruler,
  Save,
  Search,
  Square,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { fmt, useI18n } from "@/lib/i18n";
import { localJson } from "@/lib/api/client";
import { useMotion } from "@/components/layout/Prefs";
import { Notice } from "@/components/ui/primitives";
import { AP_DISTRICTS, REGIONAL_LABELS, findDistrictByPoint } from "@/lib/maps/apRegistry";
import { AP_DISTRICT_GEOJSON, LARGE_FIELD_ACRES, acresAndCents } from "@/lib/maps/agro";
import { buildMapLibreStyle } from "@/lib/maps/basestyles";
import { bboxWidthDeg, measureDistanceMeters, padBbox, validateFieldPolygon } from "@/lib/maps/geometry";
import { LAYER_CATALOG } from "@/lib/maps/layerCatalog";
import { useMapControl, type MapCommandRequest } from "@/lib/maps/mapControlStore";
import type {
  AirQualityStation,
  BaseStyleId,
  DrawToolMode,
  GeoRing,
  GroundwaterStation,
  MapLayerId,
  PlanetStatus,
  SatelliteProviderId,
  SatelliteSceneSummary,
  SavedFarm,
  SavedField,
  SearchPlaceResult,
  SessionAccount,
  SoilProfile,
} from "@/lib/maps/types";
import { hasWebGL } from "@/lib/maps/webgl";
import { FieldSaveDialog } from "./FieldSaveDialog";
import { SpotCard } from "./SpotCard";
import * as Popover from "@radix-ui/react-popover";
import { LayerManagerPanel } from "./LayerManagerPanel";
import { FieldManagerPanel } from "./FieldManagerPanel";
import { EnvironmentInspectorPanel, type LandSubTab, type WeatherResponsePayload } from "./EnvironmentInspectorPanel";

const subscribeNoop = () => () => {};
const DEFAULT_CENTER: [number, number] = [80.62, 16.46];

type InspectorTab = "fields" | "layers" | "weather" | "land";

interface RefPlaceLabel {
  name: string;
  rank: number;
  coordinates: [number, number];
}

const SAT_LAYER_TO_INDEX: Partial<Record<MapLayerId, string>> = {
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

function getDrawCoordinates(draw: TerraDraw): { polygons: GeoRing[]; lines: [number, number][][] } {
  const polygons: GeoRing[] = [];
  const lines: [number, number][][] = [];
  try {
    for (const f of draw.getSnapshot()) {
      if (f.geometry.type === "Polygon") {
        const ring = f.geometry.coordinates[0] as [number, number][] | undefined;
        if (ring && ring.length >= 3) polygons.push(ring);
      } else if (f.geometry.type === "LineString") {
        const coords = f.geometry.coordinates as [number, number][];
        if (coords.length >= 2) lines.push(coords);
      }
    }
  } catch {
    // Snapshot may be unavailable while adapter resets.
  }
  return { polygons, lines };
}

export function LiveMap() {
  const { d } = useI18n();
  const motion = useMotion();
  const ui = useI18n().d.mapUi;
  const webgl = useSyncExternalStore(
    subscribeNoop,
    () => (typeof window !== "undefined" ? !window.location.search.includes("nowebgl=1") && hasWebGL() : true),
    () => true
  );

  // Store hooks for AI assistant bidirectional bridge
  const pendingCommands = useMapControl((s) => s.pendingCommands);
  const shiftCommand = useMapControl((s) => s.shiftCommand);
  const setTelemetry = useMapControl((s) => s.setTelemetry);

  // Refs for MapLibre & Terra Draw
  const frameRef = useRef<HTMLDivElement>(null);
  const mapElRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const mlModuleRef = useRef<typeof import("maplibre-gl") | null>(null);
  const labelMarkersRef = useRef<MLMarker[]>([]);
  const drawRef = useRef<TerraDraw | null>(null);
  const mapReadyRef = useRef(false);
  const moveDebounceRef = useRef<number | null>(null);

  // Map view state & floating chrome
  const [baseStyle, setBaseStyle] = useState<BaseStyleId>("hybrid");
  const [threeD, setThreeD] = useState(false);
  const exaggeration = 1.8;
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [districtsOpen, setDistrictsOpen] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [tileWarning, setTileWarning] = useState<string | null>(null);
  const [centerLonLat, setCenterLonLat] = useState<[number, number]>(DEFAULT_CENTER);
  const [spot, setSpot] = useState<[number, number]>(DEFAULT_CENTER);
  const spotSeqRef = useRef(0);
  const [overlayFailed, setOverlayFailed] = useState("");
  const [tilted, setTilted] = useState(false);
  const [styleRev, setStyleRev] = useState(0);
  const focusFieldRef = useRef<(f: SavedField) => void>(() => {});
  const statsSeqRef = useRef(0);
  const [zoomLevel, setZoomLevel] = useState(11);
  const [pointElevation, setPointElevation] = useState<number | null>(null);
  const [refPlaces, setRefPlaces] = useState<RefPlaceLabel[]>([]);
  const [refWaterGeo, setRefWaterGeo] = useState<unknown>(null);

  // Layers & Satellites
  const [activeLayers, setActiveLayers] = useState<MapLayerId[]>(["admin_boundaries", "my_fields"]);
  const [opacities, setOpacities] = useState<Partial<Record<MapLayerId, number>>>({});
  const [satProvider, setSatProvider] = useState<SatelliteProviderId>("auto");
  const [scenes, setScenes] = useState<SatelliteSceneSummary[]>([]);
  const [, setSatActiveProvider] = useState("Copernicus Sentinel-2 L2A");
  const [satFallbackReason, setSatFallbackReason] = useState<string | undefined>(undefined);
  const [selectedDate, setSelectedDate] = useState("");
  const [compareDate, setCompareDate] = useState("");
  const [compareEnabled, setCompareEnabled] = useState(false);
  const [satOverlayBbox, setSatOverlayBbox] = useState<[number, number, number, number] | null>(null);
  const [planetStatus, setPlanetStatus] = useState<PlanetStatus | null>(null);
  const [eeActive, setEeActive] = useState(false);

  // Search & Boundaries
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchPlaceResult[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchHighlight, setSearchHighlight] = useState<SearchPlaceResult | null>(null);
  const [waterVectors, setWaterVectors] = useState<unknown>(null);
  const [farmlandVectors, setFarmlandVectors] = useState<unknown>(null);
  const [vectorMessage, setVectorMessage] = useState<string | null>(null);

  // Geolocation
  const [gpsStatus, setGpsStatus] = useState<"idle" | "locating" | "ready" | "error">("idle");
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsPoint, setGpsPoint] = useState<{ lon: number; lat: number; accuracyM: number } | null>(null);

  // Auth & Persistent PostGIS Farms/Fields
  const [account, setAccount] = useState<SessionAccount | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [farms, setFarms] = useState<SavedFarm[]>([]);
  const [fields, setFields] = useState<SavedField[]>([]);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [fieldStats, setFieldStats] = useState<{
    source: string;
    resolutionM: number;
    points: { date: string; ndviMean: number | null; ndmiMean: number | null; eviMean: number | null; ndreMean: number | null; validPct: number; status: string }[];
    error?: string;
  } | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);

  // Drawing & Field Save Modal
  const [drawMode, setDrawMode] = useState<DrawToolMode>("idle");
  const [activeRing, setActiveRing] = useState<GeoRing>([]);
  const [measurePts, setMeasurePts] = useState<[number, number][]>([]);
  const [undoStack, setUndoStack] = useState<GeoRing[]>([]);
  const [redoStack, setRedoStack] = useState<GeoRing[]>([]);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [editingField, setEditingField] = useState<SavedField | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Environmental Data Panels
  const [activeTab, setActiveTab] = useState<InspectorTab>("weather");
  const [landSubTab, setLandSubTab] = useState<LandSubTab>("soil");
  const [weatherData, setWeatherData] = useState<WeatherResponsePayload | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [groundwaterData, setGroundwaterData] = useState<{
    stations: GroundwaterStation[];
    state: string;
    district: string;
    source: string;
    disclaimer: string;
  } | null>(null);
  const [selectedGwCode, setSelectedGwCode] = useState<string | null>(null);
  const [gwLoading, setGwLoading] = useState(false);
  const [airQualityData, setAirQualityData] = useState<{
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
  } | null>(null);
  const [selectedAqId, setSelectedAqId] = useState<number | null>(null);
  const [aqLoading, setAqLoading] = useState(false);
  const [soilData, setSoilData] = useState<SoilProfile | null>(null);
  const [soilLoading, setSoilLoading] = useState(false);

  const duration = motion === "full" ? 450 : 0;
  const activeValidation = useMemo(() => validateFieldPolygon(activeRing), [activeRing]);
  const selectedField = useMemo(() => fields.find((f) => f.id === selectedFieldId) ?? null, [fields, selectedFieldId]);
  const activeSatLayer = useMemo(() => activeLayers.find((l) => l in SAT_LAYER_TO_INDEX) ?? null, [activeLayers]);

  // Keep telemetry synced for Ask KAIROS
  useEffect(() => {
    setTelemetry({
      center: centerLonLat,
      zoom: zoomLevel,
      baseStyle,
      activeLayers,
      layerOpacities: opacities,
      satelliteProvider: satProvider,
      activeScene: scenes.find((s) => s.date === selectedDate) ?? scenes[0] ?? null,
      selectedField,
      nearestGroundwater: groundwaterData?.stations[0] ?? null,
      nearestAirQuality: airQualityData?.stations[0] ?? null,
      soil: soilData,
      planetStatus,
    });
  }, [
    centerLonLat,
    zoomLevel,
    baseStyle,
    activeLayers,
    opacities,
    satProvider,
    scenes,
    selectedDate,
    selectedField,
    groundwaterData,
    airQualityData,
    soilData,
    planetStatus,
    setTelemetry,
  ]);

  // Load initial auth session, fields, Planet status, and India District boundaries
  const refreshSessionAndFields = useCallback(async () => {
    const sessRes = await localJson<{ authenticated: boolean; account: SessionAccount | null }>("/api/auth/session");
    const acc = sessRes.data?.account ?? null;
    setAccount(acc);
    if (acc) {
      const fRes = await localJson<{ farms: SavedFarm[]; fields: SavedField[] }>("/api/farms/fields");
      if (fRes.ok && fRes.data) {
        setFarms(fRes.data.farms);
        setFields(fRes.data.fields);
        return fRes.data.fields;
      }
    } else {
      setFarms([]);
      setFields([]);
    }
    return [] as SavedField[];
  }, []);

  const refreshPlanet = useCallback(async () => {
    const [res, ee] = await Promise.all([
      localJson<PlanetStatus>("/api/maps/planet/status"),
      localJson<{ authenticated: boolean }>("/api/maps/ee/status"),
    ]);
    if (res.ok && res.data) setPlanetStatus(res.data);
    setEeActive(Boolean(ee.ok && ee.data?.authenticated));
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void refreshSessionAndFields();
      void refreshPlanet();
      void localJson<{ features?: { properties?: { kind?: string; name?: string; rank?: number }; geometry?: { type?: string; coordinates?: unknown } }[] }>("/regional/reference.json")
        .then((res) => {
          const fc = res.ok ? res.data : null;
          if (!fc?.features) return;
          const places: RefPlaceLabel[] = [];
          const waters: unknown[] = [];
          for (const feat of fc.features) {
            const k = feat.properties?.kind;
            const nm = String(feat.properties?.name ?? "").trim();
            if (k === "place" && nm && feat.geometry?.type === "Point" && Array.isArray(feat.geometry.coordinates)) {
              const coords = feat.geometry.coordinates as [number, number];
              places.push({ name: nm, rank: Number(feat.properties?.rank ?? 3), coordinates: coords });
            } else if (k === "water" && feat.geometry) {
              waters.push(feat);
            }
          }
          places.sort((a, b) => a.rank - b.rank);
          setRefPlaces(places);
          if (waters.length > 0) setRefWaterGeo({ type: "FeatureCollection", features: waters });
        });
    }, 0);
    return () => window.clearTimeout(t);
  }, [refreshSessionAndFields, refreshPlanet]);

  // Fetch weather + soil + groundwater + air quality around active focus coordinate
  const refreshEnvironmentForPoint = useCallback(
    async (lon: number, lat: number, state?: string, district?: string) => {
      const seq = ++spotSeqRef.current;
      const current = () => seq === spotSeqRef.current;
      setSpot([lon, lat]);
      setPointElevation(mapRef.current?.queryTerrainElevation([lon, lat]) ?? null);
      const matchedDist = findDistrictByPoint(lon, lat);
      const effState = state ?? (matchedDist ? "Andhra Pradesh" : undefined);
      const effDistrict = district ?? matchedDist?.name;
      setWeatherLoading(true);
      localJson<WeatherResponsePayload>(`/api/maps/weather?lon=${lon}&lat=${lat}`)
        .then((r) => {
          if (current()) setWeatherData(r.ok ? r.data : null);
        })
        .finally(() => current() && setWeatherLoading(false));

      setSoilLoading(true);
      localJson<SoilProfile>(`/api/maps/soil?lon=${lon}&lat=${lat}`)
        .then((r) => {
          if (current()) setSoilData(r.ok ? r.data : null);
        })
        .finally(() => current() && setSoilLoading(false));

      setAqLoading(true);
      localJson<{
        stations: AirQualityStation[];
        openAqConfigured: boolean;
        openAqError?: string;
        regionalModel: NonNullable<typeof airQualityData>["regionalModel"];
      }>(`/api/maps/air-quality?lon=${lon}&lat=${lat}`)
        .then((r) => {
          if (current()) setAirQualityData(r.ok ? r.data : null);
        })
        .finally(() => current() && setAqLoading(false));

      setGwLoading(true);
      const gwUrl = new URL("/api/maps/groundwater", window.location.origin);
      gwUrl.searchParams.set("lon", String(lon));
      gwUrl.searchParams.set("lat", String(lat));
      if (effState) gwUrl.searchParams.set("state", effState);
      if (effDistrict) gwUrl.searchParams.set("district", effDistrict);
      localJson<NonNullable<typeof groundwaterData>>(gwUrl.pathname + gwUrl.search)
        .then((r) => {
          if (current()) setGroundwaterData(r.ok ? r.data : null);
        })
        .finally(() => current() && setGwLoading(false));
    },
    []
  );

  // Query satellite scene catalog for field or current bounded viewport
  const refreshSatelliteCatalog = useCallback(
    async (bbox: [number, number, number, number], prov: SatelliteProviderId) => {
      const span = bboxWidthDeg(bbox);
      const capped: [number, number, number, number] =
        span > 0.25
          ? [
              (bbox[0] + bbox[2]) / 2 - 0.06,
              (bbox[1] + bbox[3]) / 2 - 0.06,
              (bbox[0] + bbox[2]) / 2 + 0.06,
              (bbox[1] + bbox[3]) / 2 + 0.06,
            ]
          : bbox;
      setSatOverlayBbox(capped);
      const res = await localJson<{
        scenes: SatelliteSceneSummary[];
        activeProvider: string;
        fallbackReason?: string;
      }>(`/api/maps/satellite/search?bbox=${capped.join(",")}&provider=${prov}`);
      if (res.ok && res.data) {
        setScenes(res.data.scenes);
        setSatActiveProvider(res.data.activeProvider);
        setSatFallbackReason(res.data.fallbackReason);
        if (res.data.scenes.length > 0) {
          setSelectedDate((cur) => (res.data!.scenes.some((s) => s.date === cur) ? cur : res.data!.scenes[0]!.date));
          setCompareDate((cur) =>
            res.data!.scenes.some((s) => s.date === cur)
              ? cur
              : res.data!.scenes[Math.min(1, res.data!.scenes.length - 1)]!.date
          );
        }
      }
    },
    []
  );

  // Initial environmental & satellite load
  useEffect(() => {
    const t = window.setTimeout(() => {
      void refreshEnvironmentForPoint(DEFAULT_CENTER[0], DEFAULT_CENTER[1], "Andhra Pradesh", "Guntur");
      void refreshSatelliteCatalog([80.54, 16.42, 80.70, 16.55], satProvider);
    }, 0);
    return () => window.clearTimeout(t);
  }, [refreshEnvironmentForPoint, refreshSatelliteCatalog, satProvider]);

  // Synchronize custom GeoJSON/Image layers onto MapLibre safely after load or setStyle()
  const syncMapSourcesAndLayers = useCallback(
    (m: MLMap) => {
      if (!m.isStyleLoaded()) return;

      const setOrAddGeoJson = (id: string, data: unknown) => {
        const src = m.getSource(id) as GeoJSONSource | undefined;
        if (src) src.setData(data as never);
        else m.addSource(id, { type: "geojson", data: data as never, ...(id === "admin-districts" ? { attribution: ui.attribution } : {}) });
      };

      const emptyFc = { type: "FeatureCollection", features: [] };
      const darkBase = baseStyle === "satellite" || baseStyle === "hybrid" || baseStyle === "dark";

      // 1. Agricultural Landuse (Overpass)
      setOrAddGeoJson(
        "osm-farmland",
        activeLayers.includes("agricultural_land") && farmlandVectors ? farmlandVectors : emptyFc
      );
      if (!m.getLayer("osm-farmland-fill")) {
        m.addLayer({
          id: "osm-farmland-fill",
          type: "fill",
          source: "osm-farmland",
          paint: { "fill-color": "#65a30d", "fill-opacity": opacities.agricultural_land ?? 0.32 },
        });
      } else {
        m.setPaintProperty("osm-farmland-fill", "fill-opacity", opacities.agricultural_land ?? 0.32);
      }

      // 2. Rivers, Canals & Water Bodies (Overpass + Vijayawada-Guntur reference waterways)
      const combinedWater =
        activeLayers.includes("irrigation_canals")
          ? {
              type: "FeatureCollection",
              features: [
                ...(((refWaterGeo as { features?: unknown[] } | null)?.features) ?? []),
                ...(((waterVectors as { features?: unknown[] } | null)?.features) ?? []),
              ],
            }
          : emptyFc;
      setOrAddGeoJson("osm-water", combinedWater);
      if (!m.getLayer("osm-water-fill")) {
        m.addLayer({
          id: "osm-water-fill",
          type: "fill",
          source: "osm-water",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: { "fill-color": "#38bdf8", "fill-opacity": (opacities.irrigation_canals ?? 0.85) * 0.4 },
        });
      }
      if (!m.getLayer("osm-water-line")) {
        m.addLayer({
          id: "osm-water-line",
          type: "line",
          source: "osm-water",
          paint: { "line-color": darkBase ? "#38bdf8" : "#0284c7", "line-width": 2.2, "line-opacity": opacities.irrigation_canals ?? 0.85 },
        });
      } else {
        m.setPaintProperty("osm-water-line", "line-color", darkBase ? "#38bdf8" : "#0284c7");
        m.setPaintProperty("osm-water-line", "line-opacity", opacities.irrigation_canals ?? 0.85);
      }

      // 3. Admin Districts (high-contrast crisp borders above raster imagery)
      setOrAddGeoJson(
        "admin-districts",
        activeLayers.includes("admin_boundaries") ? AP_DISTRICT_GEOJSON : emptyFc
      );
      const borderCol = darkBase ? "#a7f3d0" : "#1b4332";
      if (!m.getLayer("admin-districts-fill")) {
        m.addLayer({
          id: "admin-districts-fill",
          type: "fill",
          source: "admin-districts",
          paint: { "fill-color": borderCol, "fill-opacity": 0.02 },
        });
      }
      if (!m.getLayer("admin-districts-line")) {
        m.addLayer({
          id: "admin-districts-line",
          type: "line",
          source: "admin-districts",
          paint: {
            "line-color": borderCol,
            "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 10, 1.6, 13, 2.2],
            "line-opacity": opacities.admin_boundaries ?? 0.72,
          },
        });
      } else {
        m.setPaintProperty("admin-districts-line", "line-color", borderCol);
        m.setPaintProperty("admin-districts-line", "line-opacity", opacities.admin_boundaries ?? 0.72);
      }

      // 4. Search Selected Boundary
      const searchFc = searchHighlight?.geojson
        ? { type: "FeatureCollection", features: [{ type: "Feature", properties: { name: searchHighlight.label }, geometry: searchHighlight.geojson }] }
        : emptyFc;
      setOrAddGeoJson("search-boundary", searchFc);
      if (!m.getLayer("search-boundary-fill")) {
        m.addLayer({
          id: "search-boundary-fill",
          type: "fill",
          source: "search-boundary",
          paint: { "fill-color": "#0b4f2f", "fill-opacity": 0.08 },
        });
        m.addLayer({
          id: "search-boundary-line",
          type: "line",
          source: "search-boundary",
          paint: { "line-color": darkBase ? "#fde047" : "#0b4f2f", "line-width": 2.6, "line-dasharray": [3, 2] },
        });
      } else {
        m.setPaintProperty("search-boundary-line", "line-color", darkBase ? "#fde047" : "#0b4f2f");
      }

      // 5. Saved User Fields (PostGIS)
      const fieldFc = activeLayers.includes("my_fields")
        ? {
            type: "FeatureCollection",
            features: fields.map((f) => ({
              type: "Feature",
              id: f.id,
              properties: { id: f.id, name: f.name, selected: f.id === selectedFieldId ? 1 : 0 },
              geometry: { type: "Polygon", coordinates: [f.ring] },
            })),
          }
        : emptyFc;
      setOrAddGeoJson("saved-fields", fieldFc);
      if (!m.getLayer("saved-fields-fill")) {
        m.addLayer({
          id: "saved-fields-fill",
          type: "fill",
          source: "saved-fields",
          paint: {
            "fill-color": ["case", ["==", ["get", "selected"], 1], "#f59e0b", "#15803d"],
            "fill-opacity": 0.28,
          },
        });
        m.addLayer({
          id: "saved-fields-line",
          type: "line",
          source: "saved-fields",
          paint: {
            "line-color": ["case", ["==", ["get", "selected"], 1], "#d97706", "#fef08a"],
            "line-width": ["case", ["==", ["get", "selected"], 1], 3.5, 2.2],
          },
        });
      }

      // 6. Groundwater Stations (CGWB)
      const gwFc =
        activeLayers.includes("groundwater") && groundwaterData
          ? {
              type: "FeatureCollection",
              features: groundwaterData.stations.map((s) => ({
                type: "Feature",
                properties: {
                  stationCode: s.stationCode,
                  name: s.stationName,
                  depthM: s.latestDepthM ?? -1,
                },
                geometry: { type: "Point", coordinates: [s.lon, s.lat] },
              })),
            }
          : emptyFc;
      setOrAddGeoJson("gw-stations", gwFc);
      if (!m.getLayer("gw-circles")) {
        m.addLayer({
          id: "gw-circles",
          type: "circle",
          source: "gw-stations",
          paint: {
            "circle-radius": 8,
            "circle-color": [
              "case",
              ["<", ["get", "depthM"], 5],
              "#0284c7",
              ["<", ["get", "depthM"], 15],
              "#2563eb",
              "#7c3aed",
            ],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2,
          },
        });
      }

      // 7. Air Quality Stations (OpenAQ)
      const aqFc =
        activeLayers.includes("air_quality") && airQualityData
          ? {
              type: "FeatureCollection",
              features: airQualityData.stations.map((s) => ({
                type: "Feature",
                properties: { id: s.id, name: s.name, naqi: s.naqi ?? -1 },
                geometry: { type: "Point", coordinates: [s.lon, s.lat] },
              })),
            }
          : emptyFc;
      setOrAddGeoJson("aq-stations", aqFc);
      if (!m.getLayer("aq-circles")) {
        m.addLayer({
          id: "aq-circles",
          type: "circle",
          source: "aq-stations",
          paint: {
            "circle-radius": 8,
            "circle-color": [
              "case",
              ["<", ["get", "naqi"], 0],
              "#64748b",
              ["<=", ["get", "naqi"], 50],
              "#16a34a",
              ["<=", ["get", "naqi"], 100],
              "#84cc16",
              ["<=", ["get", "naqi"], 200],
              "#eab308",
              "#f97316",
            ],
            "circle-stroke-color": "#14251b",
            "circle-stroke-width": 2,
          },
        });
      }

      // 8. GPS Current Location Marker + Accuracy Radius
      const gpsFc = gpsPoint
        ? {
            type: "FeatureCollection",
            features: [
              turfCircle([gpsPoint.lon, gpsPoint.lat], Math.max(0.02, gpsPoint.accuracyM / 1000), { units: "kilometers" }),
              {
                type: "Feature",
                properties: { kind: "gps" },
                geometry: { type: "Point", coordinates: [gpsPoint.lon, gpsPoint.lat] },
              },
            ],
          }
        : emptyFc;
      setOrAddGeoJson("gps-location", gpsFc);
      if (!m.getLayer("gps-accuracy-fill")) {
        m.addLayer({
          id: "gps-accuracy-fill",
          type: "fill",
          source: "gps-location",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: { "fill-color": "#2563eb", "fill-opacity": 0.16 },
        });
        m.addLayer({
          id: "gps-point",
          type: "circle",
          source: "gps-location",
          filter: ["==", ["geometry-type"], "Point"],
          paint: { "circle-radius": 7, "circle-color": "#2563eb", "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 },
        });
      }

      // 9. Active Satellite Index Raster Overlay
      const satIndex = activeSatLayer ? SAT_LAYER_TO_INDEX[activeSatLayer] : undefined;
      const overlayBefore = () =>
        m.getLayer("osm-farmland-fill")
          ? "osm-farmland-fill"
          : m.getLayer("osm-water-fill")
            ? "osm-water-fill"
            : m.getLayer("admin-districts-fill")
              ? "admin-districts-fill"
              : m.getLayer("saved-fields-fill")
                ? "saved-fields-fill"
                : undefined;
      /** Adds or refreshes a raster tile layer, reloading tiles only when the URL changes. */
      const syncTileLayer = (id: string, url: string | null, opacity: number, minzoom = 0) => {
        const src = m.getSource(id) as { tiles?: string[] } | undefined;
        if (!url || (src && src.tiles?.[0] !== url)) {
          if (m.getLayer(`${id}-layer`)) m.removeLayer(`${id}-layer`);
          if (m.getSource(id)) m.removeSource(id);
        }
        if (!url) return;
        if (!m.getSource(id)) {
          m.addSource(id, { type: "raster", tiles: [url], tileSize: 256, minzoom, maxzoom: 18, attribution: ui.eeAttribution });
        }
        if (!m.getLayer(`${id}-layer`)) {
          m.addLayer({ id: `${id}-layer`, type: "raster", source: id, minzoom, paint: { "raster-opacity": opacity, "raster-fade-duration": 150 } }, overlayBefore());
        } else {
          m.setPaintProperty(`${id}-layer`, "raster-opacity", opacity);
        }
      };

      // Earth Engine: sharp 10 m tiles at every zoom, latest clear pixel up to the chosen date.
      syncTileLayer(
        "ee-sat",
        eeActive && satIndex && selectedDate ? `/api/maps/ee/tiles/${satIndex}/{z}/{x}/{y}?date=${selectedDate}` : null,
        activeSatLayer ? (opacities[activeSatLayer] ?? 0.88) : 0.88
      );
      const today = new Date().toISOString().slice(0, 10);
      for (const def of LAYER_CATALOG) {
        if (!def.earthEngine) continue;
        const on = eeActive && activeLayers.includes(def.id);
        syncTileLayer(
          `ee-${def.id}`,
          on ? `/api/maps/ee/tiles/${def.earthEngine}/{z}/{x}/{y}?date=${selectedDate || today}` : null,
          opacities[def.id] ?? def.defaultOpacity,
          def.minZoom ?? 0
        );
      }

      // Copernicus / Planet fallback: one rendered image over the visible box.
      if (m.getLayer("sat-overlay-layer")) m.removeLayer("sat-overlay-layer");
      if (m.getSource("sat-overlay")) m.removeSource("sat-overlay");

      if (!eeActive && satIndex && satOverlayBbox && selectedDate) {
        const [w, s, e, n] = satOverlayBbox;
        const opacity = opacities[activeSatLayer!] ?? 0.88;
        const url = `/api/maps/satellite/render?bbox=${w},${s},${e},${n}&date=${selectedDate}&index=${satIndex}`;
        m.addSource("sat-overlay", {
          type: "image",
          url,
          coordinates: [
            [w, n],
            [e, n],
            [e, s],
            [w, s],
          ],
        });
        m.addLayer(
          {
            id: "sat-overlay-layer",
            type: "raster",
            source: "sat-overlay",
            paint: { "raster-opacity": opacity, "raster-fade-duration": 0, "raster-resampling": "nearest" },
          },
          overlayBefore()
        );
      }

      // 10. 3D Terrain
      try {
        m.setTerrain(threeD ? { source: "dem", exaggeration } : null);
      } catch {
        // Fallback gracefully if terrain tiles aren't supported.
      }
    },
    [
      activeLayers,
      baseStyle,
      opacities,
      searchHighlight,
      farmlandVectors,
      refWaterGeo,
      waterVectors,
      fields,
      selectedFieldId,
      groundwaterData,
      airQualityData,
      gpsPoint,
      activeSatLayer,
      satOverlayBbox,
      selectedDate,
      threeD,
      exaggeration,
      ui.attribution,
      ui.eeAttribution,
      eeActive,
    ]
  );

  // Initialize MapLibre + Terra Draw
  useEffect(() => {
    if (!webgl || !mapElRef.current) return;
    let cancelled = false;
    let m: MLMap | null = null;
    let ro: ResizeObserver | null = null;

    (async () => {
      try {
        const ml = await import("maplibre-gl");
        if (cancelled || !mapElRef.current) return;
        mlModuleRef.current = ml;
        ml.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");

        m = new ml.Map({
          cooperativeGestures: window.matchMedia("(pointer: coarse)").matches,
          container: mapElRef.current,
          style: buildMapLibreStyle("hybrid", true),
          center: DEFAULT_CENTER,
          zoom: 11,
          pitch: 0,
          maxPitch: 75,
          minZoom: 2,
          maxZoom: 19,
          attributionControl: false,
        });
        mapRef.current = m;
        m.getCanvas().setAttribute("aria-label", "FarmMargin interactive agricultural map");
        m.addControl(new ml.AttributionControl({ compact: true, customAttribution: "© Esri, Maxar, Earthstar Geographics · © OpenStreetMap contributors · Copernicus Sentinel" }), "bottom-right");
        m.addControl(new ml.ScaleControl({ maxWidth: 120, unit: "metric" }), "bottom-left");
        // phones: the credits start folded to their (i) button; opened by default they spread over three lines across
        // the foot of the map and under the Mark a field / Measure buttons. One tap still opens them.
        if (window.innerWidth < 768) m.once("load", () => mapRef.current?.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"));

        m.on("webglcontextlost", () => setMapFailed(true));
        m.on("error", (ev) => {
          if ((ev as unknown as { sourceId?: string }).sourceId === "sat-overlay" || String(ev.error?.message ?? "").includes("/satellite/render")) {
            const url = (ev.error as unknown as { url?: string })?.url ?? "";
            setOverlayFailed(new URL(url, window.location.origin).searchParams.get("date") ?? "any");
          }
          const msg = String(ev.error?.message ?? "");
          if (msg.toLowerCase().includes("webgl")) {
            setMapFailed(true);
          } else if (msg && !msg.includes("AbortError")) {
            setTileWarning("Some external tiles failed to load; core vectors and data panels remain active.");
          }
        });

        m.on("moveend", () => {
          if (!m) return;
          const c = m.getCenter();
          setCenterLonLat([Number(c.lng.toFixed(5)), Number(c.lat.toFixed(5))]);
          setZoomLevel(Math.round(m.getZoom() * 10) / 10);
          setTilted(m.getPitch() > 1 || Math.abs(m.getBearing()) > 1);
          if (moveDebounceRef.current) window.clearTimeout(moveDebounceRef.current);
          moveDebounceRef.current = window.setTimeout(() => {
            if (!m) return;
            const b = m.getBounds();
            const box: [number, number, number, number] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
            if (activeLayers.includes("agricultural_land")) {
              void localJson<{ features?: unknown[]; unavailableReason?: string }>(
                `/api/maps/boundaries?kind=farmland&bbox=${box.join(",")}`
              ).then((r) => {
                if (r.ok && r.data) {
                  setFarmlandVectors(r.data);
                  setVectorMessage(r.data.unavailableReason ?? null);
                }
              });
            }
            if (activeLayers.includes("irrigation_canals")) {
              void localJson<{ features?: unknown[]; unavailableReason?: string }>(
                `/api/maps/boundaries?kind=water&bbox=${box.join(",")}`
              ).then((r) => {
                if (r.ok && r.data) {
                  setWaterVectors(r.data);
                  setVectorMessage(r.data.unavailableReason ?? null);
                }
              });
            }
          }, 450);
        });

        const initTerraDraw = (mapInst: MLMap) => {
          if (drawRef.current) {
            try {
              drawRef.current.stop();
            } catch {
              // Ignore teardown noise.
            }
          }
          const td = new TerraDraw({
            adapter: new TerraDrawMapLibreGLAdapter({ map: mapInst }),
            modes: [
              new TerraDrawPolygonMode(),
              new TerraDrawRectangleMode(),
              new TerraDrawLineStringMode(),
              new TerraDrawSelectMode({
                flags: {
                  polygon: {
                    feature: {
                      draggable: true,
                      coordinates: { midpoints: true, draggable: true, deletable: true },
                    },
                  },
                  rectangle: {
                    feature: {
                      draggable: true,
                      coordinates: { midpoints: false, draggable: true, deletable: false },
                    },
                  },
                },
              }),
            ],
          });
          td.start();
          td.on("change", () => {
            const snap = getDrawCoordinates(td);
            if (snap.polygons[0]) {
              setActiveRing(snap.polygons[0]);
            }
            if (snap.lines[0]) {
              setMeasurePts(snap.lines[0]);
            }
          });
          td.on("finish", () => {
            const snap = getDrawCoordinates(td);
            if (snap.polygons[0]) {
              setUndoStack((u) => [...u.slice(-15), snap.polygons[0]!]);
              setRedoStack([]);
              setActiveRing(snap.polygons[0]);
              td.setMode("select");
              setDrawMode("select");
            }
          });
          drawRef.current = td;
        };

        m.on("load", () => {
          if (!m) return;
          mapReadyRef.current = true;
          initTerraDraw(m);
          mapElRef.current?.setAttribute("data-loaded", "1");
          setMapReady(true);
        });

        m.on("styledata", () => {
          if (!m || !mapReadyRef.current) return;
          syncMapSourcesAndLayers(m);
        });

        m.on("click", (ev) => {
          const mapInst = m;
          if (!mapInst) return;
          if (drawRef.current?.getMode() !== "render") {
            const dm = drawRef.current?.getMode();
            if (dm && dm !== "static" && dm !== "select" && dm !== "render") return;
          }
          const layersToQuery = ["saved-fields-fill", "gw-circles", "aq-circles"].filter((l) => mapInst.getLayer(l));
          const hits = layersToQuery.length ? mapInst.queryRenderedFeatures(ev.point, { layers: layersToQuery }) : [];
          const hit = hits[0];
          if (hit?.layer.id === "saved-fields-fill") {
            const fid = String(hit.properties?.id ?? "");
            const found = fields.find((f) => f.id === fid);
            if (found) {
              focusFieldRef.current(found);
              setInspectorOpen(true);
              return;
            }
          }
          if (hit?.layer.id === "gw-circles") {
            setSelectedGwCode(String(hit.properties?.stationCode ?? ""));
            setActiveTab("land");
            setLandSubTab("groundwater");
            setInspectorOpen(true);
            return;
          }
          if (hit?.layer.id === "aq-circles") {
            setSelectedAqId(Number(hit.properties?.id ?? 0));
            setActiveTab("land");
            setLandSubTab("air");
            setInspectorOpen(true);
            return;
          }
          const lon = Number(ev.lngLat.lng.toFixed(5));
          const lat = Number(ev.lngLat.lat.toFixed(5));
          void refreshEnvironmentForPoint(lon, lat);
        });

        if (typeof ResizeObserver !== "undefined" && mapElRef.current) {
          ro = new ResizeObserver(() => m?.resize());
          ro.observe(mapElRef.current);
        }
      } catch {
        setMapFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      ro?.disconnect();
      mapReadyRef.current = false;
      setMapReady(false);
      try {
        drawRef.current?.stop();
      } catch {
        // Ignore.
      }
      drawRef.current = null;
      for (const mk of labelMarkersRef.current) mk.remove();
      labelMarkersRef.current = [];
      m?.remove();
      mapRef.current = null;
    };
    // Map created once on mount/webgl change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webgl]);

  // Apply style changes cleanly without dropping custom sources or TerraDraw
  const changeBaseStyle = useCallback(
    (nextStyle: BaseStyleId) => {
      setBaseStyle(nextStyle);
      const m = mapRef.current;
      if (!m) return;
      const savedSnap = drawRef.current?.getSnapshot() ?? [];
      try {
        drawRef.current?.stop();
      } catch {
        // Ignore.
      }
      m.setStyle(buildMapLibreStyle(nextStyle, true), { diff: false });
      m.once("idle", () => setStyleRev((v) => v + 1));
      m.once("styledata", () => {
        if (!mapRef.current) return;
        syncMapSourcesAndLayers(mapRef.current);
        try {
          const td = new TerraDraw({
            adapter: new TerraDrawMapLibreGLAdapter({ map: mapRef.current }),
            modes: [
              new TerraDrawPolygonMode(),
              new TerraDrawRectangleMode(),
              new TerraDrawLineStringMode(),
              new TerraDrawSelectMode({
                flags: {
                  polygon: { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } },
                  rectangle: { feature: { draggable: true, coordinates: { midpoints: false, draggable: true, deletable: false } } },
                },
              }),
            ],
          });
          td.start();
          if (savedSnap.length > 0) {
            td.addFeatures(savedSnap as never);
          }
          td.on("change", () => {
            const snap = getDrawCoordinates(td);
            if (snap.polygons[0]) setActiveRing(snap.polygons[0]);
            if (snap.lines[0]) setMeasurePts(snap.lines[0]);
          });
          td.on("finish", () => {
            const snap = getDrawCoordinates(td);
            if (snap.polygons[0]) {
              setUndoStack((u) => [...u.slice(-15), snap.polygons[0]!]);
              setRedoStack([]);
              setActiveRing(snap.polygons[0]);
              td.setMode("select");
              setDrawMode("select");
            }
          });
          drawRef.current = td;
        } catch {
          // Ignore re-init failure in headless non-GL contexts.
        }
      });
    },
    [syncMapSourcesAndLayers]
  );

  // Sync layers & 3D terrain whenever data changes
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !mapReady) return;
    syncMapSourcesAndLayers(m);
  }, [mapReady, styleRev, syncMapSourcesAndLayers]);

  // Collision-deconflicted typographic labels (States, 28 AP Districts, Waterways, Towns/Villages, Saved Fields, Stations)
  useEffect(() => {
    const m = mapRef.current;
    const ml = mlModuleRef.current;
    if (!m || !ml || !mapReady) return;

    const placed: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const bounds = m.getBounds();
    const zoom = m.getZoom();

    const tryAdd = (
      lngLat: [number, number],
      text: string,
      className: string,
      onClick?: () => void,
      estWidth = Math.max(54, text.length * 7 + 14),
      estHeight = 20
    ) => {
      if (!bounds.contains(lngLat)) return;
      const pt = m.project(lngLat);
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return;
      const box = {
        x1: pt.x - estWidth / 2 - 4,
        y1: pt.y - estHeight / 2 - 3,
        x2: pt.x + estWidth / 2 + 4,
        y2: pt.y + estHeight / 2 + 3,
      };
      const overlaps = placed.some(
        (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
      );
      if (overlaps) return;
      placed.push(box);

      const el = document.createElement(onClick ? "button" : "div");
      if (onClick && el instanceof HTMLButtonElement) {
        el.type = "button";
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          onClick();
        });
      }
      el.className = className;
      el.textContent = text;
      const mk = new ml.Marker({ element: el, anchor: "center" }).setLngLat(lngLat).addTo(m);
      labelMarkersRef.current.push(mk);
    };

    for (const mk of labelMarkersRef.current) mk.remove();
    labelMarkersRef.current = [];

    // 1. Saved Fields (highest priority)
    if (activeLayers.includes("my_fields") && zoom >= 10.5) {
      for (const f of fields) {
        const ac = acresAndCents(f.areaAcres ?? 0);
        const areaTxt = f.areaAcres ? `${ac.acres} ac ${ac.cents} c` : "";
        const cropTxt = f.crop ? ` · ${f.crop}` : "";
        tryAdd(f.centroid, `${f.name} · ${areaTxt}${cropTxt}`, "map-label-field-pill", () => {
          focusFieldRef.current(f);
          setInspectorOpen(true);
        });
      }
    }

    // 2. Active Groundwater / Air Quality station readouts
    if (activeLayers.includes("groundwater") && groundwaterData && zoom >= 9) {
      for (const st of groundwaterData.stations.slice(0, 12)) {
        const dStr = st.latestDepthM !== null ? `${st.latestDepthM}m` : "well";
        tryAdd([st.lon, st.lat], `${st.stationName.slice(0, 16)} · ${dStr}`, "map-label-station-pill");
      }
    }
    if (activeLayers.includes("air_quality") && airQualityData && zoom >= 9) {
      for (const st of airQualityData.stations.slice(0, 10)) {
        const nm = st.name.split(",")[0]!.slice(0, 16);
        tryAdd([st.lon, st.lat], `${nm} · ${st.naqi !== null ? `NAQI ${st.naqi}` : "AQ"}`, "map-label-station-pill");
      }
    }

    const bare = baseStyle === "satellite";

    // 3. Regional State & Major River/Canal/Barrage labels
    for (const rl of bare ? REGIONAL_LABELS : []) {
      if (zoom < rl.minZoom || zoom > rl.maxZoom) continue;
      if (rl.kind === "state") {
        tryAdd(rl.coordinates, rl.name, "map-label-state");
      } else {
        tryAdd(rl.coordinates, rl.name, "map-label-water");
      }
    }

    // 4. Verified 28 AP District Badges
    if (activeLayers.includes("admin_boundaries") && zoom >= 6.8 && zoom < 11.5) {
      for (const dist of AP_DISTRICTS) {
        tryAdd(dist.labelCenter, dist.shortLabel, "map-label-district");
      }
    }

    // 5. Ranked Vijayawada–Guntur Towns & Villages (pre-hydrated from regional/reference.json)
    if (bare && zoom >= 10.2) {
      for (const pl of refPlaces) {
        if (pl.rank >= 2 && zoom < 11.4) continue;
        if (pl.rank >= 3 && zoom < 12.1) continue;
        const cls = pl.rank === 0 ? "map-label-place map-label-place-major" : "map-label-place";
        tryAdd(pl.coordinates, pl.name, cls);
      }
    }
  }, [mapReady, zoomLevel, centerLonLat, activeLayers, fields, groundwaterData, airQualityData, refPlaces, baseStyle]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !mapReady) return;
    m.easeTo({ pitch: threeD ? 58 : 0, duration });
  }, [mapReady, threeD, duration]);

  // Pin on the point the inspector is describing
  useEffect(() => {
    const m = mapRef.current;
    const ml = mlModuleRef.current;
    if (!m || !ml || !mapReady) return;
    const el = document.createElement("div");
    el.className = "map-spot-pin";
    const marker = new ml.Marker({ element: el, anchor: "center" }).setLngLat(spot).addTo(m);
    return () => void marker.remove();
  }, [mapReady, spot]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !mapReady || !activeSatLayer || m.getZoom() < 12) return;
    const b = m.getBounds();
    const c = m.getCenter();
    // a tilted camera sees to the horizon, so keep the request close to the centre;
    // edges snap to a 0.02 degree grid so small pans reuse the cached render
    const half = 0.08;
    const cell = 0.02;
    const down = (v: number) => Math.floor(v / cell) * cell;
    const up = (v: number) => Math.ceil(v / cell) * cell;
    const next: [number, number, number, number] = [
      down(Math.max(b.getWest(), c.lng - half)),
      down(Math.max(b.getSouth(), c.lat - half)),
      up(Math.min(b.getEast(), c.lng + half)),
      up(Math.min(b.getNorth(), c.lat + half)),
    ];
    const t = window.setTimeout(() => {
      setOverlayFailed("");
      setSatOverlayBbox(next.map((v) => Number(v.toFixed(4))) as [number, number, number, number]);
    }, 350);
    return () => window.clearTimeout(t);
  }, [mapReady, activeSatLayer, centerLonLat, zoomLevel]);

  // Trigger Overpass fetch when vector layers are enabled
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !mapReady) return;
    const b = m.getBounds();
    const box: [number, number, number, number] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    if (activeLayers.includes("agricultural_land")) {
      void localJson<{ features?: unknown[]; unavailableReason?: string }>(
        `/api/maps/boundaries?kind=farmland&bbox=${box.join(",")}`
      ).then((r) => {
        if (r.ok && r.data) {
          setFarmlandVectors(r.data);
          setVectorMessage(r.data.unavailableReason ?? null);
        }
      });
    }
    if (activeLayers.includes("irrigation_canals")) {
      void localJson<{ features?: unknown[]; unavailableReason?: string }>(
        `/api/maps/boundaries?kind=water&bbox=${box.join(",")}`
      ).then((r) => {
        if (r.ok && r.data) {
          setWaterVectors(r.data);
          setVectorMessage(r.data.unavailableReason ?? null);
        }
      });
    }
  }, [activeLayers, mapReady]);

  // Search handler
  const runSearch = useCallback(
    async (queryText: string, autoPickFirst = false) => {
      const q = queryText.trim();
      if (q.length < 2) {
        setSearchResults([]);
        setSearchError(null);
        return null;
      }
      setSearchBusy(true);
      setSearchError(null);
      const res = await localJson<{ results: SearchPlaceResult[]; emptyReason?: string }>(
        `/api/maps/search?q=${encodeURIComponent(q)}`
      );
      setSearchBusy(false);
      if (!res.ok || !res.data) {
        setSearchError(res.error ?? "Location search unavailable");
        return null;
      }
      setSearchResults(res.data.results);
      if (res.data.results.length === 0) {
        setSearchError(res.data.emptyReason ?? `No geographical match for "${q}".`);
        return null;
      }
      if (autoPickFirst && res.data.results[0]) {
        const hit = res.data.results[0];
        setSearchHighlight(hit);
        const m = mapRef.current;
        if (m) {
          if (hit.bbox) {
            m.fitBounds(
              [
                [hit.bbox[0], hit.bbox[1]],
                [hit.bbox[2], hit.bbox[3]],
              ] as LngLatBoundsLike,
              { padding: 48, duration, maxZoom: 15 }
            );
          } else {
            m.easeTo({ center: hit.center, zoom: 12, duration });
          }
        }
        void refreshEnvironmentForPoint(hit.center[0], hit.center[1]);
        const targetBox: [number, number, number, number] = hit.bbox ?? [
          hit.center[0] - 0.06,
          hit.center[1] - 0.06,
          hit.center[0] + 0.06,
          hit.center[1] + 0.06,
        ];
        void refreshSatelliteCatalog(targetBox, satProvider);
        setSearchResults([]);
        return hit;
      }
      return res.data.results[0] ?? null;
    },
    [duration, refreshEnvironmentForPoint, refreshSatelliteCatalog, satProvider]
  );

  const focusSearchResult = useCallback(
    (hit: SearchPlaceResult) => {
      setSearchHighlight(hit);
      setSearchResults([]);
      if (hit.fieldId) setSelectedFieldId(hit.fieldId);
      const m = mapRef.current;
      if (m) {
        if (hit.bbox) {
          m.fitBounds(
            [
              [hit.bbox[0], hit.bbox[1]],
              [hit.bbox[2], hit.bbox[3]],
            ],
            { padding: 48, duration, maxZoom: hit.fieldId ? 17 : 14 }
          );
        } else {
          m.easeTo({ center: hit.center, zoom: 13, duration });
        }
      }
      void refreshEnvironmentForPoint(hit.center[0], hit.center[1]);
      void refreshSatelliteCatalog(
        hit.bbox ?? [hit.center[0] - 0.06, hit.center[1] - 0.06, hit.center[0] + 0.06, hit.center[1] + 0.06],
        satProvider
      );
    },
    [duration, refreshEnvironmentForPoint, refreshSatelliteCatalog, satProvider]
  );

  // Focus saved field & query its Copernicus stats
  const focusSavedField = useCallback(
    (field: SavedField) => {
      setSelectedFieldId(field.id);
      setActiveTab("fields");
      const m = mapRef.current;
      if (m) {
        m.fitBounds(
          [
            [field.bbox[0], field.bbox[1]],
            [field.bbox[2], field.bbox[3]],
          ],
          { padding: 64, duration, maxZoom: 17.5 }
        );
      }
      void refreshEnvironmentForPoint(field.centroid[0], field.centroid[1]);
      void refreshSatelliteCatalog(padBbox(field.bbox, 0.015), satProvider);
      setFieldStats(null);
      setStatsLoading(true);
      const statsSeq = ++statsSeqRef.current;
      localJson<{
        source: string;
        resolutionM: number;
        points: { date: string; ndviMean: number | null; ndmiMean: number | null; eviMean: number | null; ndreMean: number | null; validPct: number; status: string }[];
        error?: string;
      }>("/api/maps/satellite/stats", {
        method: "POST",
        body: JSON.stringify({ ring: field.ring, days: 75 }),
      })
        .then((r) => {
          if (statsSeq !== statsSeqRef.current) return;
          setFieldStats(r.ok && r.data ? r.data : { source: "", resolutionM: 10, points: [], error: r.error ?? ui.fields.healthFailed });
        })
        .finally(() => statsSeq === statsSeqRef.current && setStatsLoading(false));
    },
    [duration, refreshEnvironmentForPoint, refreshSatelliteCatalog, satProvider, ui]
  );
  useEffect(() => {
    focusFieldRef.current = focusSavedField;
  }, [focusSavedField]);

  // Current Location (GPS)
  const triggerGeolocation = useCallback(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGpsStatus("error");
      setGpsError("Browser geolocation API is unavailable on this device. Click the map or search to set your location manually.");
      return;
    }
    setGpsStatus("locating");
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lon = pos.coords.longitude;
        const lat = pos.coords.latitude;
        const accuracyM = Math.round(pos.coords.accuracy || 50);
        setGpsPoint({ lon, lat, accuracyM });
        setGpsStatus("ready");
        mapRef.current?.easeTo({ center: [lon, lat], zoom: 15, duration });
        void refreshEnvironmentForPoint(lon, lat);
        void refreshSatelliteCatalog([lon - 0.03, lat - 0.03, lon + 0.03, lat + 0.03], satProvider);
      },
      (err) => {
        setGpsStatus("error");
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError("Location permission denied. Enable browser location access or click directly on the map.");
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError("Device location unavailable right now. Search by village/district or click your field.");
        } else {
          setGpsError("GPS lookup timed out or was inaccurate. Use Search or click your farm directly.");
        }
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
    );
  }, [duration, refreshEnvironmentForPoint, refreshSatelliteCatalog, satProvider]);

  // Drawing Actions
  const setToolMode = useCallback((mode: DrawToolMode, preloadRing?: GeoRing) => {
    const td = drawRef.current;
    setDrawMode(mode);
    if (!td) return;
    if (mode === "idle") {
      td.setMode("static");
      return;
    }
    if (mode === "polygon" || mode === "rectangle" || mode === "measure") {
      td.clear();
      setActiveRing([]);
      setMeasurePts([]);
      td.setMode(mode === "measure" ? "linestring" : mode);
    } else if (mode === "edit" || mode === "select") {
      if (preloadRing && preloadRing.length >= 4) {
        td.clear();
        const added = td.addFeatures([
          {
            type: "Feature",
            geometry: { type: "Polygon", coordinates: [preloadRing] },
            properties: { mode: "polygon" },
          },
        ] as never);
        setActiveRing(preloadRing);
        setUndoStack([preloadRing]);
        setRedoStack([]);
        td.setMode("select");
        if (added[0]?.id) td.selectFeature(added[0].id);
      } else {
        td.setMode("select");
      }
    }
  }, []);

  // Field edges are only visible on imagery, so drawing starts on satellite with place labels.
  const startDraw = useCallback(
    (mode: "polygon" | "rectangle") => {
      const m = mapRef.current;
      // corners tapped on a tilted view land in the wrong place, so draw flat and north-up
      setThreeD(false);
      m?.jumpTo({ pitch: 0, bearing: 0 });
      setTilted(false);
      if (m && m.getZoom() < 16) m.jumpTo({ zoom: 17, center: spot });
      if (!m || baseStyle === "satellite" || baseStyle === "hybrid") {
        setToolMode(mode);
        return;
      }
      changeBaseStyle("hybrid");
      setDrawMode(mode);
      m.once("styledata", () => setToolMode(mode));
    },
    [baseStyle, changeBaseStyle, setToolMode, spot]
  );

  const view: "satellite" | "health" | "map" = activeSatLayer ? "health" : baseStyle === "standard" ? "map" : "satellite";
  const setView = (next: "satellite" | "health" | "map") => {
    const style: BaseStyleId = next === "map" ? "standard" : "hybrid";
    if (style !== baseStyle) changeBaseStyle(style);
    setActiveLayers((cur) => {
      const rest = cur.filter((id) => LAYER_CATALOG.find((l) => l.id === id)?.exclusiveGroup !== "satellite_raster");
      return next === "health" ? [...rest, "sat_ndvi"] : rest;
    });
    const m = mapRef.current;
    if (next === "health" && m && m.getZoom() < 13) m.easeTo({ center: spot, zoom: 14, duration });
  };

  const clearDrawing = useCallback(() => {
    drawRef.current?.clear();
    drawRef.current?.setMode("static");
    setDrawMode("idle");
    setActiveRing([]);
    setMeasurePts([]);
    setEditingField(null);
    setSaveError(null);
  }, []);

  const undoDraw = useCallback(() => {
    if (undoStack.length <= 1) return;
    const current = undoStack.at(-1)!;
    const prev = undoStack.at(-2)!;
    setRedoStack((r) => [...r, current]);
    setUndoStack((u) => u.slice(0, -1));
    setToolMode("edit", prev);
  }, [undoStack, setToolMode]);

  const redoDraw = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack.at(-1)!;
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, next]);
    setToolMode("edit", next);
  }, [redoStack, setToolMode]);

  // Layer Management
  const toggleLayer = useCallback((id: MapLayerId) => {
    if (id === "terrain_3d") {
      setThreeD((prev) => {
        const next = !prev;
        setActiveLayers((ls) => (next ? [...new Set([...ls, "terrain_3d" as MapLayerId])] : ls.filter((x) => x !== "terrain_3d")));
        return next;
      });
      return;
    }
    const def = LAYER_CATALOG.find((l) => l.id === id);
    setActiveLayers((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      const filtered =
        def?.exclusiveGroup === "satellite_raster"
          ? cur.filter((x) => LAYER_CATALOG.find((c) => c.id === x)?.exclusiveGroup !== "satellite_raster")
          : cur;
      return [...filtered, id];
    });
  }, []);

  // Auth Actions
  const handleDemoLogin = useCallback(
    async (role: "primary" | "tester") => {
      setAuthBusy(true);
      setAuthError(null);
      const res = await localJson<{ authenticated: boolean }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ demoRole: role }),
      });
      setAuthBusy(false);
      if (!res.ok) {
        setAuthError(res.error ?? "Sign-in failed");
        return;
      }
      await refreshSessionAndFields();
    },
    [refreshSessionAndFields]
  );

  const handleCredentialsLogin = useCallback(
    async (email: string, password: string) => {
      setAuthBusy(true);
      setAuthError(null);
      const res = await localJson("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setAuthBusy(false);
      if (!res.ok) {
        setAuthError(res.error ?? "Invalid credentials");
        return;
      }
      await refreshSessionAndFields();
    },
    [refreshSessionAndFields]
  );

  const handleRegister = useCallback(
    async (name: string, email: string, password: string) => {
      setAuthBusy(true);
      setAuthError(null);
      const res = await localJson("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ name, email, password }),
      });
      setAuthBusy(false);
      if (!res.ok) {
        setAuthError(res.error ?? "Registration failed");
        return;
      }
      await refreshSessionAndFields();
    },
    [refreshSessionAndFields]
  );

  const handleLogout = useCallback(async () => {
    setAuthBusy(true);
    await localJson("/api/auth/logout", { method: "POST" });
    setAuthBusy(false);
    setSelectedFieldId(null);
    await refreshSessionAndFields();
  }, [refreshSessionAndFields]);

  // Execute AI Assistant Map Commands
  const handleCommand = useCallback(
    async (cmd: MapCommandRequest) => {
      const notes: string[] = [];

      if (cmd.baseStyle) {
        changeBaseStyle(cmd.baseStyle);
        notes.push(`Base style set to ${cmd.baseStyle}`);
      }
      if (cmd.resetLayers) {
        setActiveLayers(["admin_boundaries", "my_fields"]);
        setThreeD(false);
        notes.push("Environmental layers reset to standard view");
      }
      if (cmd.disableLayers?.length) {
        setActiveLayers((cur) => cur.filter((x) => !cmd.disableLayers!.includes(x)));
        if (cmd.disableLayers.includes("terrain_3d")) setThreeD(false);
        notes.push(`Disabled ${cmd.disableLayers.join(", ")}`);
      }
      if (cmd.enableLayers?.length) {
        for (const lid of cmd.enableLayers) {
          if (lid === "terrain_3d") setThreeD(true);
        }
        setActiveLayers((cur) => {
          let next = [...cur];
          for (const lid of cmd.enableLayers!) {
            const def = LAYER_CATALOG.find((c) => c.id === lid);
            if (def?.exclusiveGroup === "satellite_raster") {
              next = next.filter((x) => LAYER_CATALOG.find((c) => c.id === x)?.exclusiveGroup !== "satellite_raster");
            }
            if (!next.includes(lid)) next.push(lid);
          }
          return next;
        });
        const first = cmd.enableLayers[0]!;
        if (first === "groundwater") {
          setActiveTab("land");
          setLandSubTab("groundwater");
          setInspectorOpen(true);
        } else if (first === "air_quality") {
          setActiveTab("land");
          setLandSubTab("air");
          setInspectorOpen(true);
        } else if (first === "weather_rain" || first === "weather_temp" || first === "weather_wind") {
          setActiveTab("weather");
          setInspectorOpen(true);
        } else if (first === "soil_properties") {
          setActiveTab("land");
          setLandSubTab("soil");
          setInspectorOpen(true);
        } else if (first in SAT_LAYER_TO_INDEX) {
          setActiveTab("layers");
          setInspectorOpen(true);
        }
        notes.push(`Enabled ${cmd.enableLayers.join(", ")}`);
      }
      if (cmd.layerOpacity) {
        setOpacities((o) => ({ ...o, [cmd.layerOpacity!.layer]: cmd.layerOpacity!.opacity }));
      }
      if (cmd.satelliteProvider) {
        setSatProvider(cmd.satelliteProvider);
        notes.push(`Satellite provider set to ${cmd.satelliteProvider}`);
      }
      if (cmd.satelliteDate) {
        setSelectedDate(cmd.satelliteDate);
      }
      if (typeof cmd.compareDates === "boolean") {
        setCompareEnabled(cmd.compareDates);
        if (cmd.compareDates) {
          setActiveTab("layers");
          setInspectorOpen(true);
        }
      }
      if (typeof cmd.threeD === "boolean") {
        setThreeD(cmd.threeD);
        setActiveLayers((cur) =>
          cmd.threeD ? [...new Set([...cur, "terrain_3d" as MapLayerId])] : cur.filter((x) => x !== "terrain_3d")
        );
        notes.push(cmd.threeD ? "3D terrain enabled" : "Returned to 2D top-down view");
      }
      if (cmd.searchQuery) {
        setSearchQuery(cmd.searchQuery);
        const hit = await runSearch(cmd.searchQuery, true);
        notes.push(hit ? `Focused on ${hit.label}` : `No search hit for "${cmd.searchQuery}"`);
      }
      if (cmd.focusCoords) {
        const [lon, lat, z] = cmd.focusCoords;
        mapRef.current?.easeTo({ center: [lon, lat], zoom: z ?? 13, duration });
        void refreshEnvironmentForPoint(lon, lat);
        notes.push(`Focused coordinates ${lat.toFixed(3)}, ${lon.toFixed(3)}`);
      }
      if (cmd.focusFieldQuery) {
        const fq = cmd.focusFieldQuery.toLowerCase();
        const found =
          fields.find((f) => f.name.toLowerCase().includes(fq)) ??
          (fq.includes("second") && fields[1] ? fields[1] : null) ??
          fields.find((f) => f.isDefault) ??
          fields[0] ??
          null;
        if (found) {
          focusSavedField(found);
          notes.push(`Focused saved field ${found.name}`);
        } else {
          notes.push(`No matching saved field found for "${cmd.focusFieldQuery}"`);
        }
      }
      if (cmd.fitSavedFields && fields.length > 0) {
        focusSavedField(fields[0]!);
      }
      if (cmd.triggerLocate) {
        triggerGeolocation();
        notes.push("Triggered geolocation lookup");
      }
      if (cmd.drawMode) {
        setToolMode(cmd.drawMode);
        setActiveTab("fields");
        notes.push(`Drawing mode: ${cmd.drawMode}`);
      }

      setTelemetry({ lastActionNote: notes.join("; ") || "Map updated" });
    },
    [
      changeBaseStyle,
      duration,
      fields,
      focusSavedField,
      refreshEnvironmentForPoint,
      runSearch,
      setTelemetry,
      setToolMode,
      triggerGeolocation,
    ]
  );

  useEffect(() => {
    if (!pendingCommands.length) return;
    const next = pendingCommands[0]!;
    const t = window.setTimeout(() => {
      shiftCommand(next.id);
      void handleCommand(next);
    }, 0);
    return () => window.clearTimeout(t);
  }, [pendingCommands, shiftCommand, handleCommand]);

  // Save/Edit Field Submit Handler
  const handleFieldSubmit = async (payload: {
    farmId?: string;
    farmName?: string;
    name: string;
    crop: string;
    variety: string;
    plantingDate: string;
    notes: string;
    isDefault: boolean;
  }) => {
    setSaveBusy(true);
    setSaveError(null);
    const body = {
      ...payload,
      coordinates: activeRing,
    };
    const res = editingField
      ? await localJson<{ field: SavedField }>(`/api/farms/fields/${editingField.id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        })
      : await localJson<{ field: SavedField }>("/api/farms/fields", {
          method: "POST",
          body: JSON.stringify(body),
        });

    setSaveBusy(false);
    if (!res.ok || !res.data) {
      setSaveError(res.error ?? "Failed to save field polygon.");
      return;
    }

    const updatedList = await refreshSessionAndFields();
    setSaveDialogOpen(false);
    clearDrawing();
    const saved = updatedList.find((x) => x.id === res.data!.field.id) ?? res.data.field;
    focusSavedField(saved);
  };

  const activeLayerMeta = activeSatLayer ? LAYER_CATALOG.find((l) => l.id === activeSatLayer) : null;
  const distMeasureM = measureDistanceMeters(measurePts);
  const sceneIdx = scenes.findIndex((s) => s.date === selectedDate);
  const placing = drawMode === "polygon" || drawMode === "rectangle";
  const shaped = !placing && activeRing.length >= 3;

  return (
    <div className="wrap map-wrap">
      {tileWarning && (
        <div style={{ marginTop: 8, marginBottom: 4 }}>
          <Notice tone="warn" title={tileWarning} />
        </div>
      )}

      {gpsError && (
        <div style={{ marginTop: 8, marginBottom: 4 }}>
          <Notice tone="warn" title="Geolocation Unavailable">
            {gpsError}
          </Notice>
        </div>
      )}

      {/* Full-Bleed Map + Collapsible 4-Tab Right Inspector Workspace */}
      <div className="map-shell" data-collapsed={inspectorOpen ? "false" : "true"}>
        <div className="map-main">
          {webgl && !mapFailed ? (
            <div ref={frameRef} className="map-frame">
              <div
                ref={mapElRef}
                className="map-canvas"
                role="region"
                aria-label="Interactive Global Agricultural Map"
                style={{ cursor: drawMode === "polygon" || drawMode === "rectangle" || drawMode === "measure" ? "crosshair" : undefined }}
              />

              {/* Top-left: find a place, then choose how to look at it */}
              <div className="map-top">
                <div
                  className="map-search-dock"
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget)) setDistrictsOpen(false);
                  }}
                >
                  <form
                    className="map-search-bar"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setDistrictsOpen(false);
                      void runSearch(searchQuery, true);
                    }}
                  >
                    <Search aria-hidden width={15} style={{ flexShrink: 0, color: "var(--ink-muted)" }} />
                    <input
                      aria-label={ui.search}
                      value={searchQuery}
                      onFocus={() => setDistrictsOpen(!searchQuery)}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setDistrictsOpen(!e.target.value);
                        if (!e.target.value.trim()) {
                          setSearchResults([]);
                          setSearchError(null);
                        }
                      }}
                      placeholder={ui.search}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        className="map-rail-btn"
                        aria-label={ui.clearSearch}
                        onClick={() => {
                          setSearchQuery("");
                          setSearchResults([]);
                          setSearchError(null);
                          setSearchHighlight(null);
                        }}
                      >
                        <X aria-hidden width={13} />
                      </button>
                    )}
                    <button type="submit" className="btn btn-primary btn-sm map-go" disabled={searchBusy}>
                      {searchBusy ? "…" : ui.go}
                    </button>
                  </form>

                  {searchError && <p className="map-search-popover card-warn" role="status">{searchError}</p>}

                  {searchResults.length > 0 && (
                    <div className="map-search-popover">
                      {searchResults.map((r) => (
                        <button key={r.id} type="button" className="map-district-chip" onClick={() => focusSearchResult(r)}>
                          {r.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {districtsOpen && searchResults.length === 0 && (
                    <div className="map-search-popover" role="region" aria-label={ui.districts}>
                      <p className="card-h">{fmt(ui.districtsTitle, { n: AP_DISTRICTS.length })}</p>
                      <div className="map-district-grid">
                        {AP_DISTRICTS.map((dist) => (
                          <button
                            key={dist.id}
                            type="button"
                            className="map-district-chip"
                            onClick={() => {
                              setDistrictsOpen(false);
                              focusSearchResult({
                                id: dist.id,
                                label: `${dist.name} District, Andhra Pradesh`,
                                subtitle: `HQ: ${dist.hq} · Andhra Pradesh`,
                                kind: "district",
                                center: dist.hqCenter,
                                bbox: dist.bbox,
                                inAgriculturalCoverage: true,
                                source: "AP 28-District Registry",
                              });
                            }}
                          >
                            {dist.shortLabel}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="map-viewbar">
                  <div className="map-views" role="radiogroup" aria-label={ui.views.label}>
                    {(["satellite", "health", "map"] as const).map((v) => (
                      <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)}>
                        {ui.views[v]}
                      </button>
                    ))}
                  </div>
                  <Popover.Root>
                    <Popover.Trigger asChild>
                      <button type="button" className="map-layers-btn">
                        <Layers aria-hidden width={15} /> <span>{ui.tabs.layers}</span>
                      </button>
                    </Popover.Trigger>
                    <Popover.Portal>
                      <Popover.Content className="pop map-layers-pop" sideOffset={8} align="start" aria-label={ui.tabs.layers}>
                        <LayerManagerPanel
                          activeLayers={activeLayers}
                          onToggleLayer={toggleLayer}
                          opacities={opacities}
                          onOpacityChange={(id, val) => setOpacities((o) => ({ ...o, [id]: val }))}
                          onResetLayers={() => {
                            setActiveLayers(["admin_boundaries", "my_fields"]);
                            setThreeD(false);
                          }}
                          scenes={scenes}
                          selectedDate={selectedDate}
                          onSelectDate={setSelectedDate}
                          compareDate={compareDate}
                          onCompareDate={setCompareDate}
                          compareEnabled={compareEnabled}
                          onToggleCompare={() => setCompareEnabled((c) => !c)}
                          fallbackReason={satFallbackReason}
                          earthEngine={eeActive}
                        />
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>
                </div>
              </div>

              {/* Right edge: camera only */}
              <div className="map-ctrls" role="group" aria-label={ui.camera}>
                <div className="map-ctrl-group">
                  <button type="button" className="map-btn" onClick={() => mapRef.current?.zoomIn({ duration })} aria-label="Zoom in" title="Zoom in">
                    <Plus aria-hidden />
                  </button>
                  <button type="button" className="map-btn" onClick={() => mapRef.current?.zoomOut({ duration })} aria-label="Zoom out" title="Zoom out">
                    <Minus aria-hidden />
                  </button>
                </div>
                <div className="map-ctrl-group">
                  <button type="button" className="map-btn" onClick={triggerGeolocation} aria-label="My Location" title={ui.myLocation} aria-pressed={gpsStatus === "ready"}>
                    <LocateFixed aria-hidden />
                  </button>
                  <button type="button" className="map-btn" aria-pressed={threeD} onClick={() => toggleLayer("terrain_3d")} aria-label="2D / 3D" title={ui.tilt3d}>
                    <Box aria-hidden />
                  </button>
                  {tilted && (
                    <button
                      type="button"
                      className="map-btn"
                      onClick={() => {
                        setThreeD(false);
                        mapRef.current?.resetNorthPitch({ duration });
                      }}
                      aria-label="Compass north & top-down reset"
                      title={ui.north}
                    >
                      <Compass aria-hidden />
                    </button>
                  )}
                </div>
                {!inspectorOpen && (
                  <div className="map-ctrl-group">
                    <button type="button" className="map-btn" onClick={() => setInspectorOpen(true)} aria-label={ui.show} title={ui.show}>
                      <PanelRightOpen aria-hidden />
                    </button>
                  </div>
                )}
              </div>

              {/* Bottom centre: satellite date, then the one action bar */}
              <div className="map-bottom">
                {activeLayerMeta && scenes.length > 0 && (
                  <div className="map-timeline-dock" role="region" aria-label={ui.layers.pass}>
                    <button
                      type="button"
                      className="map-rail-btn"
                      disabled={sceneIdx >= scenes.length - 1}
                      aria-label="Older satellite pass"
                      onClick={() => {
                        const next = scenes[Math.min(scenes.length - 1, (sceneIdx < 0 ? 0 : sceneIdx) + 1)];
                        if (next) setSelectedDate(next.date);
                      }}
                    >
                      <ChevronLeft aria-hidden width={14} />
                    </button>
                    <select aria-label="Quick satellite pass selector" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)}>
                      {scenes.map((sc) => (
                        <option key={`hud-${sc.id}`} value={sc.date}>
                          {sc.date}
                          {sc.cloudPct !== null ? ` · ${fmt(ui.layers.cloud, { pct: Math.round(sc.cloudPct) })}` : ` · ${ui.layers.radar}`}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="map-rail-btn"
                      disabled={sceneIdx <= 0}
                      aria-label="Newer satellite pass"
                      onClick={() => {
                        const prev = scenes[Math.max(0, sceneIdx - 1)];
                        if (prev) setSelectedDate(prev.date);
                      }}
                    >
                      <ChevronRight aria-hidden width={14} />
                    </button>
                  </div>
                )}

                {drawMode === "idle" && activeRing.length < 3 ? (
                  <div className="map-actions" role="toolbar" aria-label={ui.draw.toolbar}>
                    <button type="button" className="map-action" data-primary onClick={() => startDraw("polygon")}>
                      <PenTool aria-hidden width={16} /> {ui.fields.draw}
                    </button>
                    <button type="button" className="map-action" onClick={() => {
                      setThreeD(false);
                      mapRef.current?.jumpTo({ pitch: 0, bearing: 0 });
                      setTilted(false);
                      setToolMode("measure");
                    }}>
                      <Ruler aria-hidden width={16} /> {ui.draw.measure}
                    </button>
                  </div>
                ) : (
                  <div className="map-draw-float" data-placing={placing || undefined} role="toolbar" aria-label={ui.draw.toolbar}>
                    <p className="map-draw-text" aria-live="polite">
                      {drawMode === "measure"
                        ? measurePts.length >= 2
                          ? fmt(ui.draw.distance, { m: Math.round(distMeasureM) })
                          : ui.draw.measureHint
                        : activeValidation.areaSqm > 0 && activeRing.length >= 3
                          ? `${fmt(ui.fields.area, acresAndCents(activeValidation.areaAcres))} (${activeValidation.areaHectares.toFixed(2)} ha) · ${Math.round(activeValidation.perimeterM)} m`
                          : drawMode === "rectangle"
                            ? ui.draw.boxHint
                            : ui.draw.cornerHint}
                    </p>
                    {shaped && activeValidation.areaAcres > LARGE_FIELD_ACRES && <p className="card-warn">{ui.fields.tooBig}</p>}
                    {shaped && !activeValidation.valid && <p className="card-warn">{activeValidation.reason}</p>}
                    <div className="map-draw-row">
                      {placing && (
                        <button type="button" className="btn btn-quiet btn-sm" onClick={() => startDraw(drawMode === "polygon" ? "rectangle" : "polygon")}>
                          {drawMode === "polygon" ? <Square aria-hidden width={13} /> : <PenTool aria-hidden width={13} />}
                          {drawMode === "polygon" ? ui.draw.box : ui.draw.corners}
                        </button>
                      )}
                      {shaped && (
                        <>
                      <button type="button" className="map-rail-btn" disabled={undoStack.length <= 1} onClick={undoDraw} aria-label="Undo drawing step" title="Undo step">
                        <Undo2 aria-hidden />
                          </button>
                          <button type="button" className="map-rail-btn" disabled={redoStack.length === 0} onClick={redoDraw} aria-label="Redo drawing step" title="Redo step">
                        <Redo2 aria-hidden />
                          </button>
                        </>
                      )}
                      {shaped && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setSaveError(null);
                            setSaveDialogOpen(true);
                          }}
                        >
                          <Save aria-hidden width={13} /> {editingField ? "Save Update" : "Save Field"}
                        </button>
                      )}
                      <button type="button" className="btn btn-quiet btn-sm" onClick={clearDrawing} aria-label="Cancel drawing">
                        <Trash2 aria-hidden width={13} /> {ui.fields.cancel}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Legend for the active satellite layer */}
              {activeLayerMeta && overlayFailed === (selectedDate || "any") && (
                <p className="map-hud-legend card-warn" role="status">{ui.layers.failed}</p>
              )}
              {activeLayerMeta?.legend && overlayFailed !== (selectedDate || "any") && (
                <div className="map-hud-legend">
                  <div className="map-hud-title">{activeLayerMeta.label}</div>
                  <div className="legend">
                    {activeLayerMeta.legend.map((lg) => (
                      <span key={lg.label}>
                        <i className="sw" style={{ background: lg.color }} />
                        {lg.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="surface surface-pad">
              <Notice tone="info" title={d.maps.fallback}>
                WebGL is disabled or unavailable on this browser; 2D summary & live weather/groundwater/air/soil panels remain fully operational.
              </Notice>
              <div style={{ marginTop: 12, padding: 14, background: "var(--canvas)", borderRadius: 6 }}>
                <p className="label">Active Coordinate Focus</p>
                <p className="num">
                  {centerLonLat[1].toFixed(5)}° N, {centerLonLat[0].toFixed(5)}° E · Base Style: {baseStyle}
                </p>
                {selectedField && (
                  <p className="meta">
                    Selected Field: <b>{selectedField.name}</b> ({selectedField.areaAcres.toFixed(2)} ac / {selectedField.areaHectares.toFixed(2)} ha)
                  </p>
                )}
              </div>
            </div>
          )}

          {vectorMessage && <p className="meta" style={{ margin: 0 }}>{vectorMessage}</p>}

          {compareEnabled && activeSatLayer && satOverlayBbox && selectedDate && compareDate && (
            <div className="surface surface-pad">
              <p className="label" style={{ margin: "0 0 8px" }}>
                Satellite Observation Comparison · {activeLayerMeta?.label}
              </p>
              <div className="grid-2">
                {[
                  { tag: "Pass A", date: selectedDate },
                  { tag: "Pass B", date: compareDate },
                ].map((item) => (
                  <div key={`${item.tag}-${item.date}`} className="surface surface-pad">
                    <p className="label" style={{ margin: "0 0 6px" }}>
                      {item.tag}: {item.date}
                    </p>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/maps/satellite/render?bbox=${satOverlayBbox.join(",")}&date=${item.date}&index=${SAT_LAYER_TO_INDEX[activeSatLayer]}`}
                      alt={`${activeLayerMeta?.label} observation on ${item.date}`}
                      style={{ width: "100%", borderRadius: 6, border: "1px solid var(--border)" }}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right 4-Tab Collapsible Inspector Drawer */}
        {inspectorOpen && (
          <aside className="map-inspector surface surface-pad" aria-label={ui.panel}>
            <button type="button" className="map-panel-close" onClick={() => setInspectorOpen(false)} aria-label={ui.hide} title={ui.hide}>
              <PanelRightClose aria-hidden width={16} />
            </button>
            <SpotCard tempC={weatherData?.current.tempC ?? null} spot={spot} elevationM={pointElevation} gpsAccuracyM={gpsPoint && gpsPoint.lon === spot[0] && gpsPoint.lat === spot[1] ? gpsPoint.accuracyM : null} />
            <div className="map-panel-tabs" role="tablist" aria-label="Workspace Panels">
              {(
                [
                  ["weather", ui.tabs.weather],
                  ["land", ui.tabs.land],
                  ["fields", ui.tabs.fields],
                ] as [InspectorTab, string][]
              ).map(([tid, label]) => (
                <button
                  key={tid}
                  type="button"
                  role="tab"
                  className="map-tab"
                  aria-selected={activeTab === tid}
                  onClick={() => setActiveTab(tid)}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeTab === "fields" && (
              <FieldManagerPanel
                account={account}
                authBusy={authBusy}
                authError={authError}
                onDemoLogin={handleDemoLogin}
                onCredentialsLogin={handleCredentialsLogin}
                onRegister={handleRegister}
                onLogout={handleLogout}
                onToggleLocationConsent={async (granted) => {
                  const res = await localJson<{ account: SessionAccount }>("/api/auth/session", {
                    method: "PATCH",
                    body: JSON.stringify({ consentLocation: granted }),
                  });
                  if (res.ok && res.data) setAccount(res.data.account);
                }}
                farms={farms}
                fields={fields}
                selectedFieldId={selectedFieldId}
                onSelectField={focusSavedField}
                onStartDrawPolygon={() => startDraw("polygon")}
                onEditGeometry={(f) => {
                  setEditingField(f);
                  focusSavedField(f);
                  setToolMode("edit", f.ring);
                }}
                onEditMetadata={(f) => {
                  setEditingField(f);
                  setActiveRing(f.ring);
                  setSaveError(null);
                  setSaveDialogOpen(true);
                }}
                onSetDefault={async (f) => {
                  await localJson(`/api/farms/fields/${f.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ isDefault: true }),
                  });
                  await refreshSessionAndFields();
                }}
                onDeleteField={async (f) => {
                  const res = await localJson(`/api/farms/fields/${f.id}`, { method: "DELETE" });
                  if (res.ok) {
                    if (selectedFieldId === f.id) setSelectedFieldId(null);
                    await refreshSessionAndFields();
                  }
                }}
                fieldStats={fieldStats}
                statsLoading={statsLoading}
              />
            )}

            {(activeTab === "weather" || activeTab === "land") && (
              <EnvironmentInspectorPanel
                section={activeTab}
                landSubTab={landSubTab}
                onLandSubTab={setLandSubTab}
                weather={weatherData}
                weatherLoading={weatherLoading}
                groundwater={groundwaterData}
                selectedGwCode={selectedGwCode}
                onSelectGw={(s) => {
                  setSelectedGwCode(s.stationCode);
                  mapRef.current?.easeTo({ center: [s.lon, s.lat], zoom: 12, duration });
                }}
                gwLoading={gwLoading}
                airQuality={airQualityData}
                selectedAqId={selectedAqId}
                onSelectAq={(s) => {
                  setSelectedAqId(s.id);
                  mapRef.current?.easeTo({ center: [s.lon, s.lat], zoom: 12, duration });
                }}
                aqLoading={aqLoading}
                soil={soilData}
                soilLoading={soilLoading}
              />
            )}
          </aside>
        )}
      </div>

      <FieldSaveDialog
        key={editingField?.id ?? (saveDialogOpen ? "new-open" : "closed")}
        open={saveDialogOpen}
        onOpenChange={(o) => {
          setSaveDialogOpen(o);
          if (!o) setSaveError(null);
        }}
        validation={activeValidation}
        farms={farms}
        editingField={editingField}
        busy={saveBusy}
        error={saveError}
        authenticated={Boolean(account)}
        onQuickSignIn={() => handleDemoLogin("primary")}
        onSubmit={handleFieldSubmit}
      />

    </div>
  );
}
