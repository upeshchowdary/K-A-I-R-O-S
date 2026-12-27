import type {
  ExpressionSpecification,
  LayerSpecification,
  Map as MLMap,
  SkySpecification,
  StyleSpecification,
} from "maplibre-gl";
import { DEM_PRIMARY, FONT, IMAGERY, NAME, PHOTO_LAYERS, VECTOR, imageryTileSize } from "./sources";

/**
 * The Atlas keeps ONE style for its whole life. The satellite and the road map are both in it and a view change
 * only flips layer visibility, so overlays, drawings and the camera never reset (the old page called setStyle,
 * which tore everything down and rebuilt it on every switch).
 *
 * Stack, bottom to top:
 *   background → imagery (sat) | land, water, roads (map) → hill-shade (map)
 *   → ANCHOR.raster  (Earth Engine / Sentinel rasters slot in here: above the ground, below roads and names)
 *   → roads over imagery (sat)
 *   → ANCHOR.shapes  (districts, fields, search outline, location accuracy)
 *   → 3D buildings → names (roads, water, places)
 *   → ANCHOR.points  (stations, pins)
 */

export type AtlasView = "satellite" | "map";
type Group = "sat" | "map" | "both";

export const ANCHOR = { raster: "atlas-anchor-raster", shapes: "atlas-anchor-shapes", points: "atlas-anchor-points" } as const;

const INK = "#1d211e";
const MUTED = "#5f6660";
const WATER = "#a9cde6";
const WATER_LINE = "#7fb3d8";
const WATER_TEXT = "#2a6896";
const LAND = "#f5f4f0";

const name = NAME as unknown as ExpressionSpecification;
const z = (stops: [number, number][]): ExpressionSpecification =>
  ["interpolate", ["exponential", 1.5], ["zoom"], ...stops.flat()] as ExpressionSpecification;

function g<T extends LayerSpecification>(group: Group, layer: T): T {
  return { ...layer, metadata: { "atlas:group": group } };
}

function anchor(id: string): LayerSpecification {
  // an invisible layer that only marks a position in the stack for overlays added later
  return { id, type: "background", layout: { visibility: "none" }, paint: { "background-opacity": 0 } };
}

const roadClass = (...classes: string[]): ExpressionSpecification =>
  ["match", ["get", "class"], classes, true, false] as ExpressionSpecification;

/** Road widths in pixels by zoom; the casing adds 2 px. Values read close to real carriageway widths from z15. */
const ROADS: { id: string; classes: string[]; min: number; width: [number, number][]; fill: string; casing: string }[] = [
  { id: "minor", classes: ["minor", "service", "track"], min: 12.5, width: [[12.5, 0.6], [15, 3], [18, 14]], fill: "#ffffff", casing: "#dedcd4" },
  { id: "tertiary", classes: ["tertiary"], min: 10, width: [[10, 0.7], [13, 2.2], [16, 7], [18, 18]], fill: "#ffffff", casing: "#d6d3c9" },
  { id: "secondary", classes: ["secondary"], min: 8, width: [[8, 0.7], [12, 2.6], [16, 9], [18, 22]], fill: "#ffffff", casing: "#cfcbbf" },
  { id: "primary", classes: ["primary"], min: 6, width: [[6, 0.7], [10, 2.2], [14, 6], [18, 26]], fill: "#fdf7e7", casing: "#d9c99b" },
  { id: "major", classes: ["trunk", "motorway"], min: 5, width: [[5, 0.8], [10, 2.8], [14, 7.5], [18, 30]], fill: "#fbeecb", casing: "#cfb06a" },
];

