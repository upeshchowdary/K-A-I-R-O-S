import type { StyleSpecification } from "maplibre-gl";
import type { BaseStyleId } from "./types";

export interface BaseStyleMeta {
  id: BaseStyleId;
  label: string;
  shortLabel: string;
  swatch: string;
  description: string;
  attribution: string;
  licence: string;
}

export const BASE_STYLES: BaseStyleMeta[] = [
  {
    id: "standard",
    label: "Standard Map",
    shortLabel: "Standard",
    swatch: "linear-gradient(135deg, #f3f1e8 0%, #dce7d3 55%, #b6d6e6 100%)",
    description: "Roads, administrative boundaries, rivers, villages & place labels.",
    attribution: "Esri, HERE, Garmin, © OpenStreetMap contributors, GIS user community",
    licence: "Esri Master Licence (Attribution Required)",
  },
  {
    id: "satellite",
    label: "Satellite Imagery",
    shortLabel: "Satellite",
    swatch: "linear-gradient(135deg, #1b3822 0%, #2f5732 60%, #14364a 100%)",
    description: "High-resolution global satellite basemap + Copernicus/Planet overlays when selected.",
    attribution: "Esri, Maxar, Earthstar Geographics, USDA, USGS",
    licence: "Esri Master Licence (Attribution Required)",
  },
  {
    id: "hybrid",
    label: "Hybrid (Satellite + Labels)",
    shortLabel: "Hybrid",
    swatch: "linear-gradient(135deg, #1e3d26 0%, #37613d 60%, #d9c88a 100%)",
    description: "Global satellite imagery with roads, district borders, and place labels overlaid.",
    attribution: "Esri, Maxar, Earthstar Geographics, HERE, Garmin, © OSM contributors",
    licence: "Esri Master Licence (Attribution Required)",
  },
  {
    id: "terrain",
    label: "Terrain & Relief",
    shortLabel: "Terrain",
    swatch: "linear-gradient(135deg, #e3dec9 0%, #9ab48c 55%, #6d7f63 100%)",
    description: "Topographic elevation shading, contours, terrain relief, and waterways.",
    attribution: "Esri, USGS, NOAA · Mapzen/AWS Terrarium DEM",
    licence: "Esri Master Licence + Open Elevation Tiles",
  },
  {
    id: "light",
    label: "Light Minimal",
    shortLabel: "Light",
    swatch: "linear-gradient(135deg, #f5f5f4 0%, #e5e7eb 60%, #d1d5db 100%)",
    description: "Low-contrast grey canvas for clear crop, groundwater, and environmental overlays.",
    attribution: "Esri, HERE, Garmin, © OpenStreetMap contributors",
    licence: "Esri Master Licence",
  },
  {
    id: "dark",
    label: "Dark Contrast",
    shortLabel: "Dark",
    swatch: "linear-gradient(135deg, #1e293b 0%, #0f172a 65%, #334155 100%)",
    description: "Dark canvas suited for high-contrast spectral and sensor overlays.",
    attribution: "Esri, HERE, Garmin, © OpenStreetMap contributors",
    licence: "Esri Master Licence",
  },
];

export const TERRARIUM_SOURCE = {
  type: "raster-dem" as const,
  tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
  tileSize: 256,
  encoding: "terrarium" as const,
  minzoom: 0,
  maxzoom: 15,
};

export function buildMapLibreStyle(styleId: BaseStyleId, showHillshade = true): StyleSpecification {
  const sources: StyleSpecification["sources"] = {
    dem: TERRARIUM_SOURCE,
  };
  const layers: StyleSpecification["layers"] = [];

  if (styleId === "standard") {
    sources.esriStreet = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 17,
      attribution: "Tiles © Esri",
    };
    layers.push({ id: "base-standard", type: "raster", source: "esriStreet" });
  } else if (styleId === "satellite") {
    sources.esri = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Tiles © Esri — World Imagery",
    };
    layers.push({ id: "base-satellite", type: "raster", source: "esri" });
  } else if (styleId === "hybrid") {
    sources.esri = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
    };
    sources.esriTransport = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 17,
    };
    sources.esriLabels = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 16,
    };
    layers.push({ id: "base-satellite", type: "raster", source: "esri" });
    layers.push({ id: "base-transport", type: "raster", source: "esriTransport", paint: { "raster-opacity": 0.45 } });
    layers.push({ id: "base-labels", type: "raster", source: "esriLabels" });
  } else if (styleId === "terrain") {
    sources.esriTopo = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 16,
    };
    layers.push({ id: "base-topo", type: "raster", source: "esriTopo" });
  } else if (styleId === "light") {
    sources.esriLight = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 16,
    };
    sources.esriLightRef = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 16,
    };
    layers.push({ id: "base-light", type: "raster", source: "esriLight" });
    if (showHillshade) {
      layers.push({
        id: "terrain-hillshade",
        type: "hillshade",
        source: "dem",
        paint: { "hillshade-exaggeration": 0.14 },
      });
    }
    layers.push({ id: "base-light-ref", type: "raster", source: "esriLightRef" });
  } else {
    sources.esriDark = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 16,
    };
    sources.esriDarkRef = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 16,
    };
    layers.push({ id: "base-dark", type: "raster", source: "esriDark" });
    layers.push({ id: "base-dark-ref", type: "raster", source: "esriDarkRef" });
  }

  if (showHillshade && (styleId === "terrain" || styleId === "standard")) {
    layers.push({
      id: "terrain-hillshade",
      type: "hillshade",
      source: "dem",
      paint: {
        "hillshade-exaggeration": styleId === "terrain" ? 0.42 : 0.12,
      },
    });
  }

  return {
    version: 8,
    sources,
    layers,
  };
}
