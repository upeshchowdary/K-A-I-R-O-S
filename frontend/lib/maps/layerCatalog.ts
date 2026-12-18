import type { MapLayerId } from "./types";

export type LayerCategory =
  | "boundaries"
  | "farm"
  | "satellite"
  | "water"
  | "environment";

export interface LayerDefinition {
  id: MapLayerId;
  category: LayerCategory;
  label: string;
  help: string;
  source: string;
  licence: string;
  resolution: string;
  defaultOpacity: number;
  legend?: { color: string; label: string }[];
  exclusiveGroup?: "satellite_raster";
}

export const LAYER_CATEGORIES: { id: LayerCategory; label: string }[] = [
  { id: "boundaries", label: "Boundaries & Place Labels" },
  { id: "farm", label: "My Farms & Landuse" },
  { id: "satellite", label: "Satellite Crop Health" },
  { id: "water", label: "Water & Irrigation" },
  { id: "environment", label: "Soil, Air Quality & 3D" },
];

export const LAYER_CATALOG: LayerDefinition[] = [
  {
    id: "admin_boundaries",
    category: "boundaries",
    label: "District borders",
    help: "Current Andhra Pradesh district outlines.",
    source: "OpenStreetMap",
    licence: "CC BY 4.0 / ODbL",
    resolution: "Administrative polygons",
    defaultOpacity: 0.85,
    legend: [
      { color: "#0b4f2f", label: "Selected district / area boundary" },
      { color: "#3d5a47", label: "District & state outlines" },
    ],
  },
  {
    id: "my_fields",
    category: "farm",
    label: "My fields",
    help: "The boundaries you have saved.",
    source: "Your drawings",
    licence: "Private / Tenant-isolated",
    resolution: "Exact parcel vertices",
    defaultOpacity: 0.9,
    legend: [
      { color: "#f59e0b", label: "Active selected field" },
      { color: "#15803d", label: "Saved field" },
    ],
  },
  {
    id: "agricultural_land",
    category: "farm",
    label: "Farmland",
    help: "Farmland mapped on OpenStreetMap. It does not show ownership.",
    source: "OpenStreetMap",
    licence: "ODbL 1.0",
    resolution: "Vector polygons",
    defaultOpacity: 0.55,
    legend: [{ color: "#65a30d", label: "Public OSM farmland / orchard" }],
  },
  {
    id: "sat_true_colour",
    category: "satellite",
    label: "Natural colour",
    help: "What the satellite saw on the chosen date.",
    source: "Copernicus Sentinel-2 L2A / Planet",
    licence: "Copernicus Open / Planet Subscription",
    resolution: "10 m (S2) · 3 m (Planet)",
    defaultOpacity: 0.92,
    exclusiveGroup: "satellite_raster",
  },
  {
    id: "sat_false_colour",
    category: "satellite",
    label: "Chlorophyll Infrared (NIR)",
    help: "Near-infrared false colour emphasizing healthy crop biomass in deep red.",
    source: "Copernicus Sentinel-2 L2A (B8-B4-B3)",
    licence: "Copernicus Open Access",
    resolution: "10 m",
    defaultOpacity: 0.9,
    exclusiveGroup: "satellite_raster",
  },
  {
    id: "sat_ndvi",
    category: "satellite",
    label: "Crop greenness (NDVI)",
    help: "Greener means more leaf cover. It is not a diagnosis.",
    source: "Copernicus Sentinel-2 L2A",
    licence: "Copernicus Open Access",
    resolution: "10 m",
    defaultOpacity: 0.85,
    exclusiveGroup: "satellite_raster",
    legend: [
      { color: "#c4aa84", label: "< 0.15 Bare soil" },
      { color: "#d6cd78", label: "0.15–0.30 Emergence" },
      { color: "#8ec466", label: "0.30–0.50 Moderate" },
      { color: "#409a4a", label: "0.50–0.70 Dense" },
      { color: "#126630", label: ">= 0.70 Peak vigour" },
      { color: "#b4b9b4", label: "Cloud masked" },
    ],
  },
  {
    id: "sat_evi",
    category: "satellite",
    label: "Dense Canopy Vigour (EVI)",
    help: "Reduces soil glare & haze over dense paddy, maize, or sugarcane canopies.",
    source: "Copernicus Sentinel-2 L2A",
    licence: "Copernicus Open Access",
    resolution: "10 m",
    defaultOpacity: 0.85,
    exclusiveGroup: "satellite_raster",
  },
  {
    id: "sat_ndmi",
    category: "satellite",
    label: "Crop moisture (NDMI)",
    help: "Water in leaves and canopy. It is not soil moisture.",
    source: "Copernicus Sentinel-2 L2A (B8/B11)",
    licence: "Copernicus Open Access",
    resolution: "10–20 m",
    defaultOpacity: 0.85,
    exclusiveGroup: "satellite_raster",
    legend: [
      { color: "#c6885c", label: "< 0 Dry stress risk" },
      { color: "#dac27e", label: "0–0.15 Low moisture" },
      { color: "#7cbabc", label: "0.15–0.30 Adequate" },
      { color: "#16729e", label: ">= 0.30 High canopy water" },
    ],
  },
  {
    id: "sat_ndre",
    category: "satellite",
    label: "Leaf Chlorophyll (NDRE)",
    help: "Sentinel-2 Red-Edge (B8A/B05) sensitive to mid-season chlorophyll variation.",
    source: "Copernicus Sentinel-2 L2A",
    licence: "Copernicus Open Access",
    resolution: "20 m",
    defaultOpacity: 0.85,
    exclusiveGroup: "satellite_raster",
  },
  {
    id: "sat_savi",
    category: "satellite",
    label: "Early Emergence (SAVI)",
    help: "Soil-adjusted vegetation index ideal during early sowing & sparse canopy.",
    source: "Copernicus Sentinel-2 L2A",
    licence: "Copernicus Open Access",
    resolution: "10 m",
    defaultOpacity: 0.85,
    exclusiveGroup: "satellite_raster",
  },
  {
    id: "sat_radar",
    category: "satellite",
    label: "Radar, sees through cloud",
    help: "Sentinel-1 radar for cloudy monsoon weeks.",
    source: "Copernicus Sentinel-1 GRD",
    licence: "Copernicus Open Access",
    resolution: "10 m",
    defaultOpacity: 0.85,
    exclusiveGroup: "satellite_raster",
  },
  {
    id: "sat_cloud",
    category: "satellite",
    label: "Cloud & Shadow Mask",
    help: "Visualizes Sentinel-2 Scene Classification invalid/cloud pixels.",
    source: "Copernicus Sentinel-2 L2A SCL",
    licence: "Copernicus Open Access",
    resolution: "20 m",
    defaultOpacity: 0.75,
    exclusiveGroup: "satellite_raster",
  },
  {
    id: "groundwater",
    category: "water",
    label: "Groundwater wells",
    help: "Government observation wells and their water depth.",
    source: "CGWB / India-WRIS",
    licence: "Government of India Open Water Data",
    resolution: "Monitoring wells",
    defaultOpacity: 1,
    legend: [
      { color: "#0284c7", label: "Shallow (< 5 m bgl)" },
      { color: "#2563eb", label: "Moderate (5–15 m bgl)" },
      { color: "#7c3aed", label: "Deep (> 15 m bgl)" },
    ],
  },
  {
    id: "irrigation_canals",
    category: "water",
    label: "Canals, rivers and tanks",
    help: "Waterways mapped near this area.",
    source: "OpenStreetMap",
    licence: "ODbL 1.0",
    resolution: "Vector lines & water bodies",
    defaultOpacity: 0.85,
    legend: [{ color: "#0284c7", label: "River / canal / reservoir" }],
  },
  {
    id: "air_quality",
    category: "environment",
    label: "Air monitors",
    help: "Government air quality stations.",
    source: "OpenAQ v3 + Open-Meteo Copernicus CAMS",
    licence: "CC BY 4.0 / CAMS Open",
    resolution: "Point stations + 0.4° model",
    defaultOpacity: 1,
    legend: [
      { color: "#16a34a", label: "Good (0–50)" },
      { color: "#84cc16", label: "Satisfactory (51–100)" },
      { color: "#eab308", label: "Moderate (101–200)" },
      { color: "#f97316", label: "Poor (> 200)" },
    ],
  },
  {
    id: "terrain_3d",
    category: "environment",
    label: "3D Terrain Elevation",
    help: "Real digital elevation model (Terrarium DEM) with tilt & exaggeration controls.",
    source: "AWS Open Data / Mapzen Terrarium DEM",
    licence: "Open Elevation Tiles",
    resolution: "~30 m",
    defaultOpacity: 1,
  },
];
