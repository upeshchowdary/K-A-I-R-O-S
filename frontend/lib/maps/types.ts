export type BaseStyleId = "standard" | "satellite" | "hybrid" | "terrain" | "light" | "dark";

export type MapLayerId =
  | "my_farms"
  | "my_fields"
  | "agricultural_land"
  | "crop_classifications"
  | "sat_true_colour"
  | "sat_false_colour"
  | "sat_ndvi"
  | "sat_evi"
  | "sat_ndmi"
  | "sat_ndre"
  | "sat_savi"
  | "sat_radar"
  | "sat_cloud"
  | "sat_change"
  | "groundwater"
  | "surface_water"
  | "irrigation_canals"
  | "soil_moisture"
  | "air_quality"
  | "weather_rain"
  | "weather_temp"
  | "weather_wind"
  | "soil_properties"
  | "elevation"
  | "slope"
  | "terrain_3d"
  | "canopy_height"
  | "buildings"
  | "admin_boundaries"
  | "roads_water";

export type SatelliteProviderId = "auto" | "earthengine" | "planet" | "sentinel2" | "sentinel1" | "landsat" | "esri";

export type DrawToolMode = "select" | "polygon" | "rectangle" | "edit" | "measure" | "idle";

export type GeoRing = [number, number][];

export interface SavedFarm {
  id: string;
  name: string;
  stateName: string | null;
  districtName: string | null;
  defaultFieldId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavedField {
  id: string;
  farmId: string;
  farmName: string;
  name: string;
  crop: string | null;
  variety: string | null;
  plantingDate: string | null;
  notes: string | null;
  ring: GeoRing;
  centroid: [number, number];
  bbox: [number, number, number, number];
  areaSqm: number;
  areaHectares: number;
  areaAcres: number;
  perimeterM: number;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SessionAccount {
  id: string;
  email: string;
  name: string;
  tenantId: string;
  consentLocation: boolean;
  consentAnalytics: boolean;
  expiresAt: string;
}

export interface SearchPlaceResult {
  id: string;
  kind: "saved_field" | "saved_farm" | "district" | "state" | "place" | "coordinates";
  label: string;
  subtitle: string;
  center: [number, number];
  bbox?: [number, number, number, number];
  geojson?: {
    type: "Polygon" | "MultiPolygon" | "Point" | "LineString";
    coordinates: unknown;
  } | null;
  fieldId?: string;
  source: string;
  inAgriculturalCoverage: boolean;
}

/** What /api/maps/weather says about one place. */
export interface PlaceWeather {
  elevationM: number | null;
  current: { time: string; tempC: number | null; humidityPct: number | null; precipitationMm: number | null; windKmh: number | null; windDirDeg: number | null; windGustKmh: number | null };
}

export interface GroundwaterStation {
  stationCode: string;
  stationName: string;
  agencyName: string;
  state: string;
  district: string;
  lat: number;
  lon: number;
  latestDepthM: number | null;
  latestDate: string | null;
  trend: "rising" | "falling" | "stable" | "unknown";
  seasonalDeltaM: number | null;
  distanceKm: number | null;
  classification: string | null;
  history: { date: string; depthM: number }[];
}

export interface AirQualityStation {
  id: number;
  name: string;
  locality: string | null;
  country: string;
  provider: string;
  lat: number;
  lon: number;
  distanceKm: number | null;
  lastUpdated: string | null;
  naqi: number | null;
  naqiCategory: string | null;
  measurements: {
    parameter: string;
    value: number;
    unit: string;
    lastUpdated: string;
  }[];
}

export interface SatelliteSceneSummary {
  id: string;
  provider: "planet" | "sentinel2" | "sentinel1" | "landsat" | "nasa_gibs";
  productLabel: string;
  itemType: string;
  date: string;
  acquiredAt: string;
  cloudPct: number | null;
  resolutionM: number;
  availableBands: string[];
  supportedIndices: ("true_colour" | "false_colour" | "ndvi" | "evi" | "ndmi" | "ndre" | "savi" | "radar" | "cloud")[];
  previewUrl: string | null;
  attribution: string;
  licence: string;
  dataKind: "satellite_scene" | "model_estimate";
}

export interface PlanetStatus {
  configured: boolean;
  authenticated: boolean;
  status: "NOT_CONFIGURED" | "ACTIVE" | "UNAUTHORIZED" | "ERROR";
  subscriptions: {
    id: string;
    planName: string;
    state: string;
    itemTypes: string[];
    activeFrom: string | null;
    activeTo: string | null;
  }[];
  accessibleProducts: {
    id: string;
    label: string;
    resolutionM: number;
    permitted: boolean;
    reason: string;
    supportedIndices: string[];
  }[];
  quotaInfo: string;
  licenceNotes: string;
  error?: string;
}

export interface SoilProfile {
  lon: number;
  lat: number;
  resolutionM: number;
  source: string;
  licence: string;
  depthLabel: string;
  organicCarbonGKg: number | null;
  phWater: number | null;
  sandPct: number | null;
  siltPct: number | null;
  clayPct: number | null;
  textureClass: string | null;
  bulkDensityKgDm3: number | null;
  cecCmolKg: number | null;
  uncertaintyNote: string;
  soilMoistureSurfaceM3M3: number | null;
  soilMoistureRootM3M3: number | null;
  disclaimer: string;
}
