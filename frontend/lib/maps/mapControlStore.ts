"use client";
import { create } from "zustand";
import type {
  AirQualityStation,
  BaseStyleId,
  DrawToolMode,
  GroundwaterStation,
  MapLayerId,
  PlanetStatus,
  SatelliteProviderId,
  SatelliteSceneSummary,
  SavedField,
  SearchPlaceResult,
  SoilProfile,
} from "./types";

export interface LiveMapTelemetry {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  baseStyle: BaseStyleId;
  activeLayers: MapLayerId[];
  layerOpacities: Partial<Record<MapLayerId, number>>;
  satelliteProvider: SatelliteProviderId;
  activeScene: SatelliteSceneSummary | null;
  selectedField: SavedField | null;
  nearestGroundwater: GroundwaterStation | null;
  nearestAirQuality: AirQualityStation | null;
  soil: SoilProfile | null;
  planetStatus: PlanetStatus | null;
  lastActionNote: string | null;
}

export interface MapCommandRequest {
  id: number;
  searchQuery?: string;
  focusCoords?: [number, number, number?];
  focusFieldQuery?: string;
  baseStyle?: BaseStyleId;
  enableLayers?: MapLayerId[];
  disableLayers?: MapLayerId[];
  resetLayers?: boolean;
  layerOpacity?: { layer: MapLayerId; opacity: number };
  satelliteProvider?: SatelliteProviderId;
  satelliteDate?: string;
  compareDates?: boolean;
  threeD?: boolean;
  triggerLocate?: boolean;
  drawMode?: DrawToolMode;
  fitSavedFields?: boolean;
}

interface MapControlState {
  telemetry: LiveMapTelemetry;
  pendingCommands: MapCommandRequest[];
  lastSearchResult: SearchPlaceResult | null;
  setTelemetry: (patch: Partial<LiveMapTelemetry>) => void;
  setLastSearchResult: (r: SearchPlaceResult | null) => void;
  enqueueCommand: (cmd: Omit<MapCommandRequest, "id">) => void;
  shiftCommand: (id: number) => void;
}

let seq = 1;

export const useMapControl = create<MapControlState>((set) => ({
  telemetry: {
    center: [80.62, 16.49],
    zoom: 11,
    pitch: 0,
    bearing: 0,
    baseStyle: "standard",
    activeLayers: ["admin_boundaries", "my_fields"],
    layerOpacities: {},
    satelliteProvider: "auto",
    activeScene: null,
    selectedField: null,
    nearestGroundwater: null,
    nearestAirQuality: null,
    soil: null,
    planetStatus: null,
    lastActionNote: null,
  },
  pendingCommands: [],
  lastSearchResult: null,
  setTelemetry: (patch) => set((s) => ({ telemetry: { ...s.telemetry, ...patch } })),
  setLastSearchResult: (lastSearchResult) => set({ lastSearchResult }),
  enqueueCommand: (cmd) =>
    set((s) => ({
      pendingCommands: [...s.pendingCommands, { ...cmd, id: seq++ }],
    })),
  shiftCommand: (id) =>
    set((s) => ({
      pendingCommands: s.pendingCommands.filter((c) => c.id !== id),
    })),
}));