function mapLayers(): LayerSpecification[] {
  const L: LayerSpecification[] = [];
  L.push(
    g("map", { id: "map-farmland", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", ["get", "class"], "farmland"], paint: { "fill-color": "#eef2e4", "fill-opacity": z([[8, 0.5], [12, 1]]) } }),
    g("map", { id: "map-grass", type: "fill", source: "omt", "source-layer": "landcover", filter: roadClass("grass", "wetland"), paint: { "fill-color": "#e8efdf" } }),
    g("map", { id: "map-wood", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", ["get", "class"], "wood"], paint: { "fill-color": "#dde8d3" } }),
    g("map", { id: "map-sand", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", ["get", "class"], "sand"], paint: { "fill-color": "#f1ead8" } }),
    g("map", { id: "map-residential", type: "fill", source: "omt", "source-layer": "landuse", filter: roadClass("residential", "suburb", "neighbourhood", "commercial", "retail"), paint: { "fill-color": "#eeece6", "fill-opacity": z([[9, 0.4], [13, 1]]) } }),
    g("map", { id: "map-industrial", type: "fill", source: "omt", "source-layer": "landuse", filter: roadClass("industrial", "railway", "quarry"), paint: { "fill-color": "#ebe8e3" } }),
    g("map", { id: "map-park", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": "#e1ecd6", "fill-opacity": 0.8 } }),
    g("map", {
      id: "map-hillshade",
      type: "hillshade",
      source: "dem",
      paint: {
        "hillshade-method": "igor",
        "hillshade-exaggeration": 0.32,
        "hillshade-shadow-color": "#4a4f47",
        "hillshade-highlight-color": "#ffffff",
        "hillshade-accent-color": "#5a6153",
      },
    } as LayerSpecification),
    g("map", { id: "map-water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": WATER } }),
    g("map", {
      id: "map-waterway",
      type: "line",
      source: "omt",
      "source-layer": "waterway",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": WATER_LINE,
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, ["match", ["get", "class"], "river", 1.2, 0.3], 13, ["match", ["get", "class"], "river", 3, "canal", 2, 0.8], 17, ["match", ["get", "class"], "river", 10, "canal", 6, 2.5]],
      },
    }),
    g("map", { id: "map-aeroway", type: "fill", source: "omt", "source-layer": "aeroway", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#e7e6e1" } }),
    g("map", { id: "map-building", type: "fill", source: "omt", "source-layer": "building", minzoom: 14, paint: { "fill-color": "#e4e1da", "fill-outline-color": "#d3cfc6", "fill-opacity": z([[14, 0], [15, 1]]) } }),
  );
  // casings first, then fills, so junctions merge cleanly
  for (const r of ROADS) {
    L.push(
      g("map", {
        id: `map-road-${r.id}-casing`,
        type: "line",
        source: "omt",
        "source-layer": "transportation",
        minzoom: r.min,
        filter: ["all", roadClass(...r.classes), ["!=", ["get", "brunnel"], "tunnel"]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": r.casing, "line-width": z(r.width.map(([zz, w]) => [zz, w + 2])), "line-opacity": z([[r.min, 0], [r.min + 0.6, 1]]) },
      }),
    );
  }
  for (const r of ROADS) {
    L.push(
      g("map", {
        id: `map-road-${r.id}`,
        type: "line",
        source: "omt",
        "source-layer": "transportation",
        minzoom: r.min,
        filter: ["all", roadClass(...r.classes), ["!=", ["get", "brunnel"], "tunnel"]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": r.fill, "line-width": z(r.width), "line-opacity": z([[r.min, 0], [r.min + 0.6, 1]]) },
      }),
    );
  }
  L.push(
    g("map", {
      id: "map-rail",
      type: "line",
      source: "omt",
      "source-layer": "transportation",
      minzoom: 9,
      filter: ["==", ["get", "class"], "rail"],
      paint: { "line-color": "#b9b6ae", "line-width": z([[9, 0.6], [15, 1.6], [18, 3]]), "line-dasharray": [3, 2] },
    }),
    g("map", {
      id: "map-state-border",
      type: "line",
      source: "omt",
      "source-layer": "boundary",
      filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
      paint: { "line-color": "#9a9a90", "line-width": z([[4, 0.6], [10, 1.6]]), "line-dasharray": [4, 2, 1, 2] },
    }),
  );
  return L;
}

function satRoads(): LayerSpecification[] {
  // thin, translucent lines over the photograph: enough to find a road, never enough to hide what is on it
  return [
    g("sat", {
      id: "sat-road-minor",
      type: "line",
      source: "omt",
      "source-layer": "transportation",
      minzoom: 13.5,
      filter: roadClass("minor", "service", "track"),
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-opacity": z([[13.5, 0], [15, 0.32]]), "line-width": z([[13.5, 0.5], [18, 3]]) },
    }),
    g("sat", {
      id: "sat-road-major",
      type: "line",
      source: "omt",
      "source-layer": "transportation",
      minzoom: 7,
      filter: roadClass("motorway", "trunk", "primary", "secondary", "tertiary"),
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["match", ["get", "class"], ["motorway", "trunk"], "#ffe7a6", "#ffffff"],
        "line-opacity": z([[7, 0.3], [12, 0.55], [16, 0.42]]),
        "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 7, ["match", ["get", "class"], ["motorway", "trunk"], 1.1, 0.5], 14, ["match", ["get", "class"], ["motorway", "trunk"], 3, ["primary", "secondary"], 2, 1.2], 18, ["match", ["get", "class"], ["motorway", "trunk"], 9, 5]],
      },
    }),
  ];
}

function buildings3d(): LayerSpecification {
  return g("map", {
    id: "map-building-3d",
    type: "fill-extrusion",
    source: "omt",
    "source-layer": "building",
    minzoom: 14,
    layout: { visibility: "none" },
    paint: {
      "fill-extrusion-color": ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 6], 0, "#ebe8e1", 40, "#dcd8cf"],
      "fill-extrusion-height": ["max", 0, ["to-number", ["get", "render_height"], 0]],
      "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
      "fill-extrusion-opacity": 0.92,
      "fill-extrusion-vertical-gradient": true,
    },
  });
}

/** Names. Each has a map paint (ink on white) and a satellite paint (white on a dark halo), switched by applyView. */
function labels(): LayerSpecification[] {
  const placeSize: ExpressionSpecification = [
    "interpolate", ["linear"], ["zoom"],
    6, ["match", ["get", "class"], "city", 13, "town", 11, 10],
    12, ["match", ["get", "class"], "city", 19, "town", 15.5, "village", 13, 12],
    16, ["match", ["get", "class"], "city", 22, "town", 18, "village", 15.5, 14],
  ];
  return [
    g("both", {
      id: "label-water-line",
      type: "symbol",
      source: "omt",
      "source-layer": "waterway",
      minzoom: 11,
      filter: roadClass("river", "canal"),
      layout: { "symbol-placement": "line", "text-field": name, "text-font": [...FONT.italic], "text-size": z([[11, 11], [16, 14]]), "text-letter-spacing": 0.04, "symbol-spacing": 420 },
      paint: { "text-color": WATER_TEXT, "text-halo-color": "rgba(255,255,255,0.85)", "text-halo-width": 1.2 },
    }),
    g("both", {
      id: "label-water",
      type: "symbol",
      source: "omt",
      "source-layer": "water_name",
      layout: { "text-field": name, "text-font": [...FONT.italic], "text-size": z([[8, 11], [14, 14]]), "text-letter-spacing": 0.06, "text-max-width": 8 },
      paint: { "text-color": WATER_TEXT, "text-halo-color": "rgba(255,255,255,0.85)", "text-halo-width": 1.2 },
    }),
    g("both", {
      id: "label-road",
      type: "symbol",
      source: "omt",
      "source-layer": "transportation_name",
      minzoom: 12,
      filter: ["all", ["has", "name"], roadClass("motorway", "trunk", "primary", "secondary", "tertiary", "minor")],
      layout: {
        "symbol-placement": "line",
        "text-field": ["coalesce", ["get", "ref"], name] as ExpressionSpecification,
        "text-font": [...FONT.regular],
        "text-size": z([[12, 10.5], [17, 13.5]]),
        "text-rotation-alignment": "map",
        "text-pitch-alignment": "viewport",
        "symbol-spacing": 360,
      },
      paint: { "text-color": MUTED, "text-halo-color": "#ffffff", "text-halo-width": 1.4 },
    }),
    g("both", {
      id: "label-place-minor",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      minzoom: 12,
      filter: roadClass("hamlet", "suburb", "neighbourhood", "isolated_dwelling", "quarter"),
      layout: { "text-field": name, "text-font": [...FONT.regular], "text-size": z([[12, 11], [16, 13.5]]), "text-max-width": 8, "text-padding": 4 },
      paint: { "text-color": MUTED, "text-halo-color": "#ffffff", "text-halo-width": 1.4 },
    }),
    g("both", {
      id: "label-place",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      filter: roadClass("city", "town", "village"),
      layout: {
        "text-field": name,
        "text-font": ["match", ["get", "class"], ["city", "town"], ["literal", [...FONT.bold]], ["literal", [...FONT.regular]]] as unknown as string[],
        "text-size": placeSize,
        "text-max-width": 8,
        "text-padding": 6,
        "symbol-sort-key": ["coalesce", ["get", "rank"], 20] as ExpressionSpecification,
        // villages only from z10, towns from z7: at state zoom the delta would otherwise be a wall of names
        "text-optional": false,
      },
      minzoom: 5,
      paint: {
        "text-color": INK,
        "text-halo-color": "#ffffff",
        "text-halo-width": 1.6,
        "text-opacity": ["step", ["zoom"], ["match", ["get", "class"], "city", 1, 0], 7, ["match", ["get", "class"], ["city", "town"], 1, 0], 10, 1],
      },
    }),
    g("both", {
      id: "label-state",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      maxzoom: 8,
      filter: ["==", ["get", "class"], "state"],
      layout: { "text-field": ["upcase", name] as ExpressionSpecification, "text-font": [...FONT.bold], "text-size": z([[4, 10], [7, 13]]), "text-letter-spacing": 0.14, "text-max-width": 9 },
      paint: { "text-color": "#6c716b", "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
    }),
  ];
}

/** Label paints per view: ink on white for the map, white on a soft dark halo over imagery. */
const LABEL_PAINT: Record<AtlasView, Record<string, Record<string, unknown>>> = {
  map: {
    "label-place": { "text-color": INK, "text-halo-color": "#ffffff", "text-halo-width": 1.6, "text-halo-blur": 0 },
    "label-place-minor": { "text-color": MUTED, "text-halo-color": "#ffffff", "text-halo-width": 1.4, "text-halo-blur": 0 },
    "label-road": { "text-color": MUTED, "text-halo-color": "#ffffff", "text-halo-width": 1.4, "text-halo-blur": 0 },
    "label-water": { "text-color": WATER_TEXT, "text-halo-color": "rgba(255,255,255,0.85)", "text-halo-width": 1.2 },
    "label-water-line": { "text-color": WATER_TEXT, "text-halo-color": "rgba(255,255,255,0.85)", "text-halo-width": 1.2 },
    "label-state": { "text-color": "#6c716b", "text-halo-color": "#ffffff" },
  },
  satellite: {
    "label-place": { "text-color": "#ffffff", "text-halo-color": "rgba(8,12,9,0.82)", "text-halo-width": 1.5, "text-halo-blur": 0.6 },
    "label-place-minor": { "text-color": "#eef2ee", "text-halo-color": "rgba(8,12,9,0.8)", "text-halo-width": 1.3, "text-halo-blur": 0.5 },
    "label-road": { "text-color": "#f4f4f0", "text-halo-color": "rgba(8,12,9,0.78)", "text-halo-width": 1.3, "text-halo-blur": 0.4 },
    "label-water": { "text-color": "#cfe6f7", "text-halo-color": "rgba(6,20,32,0.8)", "text-halo-width": 1.2 },
    "label-water-line": { "text-color": "#cfe6f7", "text-halo-color": "rgba(6,20,32,0.8)", "text-halo-width": 1.2 },
    "label-state": { "text-color": "#ffffff", "text-halo-color": "rgba(8,12,9,0.8)" },
  },
};

/** Daylight sky: a clear Andhra winter sky for the satellite, a paler one over the white map. */
export function skyFor(view: AtlasView): SkySpecification {
  const sat = view === "satellite";
  return {
    "sky-color": sat ? "#8fb8e0" : "#c9def0",
    "horizon-color": sat ? "#e4ecf1" : "#f1f4f5",
    "fog-color": sat ? "#d9e2e6" : "#f3f4f2",
    "sky-horizon-blend": 0.55,
    "horizon-fog-blend": 0.7,
    "fog-ground-blend": sat ? 0.55 : 0.7,
    // the atmosphere glow belongs to the globe only; it fades out before field zoom
    "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.9, 5, 0.6, 8, 0],
  };
}

export function buildAtlasStyle(view: AtlasView): StyleSpecification {
  const layers: LayerSpecification[] = [
    { id: "background", type: "background", paint: { "background-color": view === "satellite" ? "#1b231d" : LAND } },
    ...PHOTO_LAYERS.map((id) => g("sat", {
      id,
      type: "raster",
      source: { "sat-far": "imagery-far", "sat-imagery": "imagery", "sat-near": "imagery-near" }[id],
      // the closest photographs wait until it is known that they exist here (near.ts)
      ...(id === "sat-near" ? { minzoom: 24 } : {}),
      paint: { "raster-fade-duration": 180, "raster-contrast": 0.04, "raster-saturation": 0.04, "raster-resampling": "linear" },
    })),
    // in 3D the photograph gets a light relief shade (sun from the north-west, shadows only): slopes read as slopes
    g("sat", {
      id: "sat-relief",
      type: "hillshade",
      source: "dem",
      layout: { visibility: "none" },
      paint: {
        "hillshade-method": "igor",
        // the photograph already has the real sun's shadows: this only helps far-out views read as relief, and is
        // gone by zoom 13 (any stronger and the distance turned grey and muddy in tests)
        "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 8, 0.24, 11, 0.12, 13, 0],
        "hillshade-shadow-color": "rgba(10, 18, 12, 0.5)",
        "hillshade-highlight-color": "rgba(255, 250, 235, 0.1)",
        "hillshade-accent-color": "rgba(10, 18, 12, 0.15)",
      },
    } as LayerSpecification),
    ...mapLayers(),
    anchor(ANCHOR.raster),
    ...satRoads(),
    anchor(ANCHOR.shapes),
    buildings3d(),
    ...labels(),
    anchor(ANCHOR.points),
  ];
  for (const l of layers) {
    const grp = (l.metadata as { "atlas:group"?: Group } | undefined)?.["atlas:group"];
    if (grp && grp !== "both" && l.id !== "map-building-3d" && l.id !== "sat-relief") {
      l.layout = { ...(l.layout ?? {}), visibility: grp === (view === "satellite" ? "sat" : "map") ? "visible" : "none" } as never;
    }
    const paint = LABEL_PAINT[view][l.id];
    if (paint) l.paint = { ...(l.paint ?? {}), ...paint } as never;
  }
  return {
    version: 8,
    glyphs: VECTOR.glyphs,
    projection: { type: "globe" },
    sky: skyFor(view),
    sources: {
      // a dozen large, coarse pieces cover the whole view while the many sharp ones are still coming
      "imagery-far": { type: "raster", tiles: [...IMAGERY.tiles], tileSize: 512, maxzoom: IMAGERY.maxzoom - 2 },
      imagery: { type: "raster", tiles: [...IMAGERY.tiles], tileSize: imageryTileSize(), maxzoom: IMAGERY.maxzoom - 1, attribution: IMAGERY.attribution },
      "imagery-near": { type: "raster", tiles: [...IMAGERY.tiles], tileSize: imageryTileSize(), minzoom: IMAGERY.maxzoom, maxzoom: IMAGERY.maxzoom },
      omt: { type: "vector", url: VECTOR.url, attribution: VECTOR.attribution },
      dem: { ...DEM_PRIMARY },
      "dem-terrain": { ...DEM_PRIMARY },
    },
    layers,
  };
}

/** Switches the view in place: no style reload, overlays and drawings stay. */
export function applyView(m: MLMap, view: AtlasView, opts: { buildings3d: boolean; threeD: boolean }) {
  const want = view === "satellite" ? "sat" : "map";
  for (const l of m.getStyle().layers) {
    const grp = (l.metadata as { "atlas:group"?: Group } | undefined)?.["atlas:group"];
    if (!grp || grp === "both" || l.id === "map-building-3d") continue;
    const on = grp === want && (l.id !== "sat-relief" || opts.threeD);
    m.setLayoutProperty(l.id, "visibility", on ? "visible" : "none");
  }
  if (m.getLayer("map-building-3d")) m.setLayoutProperty("map-building-3d", "visibility", opts.buildings3d && view === "map" ? "visible" : "none");
  // Keep the footprint visible even when the tile lacks a height.
  if (m.getLayer("map-building")) m.setLayoutProperty("map-building", "visibility", view === "map" ? "visible" : "none");
  m.setPaintProperty("background", "background-color", view === "satellite" ? "#1b231d" : LAND);
  for (const [id, paint] of Object.entries(LABEL_PAINT[view])) {
    if (!m.getLayer(id)) continue;
    for (const [k, v] of Object.entries(paint)) m.setPaintProperty(id, k as never, v as never);
  }
  m.setSky(skyFor(view));
}

/** Shows or hides every name layer (the "Names" switch). */
export function setLabelsVisible(m: MLMap, on: boolean) {
  for (const id of Object.keys(LABEL_PAINT.map)) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
}
