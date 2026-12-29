/**
 * What the map can be asked for in words, by chat or on a call. The assistant may name forty layers of older maps; this
 * map has five pictures (latest, photo, crops, water, roads), the shape of the land, places, and the farmer's own marked fields.
 * The server and the page read the same list, so nothing is promised that the page does not do.
 */
import type { MapCommandRequest } from "./mapControlStore";

export type MapPicture = "latest" | "photo" | "crops" | "water" | "roads";
type Command = Partial<{ [K in keyof Omit<MapCommandRequest, "id">]: K extends "enableLayers" | "disableLayers" ? string[] : MapCommandRequest[K] }>;
export interface MapOrder {
  view?: MapPicture;
  tilt?: boolean;
  at?: [number, number, number?];
  place?: string;
  /** a name, or words such as "first" or "default" */
  field?: string;
  me?: boolean;
  mark?: boolean;
  /** asked for, and not on this map */
  not: string[];
}

const PICTURE: Record<string, MapPicture> = {
  latest: "latest", sat_true_colour: "latest",
  photo: "photo", satellite: "photo", hybrid: "photo",
  crops: "crops", ndvi: "crops", sat_ndvi: "crops", sat_evi: "crops", sat_savi: "crops", sat_ndre: "crops", agricultural_land: "crops",
  water: "water", surface_water: "water", irrigation_canals: "water",
  roads: "roads", standard: "roads", light: "roads", dark: "roads",
};
const SHAPE = new Set(["terrain_3d", "elevation", "slope", "terrain"]);
/** always there, or drawn by itself */
const GIVEN = new Set(["my_fields", "admin_boundaries"]);
const NAMES: Record<string, string> = {
  groundwater: "groundwater", air_quality: "air quality", weather_rain: "rain", soil_properties: "soil", sat_ndmi: "water in the leaves", ndmi: "water in the leaves", sat_radar: "radar", sat_cloud: "clouds",
  sat_false_colour: "false colour", crop_classifications: "which crop grows where", canopy_height: "crop height", buildings: "buildings",
};
export const isOnMap = (layer: string) => layer in PICTURE || SHAPE.has(layer) || GIVEN.has(layer);
export const layerName = (layer: string) => NAMES[layer] ?? layer.replace(/^sat_/, "").replaceAll("_", " ");

export function orderOf(c: Command): MapOrder {
  const o: MapOrder = { not: [] };
  if (c.resetLayers) { o.view = "crops"; o.tilt = false; }
  if (c.baseStyle) { if (SHAPE.has(c.baseStyle)) o.tilt = true; else o.view = PICTURE[c.baseStyle] ?? o.view; }
  for (const x of c.disableLayers ?? []) { if (SHAPE.has(x)) o.tilt = false; else if (PICTURE[x]) o.view = "photo"; }
  for (const x of c.enableLayers ?? []) { if (SHAPE.has(x)) o.tilt = true; else if (PICTURE[x]) o.view = PICTURE[x]; else if (!GIVEN.has(x)) o.not.push(layerName(x)); }
  if (c.compareDates) o.not.push("two dates side by side");
  if (c.threeD !== undefined) o.tilt = c.threeD;
  if (c.focusCoords) o.at = c.focusCoords;
  if (c.focusFieldQuery) o.field = c.focusFieldQuery;
  // "my field" is sometimes sent as a place to search for as well: the field wins
  else if (c.searchQuery && !c.focusCoords) o.place = c.searchQuery;
  if (c.fitSavedFields) o.field ??= "default";
  if (c.triggerLocate) o.me = true;
  if (c.drawMode === "polygon" || c.drawMode === "rectangle") o.mark = true;
  return o;
}

/** The same, from an address such as /app/maps?layer=crops&selected=mkt-guntur, or from the choices a page can be given. */
export function orderOfPage(p: Record<string, unknown>, fieldName: (id: string) => string | undefined): MapOrder {
  const word = (k: string) => (typeof p[k] === "string" && p[k] ? (p[k] as string).toLowerCase() : undefined), layer = word("layer"), selected = word("selected"), style = word("baseStyle");
  const o = orderOf({ ...(layer ? { enableLayers: [layer] } : {}), ...(style ? { baseStyle: style as MapCommandRequest["baseStyle"] } : {}), ...(p.threeD === true || word("view") === "3d" ? { threeD: true } : p.threeD === false || word("view") === "map" ? { threeD: false } : {}) });
  if (selected && /^(?:fld|land)-/.test(selected)) o.field = fieldName(selected) ?? selected;
  else if (selected) { const name = selected.split(".").at(-1)!.replace(/^(?:mkt|reg)-/, "").replaceAll("-", " "); if (name) o.place = name; }
  if (p.fitAll === true) o.field ??= "default";
  return o;
}

/** Which of the farmer's own fields is meant. */
export function fieldMeant<T extends { name: string; id?: string }>(own: T[], words: string): T | undefined {
  const w = words.trim().toLowerCase(), named = own.find((f) => f.id?.toLowerCase() === w) ?? own.find((f) => f.name.toLowerCase() === w) ?? own.find((f) => { const n = f.name.toLowerCase(); return w.includes(n) || (w.length > 2 && n.includes(w)); });
  if (named) return named;
  if (/\bsecond\b|\b2(?:nd)?\b/.test(w)) return own[1];
  if (/\blast\b/.test(w)) return own.at(-1);
  return /^(?:default|first|1st|(?:my |the |saved |own |farm )*(?:fields?|farm|land)|my .*|నా .*)$/.test(w) ? own[0] : undefined;
}
