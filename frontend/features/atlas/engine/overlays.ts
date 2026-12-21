import type { GeoJSONSource, LayerSpecification, Map as MLMap, RasterSourceSpecification } from "maplibre-gl";
import { ANCHOR } from "./style";
import { DEM_FALLBACK } from "./sources";

/**
 * Idempotent overlay helpers. Every overlay owns a source id and a set of layer ids. Calling `upsert*` again only
 * swaps data or paint; nothing is removed and re-added unless its URL really changed. Each overlay has its own
 * effect in the Atlas, so changing one never touches the others.
 */

export type FC = { type: "FeatureCollection"; features: unknown[] };
export const EMPTY: FC = { type: "FeatureCollection", features: [] };

export type Slot = keyof typeof ANCHOR;

export function upsertGeoJson(m: MLMap, id: string, data: unknown, attribution?: string) {
  const src = m.getSource(id) as GeoJSONSource | undefined;
  if (src) src.setData(data as never);
  else m.addSource(id, { type: "geojson", data: data as never, ...(attribution ? { attribution } : {}) });
}

/** Adds the layer below the slot's anchor if it is missing; otherwise updates the given paint keys in place. */
export function ensureLayer(m: MLMap, spec: LayerSpecification, slot: Slot) {
  if (!m.getLayer(spec.id)) {
    m.addLayer(spec, m.getLayer(ANCHOR[slot]) ? ANCHOR[slot] : undefined);
    return;
  }
  const paint = (spec as { paint?: Record<string, unknown> }).paint ?? {};
  for (const [k, v] of Object.entries(paint)) m.setPaintProperty(spec.id, k as never, v as never);
  if ("filter" in spec && spec.filter) m.setFilter(spec.id, spec.filter as never);
}

export function setVisible(m: MLMap, ids: string[], on: boolean) {
  for (const id of ids) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
}

/** A raster tile overlay that reloads tiles only when its URL template changes. */
export function upsertRasterTiles(
  m: MLMap,
  id: string,
  url: string | null,
  opts: { opacity: number; minzoom?: number; maxzoom?: number; attribution?: string; slot?: Slot },
) {
  const layerId = `${id}-layer`;
  const src = m.getSource(id) as (RasterSourceSpecification & { tiles?: string[] }) | undefined;
  if (!url || (src && src.tiles?.[0] !== url)) {
    if (m.getLayer(layerId)) m.removeLayer(layerId);
    if (m.getSource(id)) m.removeSource(id);
  }
  if (!url) return;
  if (!m.getSource(id)) {
    m.addSource(id, { type: "raster", tiles: [url], tileSize: 256, minzoom: opts.minzoom ?? 0, maxzoom: opts.maxzoom ?? 18, attribution: opts.attribution });
  }
  ensureLayer(
    m,
    { id: layerId, type: "raster", source: id, minzoom: opts.minzoom ?? 0, paint: { "raster-opacity": opts.opacity, "raster-fade-duration": 200 } },
    opts.slot ?? "raster",
  );
}

/** One georeferenced picture (the Copernicus/Planet fallback when Earth Engine is off). */
export function upsertImage(m: MLMap, id: string, url: string | null, bbox: [number, number, number, number] | null, opacity: number) {
  const layerId = `${id}-layer`;
  const src = m.getSource(id) as { url?: string; updateImage?: (o: { url: string; coordinates: [number, number][] }) => void } | undefined;
  if (!url || !bbox) {
    if (m.getLayer(layerId)) m.removeLayer(layerId);
    if (m.getSource(id)) m.removeSource(id);
    return;
  }
  const [w, s, e, n] = bbox;
  const coordinates: [number, number][] = [[w, n], [e, n], [e, s], [w, s]];
  if (src?.updateImage) {
    if (src.url !== url) src.updateImage({ url, coordinates });
  } else {
    m.addSource(id, { type: "image", url, coordinates: coordinates as never });
  }
  ensureLayer(m, { id: layerId, type: "raster", source: id, paint: { "raster-opacity": opacity, "raster-fade-duration": 0 } }, "raster");
}

/** 3D relief on or off. A separate DEM source from the hill-shade, as MapLibre recommends. */
export function applyTerrain(m: MLMap, on: boolean, exaggeration: number) {
  try {
    m.setTerrain(on ? { source: "dem-terrain", exaggeration } : null);
  } catch {
    // a lost GL context or a style mid-load; the next state change applies it again
  }
}

/** If the primary DEM host fails, swap both DEM sources to the AWS terrarium tiles once. */
export function swapToFallbackDem(m: MLMap, terrainOn: boolean, exaggeration: number) {
  if ((m as unknown as { __atlasDemFallback?: boolean }).__atlasDemFallback) return;
  (m as unknown as { __atlasDemFallback?: boolean }).__atlasDemFallback = true;
  const style = m.getStyle();
  const hill = style.layers.find((l) => l.id === "map-hillshade");
  m.setTerrain(null);
  if (m.getLayer("map-hillshade")) m.removeLayer("map-hillshade");
  for (const id of ["dem", "dem-terrain"]) if (m.getSource(id)) m.removeSource(id);
  m.addSource("dem", { ...DEM_FALLBACK });
  m.addSource("dem-terrain", { ...DEM_FALLBACK });
  if (hill) m.addLayer(hill, "map-water");
  applyTerrain(m, terrainOn, exaggeration);
}
