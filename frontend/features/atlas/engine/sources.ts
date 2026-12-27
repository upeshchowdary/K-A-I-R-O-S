/**
 * Every outside source the Atlas draws from, in one place, with what it is and who to credit.
 * The browser fetches these directly (they are listed in the CSP in next.config.ts); nothing else is fetched
 * from the client except our own /api routes.
 */

/**
 * Esri World Imagery: the sharpest free global imagery. Over the Krishna delta it is Vantor (Maxar) "Vivid Mosaic
 * Metro", 0.34 m per pixel, captured 18 Apr 2026, real detail to zoom 19 (checked 2026-12-21; beyond 19 Esri
 * serves a "no data" placeholder). Most villages have no zoom 19 at all: `blankTile=false` makes Esri answer 404 there
 * instead of a grey "Map data not yet available" picture, and the map enlarges zoom 18. The capture date and resolution for the view come from /api/maps/imagery.
 */
export const IMAGERY = {
  // the same photographs on two addresses: a browser fetches six at a time from each
  tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false", "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false"],
  maxzoom: 19,
  attribution: "Imagery © Esri, Vantor (Maxar), Earthstar Geographics",
} as const;

/** Every layer that shows the photograph, from the coarse one that is there at once to the closest one. */
export const PHOTO_LAYERS = ["sat-far", "sat-imagery", "sat-near"] as const;

/**
 * MapLibre picks a raster's zoom from CSS pixels, so on a 1.5× or 2× screen every picture is stretched. Telling it the
 * tiles are smaller by the same measure gives one image pixel per screen pixel, and not a piece more than that needs.
 */
export function imageryTileSize(): number {
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  return Math.round(256 / Math.min(2, Math.max(1, dpr)));
}

/** OpenFreeMap: OpenMapTiles-schema vector tiles of OpenStreetMap, free, no key, weekly builds. */
export const VECTOR = {
  url: "https://tiles.openfreemap.org/planet",
  attribution: '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
} as const;

/** One font per stack: OpenFreeMap serves single fonts only (a comma stack returns 404). */
export const FONT = {
  regular: ["Noto Sans Regular"],
  bold: ["Noto Sans Bold"],
  italic: ["Noto Sans Italic"],
} as const;

/**
 * Elevation. Mapterhorn builds terrarium tiles from Copernicus GLO-30 (30 m, 2011–2015 TanDEM-X), which has far
 * fewer voids over the Krishna delta than the SRTM-based AWS tiles. AWS stays as the fallback if Mapterhorn fails.
 */
export const DEM_PRIMARY = {
  type: "raster-dem" as const,
  tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"],
  tileSize: 512,
  encoding: "terrarium" as const,
  minzoom: 0,
  maxzoom: 12,
  attribution: '<a href="https://mapterhorn.com/attribution" target="_blank" rel="noreferrer">© Mapterhorn</a> · Copernicus DEM GLO-30',
};

export const DEM_FALLBACK = {
  type: "raster-dem" as const,
  tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
  tileSize: 256,
  encoding: "terrarium" as const,
  minzoom: 0,
  maxzoom: 14,
  attribution: "Elevation: Mapzen Terrain Tiles on AWS Open Data; SRTM terrain data courtesy of the U.S. Geological Survey",
};

/** English first (the deferred Telugu/Hindi pass will add a script-aware stack); then the romanised name, then local. */
export const NAME = ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name:latin"], ["get", "name"]] as const;

export const DEFAULT_CENTER: [number, number] = [80.62, 16.46];
export const DEFAULT_ZOOM = 11;
