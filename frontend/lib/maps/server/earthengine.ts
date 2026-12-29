import { readFileSync } from "node:fs";
import { cached } from "./cache";
import { readMapEnv } from "./env";
import { CLOUD_STEP, DAY_STEP, LATEST, SOUTH } from "../latest";
import type { GeoRing, SatelliteSceneSummary } from "../types";

/**
 * Google Earth Engine, server side only.
 *
 * Auth is a service account on the owner's Cloud project that is registered for
 * non-commercial Earth Engine use. Set in `frontend/.env.local` or the repo-root `.env`:
 *   EE_PROJECT_ID=<cloud project id>
 *   EE_SERVICE_ACCOUNT_KEY_FILE=<absolute path to the JSON key>   (preferred)
 *   or EE_SERVICE_ACCOUNT_JSON=<the JSON key on one line>
 * The key never reaches the browser: tiles are proxied by /api/maps/ee/tiles.
 */

export type EeLayer =
  | "latest"
  | "latest_days"
  | "true_colour"
  | "false_colour"
  | "ndvi"
  | "evi"
  | "ndmi"
  | "ndre"
  | "savi"
  | "cloud"
  | "radar"
  | "elevation"
  | "slope"
  | "surface_water"
  | "land_cover"
  | "canopy_height"
  | "buildings";

/** Layers whose picture depends on the chosen satellite date. */
export const EE_DATED_LAYERS: ReadonlySet<EeLayer> = new Set([
  "latest",
  "latest_days",
  "true_colour",
  "false_colour",
  "ndvi",
  "evi",
  "ndmi",
  "ndre",
  "savi",
  "cloud",
  "radar",
  "land_cover",
]);

export const EE_LAYERS: ReadonlySet<EeLayer> = new Set([
  ...EE_DATED_LAYERS,
  "elevation",
  "slope",
  "surface_water",
  "canopy_height",
  "buildings",
]);

export interface EeStatus {
  configured: boolean;
  authenticated: boolean;
  status: "NOT_CONFIGURED" | "ACTIVE" | "ERROR";
  error?: string;
}

/* ---------------------------------------------------------------- auth -- */

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
}

function readKey(): ServiceAccountKey | null {
  const file = readMapEnv("EE_SERVICE_ACCOUNT_KEY_FILE");
  const inline = readMapEnv("EE_SERVICE_ACCOUNT_JSON");
  let raw = "";
  if (file) {
    try {
      raw = readFileSync(file, "utf8");
    } catch {
      throw new Error("EE_SERVICE_ACCOUNT_KEY_FILE could not be read");
    }
  } else if (inline) {
    raw = inline;
  } else {
    return null;
  }
  let parsed: Partial<ServiceAccountKey>;
  try {
    parsed = JSON.parse(raw) as Partial<ServiceAccountKey>;
  } catch {
    throw new Error("Earth Engine service-account key is not valid JSON");
  }
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error("Earth Engine key is missing client_email or private_key");
  }
  return { client_email: parsed.client_email, private_key: parsed.private_key };
}

export function isEarthEngineConfigured(): boolean {
  return Boolean(
    readMapEnv("EE_PROJECT_ID") && (readMapEnv("EE_SERVICE_ACCOUNT_KEY_FILE") || readMapEnv("EE_SERVICE_ACCOUNT_JSON"))
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type EeObject = any;

/** The client library is large (seconds to load), so it loads only once Earth Engine is configured. */
let ee: EeObject = null;

let initPromise: Promise<void> | null = null;
let initFailedAt = 0;

/** Authenticates once per server process. A failure is retried after a minute, not on every tile. */
function ensureInit(): Promise<void> {
  if (initPromise) return initPromise;
  if (initFailedAt && Date.now() - initFailedAt < 60_000) {
    return Promise.reject(new Error("Earth Engine sign-in failed recently; retrying shortly"));
  }
  initPromise = new Promise<void>((resolve, reject) => {
    const project = readMapEnv("EE_PROJECT_ID");
    let key: ServiceAccountKey | null;
    try {
      key = readKey();
    } catch (err) {
      reject(err);
      return;
    }
    if (!project || !key) {
      reject(new Error("Earth Engine is not configured"));
      return;
    }
    const signIn = (k: ServiceAccountKey) => ee.data.authenticateViaPrivateKey(
      k,
      () => {
        ee.initialize(
          null,
          null,
          () => resolve(),
          (e: unknown) => reject(new Error(`Earth Engine initialise failed: ${String(e)}`)),
          null,
          project
        );
      },
      (e: unknown) => reject(new Error(`Earth Engine sign-in failed: ${String(e)}`))
    );
    import("@google/earthengine")
      .then((mod) => {
        ee = mod.default ?? mod;
        signIn(key as ServiceAccountKey);
      })
      .catch(() => reject(new Error("Earth Engine client library failed to load")));
  }).catch((err: unknown) => {
    initPromise = null;
    initFailedAt = Date.now();
    throw err;
  });
  return initPromise;
}

function evaluate<T>(obj: EeObject, timeoutMs = 25_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Earth Engine request timed out")), timeoutMs);
    obj.evaluate((result: T, error?: string) => {
      clearTimeout(timer);
      if (error) reject(new Error(error));
      else resolve(result);
    });
  });
}

function getMapId(image: EeObject, exact = false, patience = 25_000): Promise<{ urlFormat: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Earth Engine map request timed out")), patience);
    // a JPEG would blur the numbers that are written in the colours
    image.getMapId(exact ? { format: "png" } : {}, (mapId: { urlFormat?: string } | null, error?: string) => {
      clearTimeout(timer);
      if (error || !mapId?.urlFormat) reject(new Error(error ?? "Earth Engine returned no map"));
      else resolve({ urlFormat: mapId.urlFormat });
    });
  });
}

export async function getEarthEngineStatus(): Promise<EeStatus> {
  if (!isEarthEngineConfigured()) {
    return { configured: false, authenticated: false, status: "NOT_CONFIGURED" };
  }
  try {
    await ensureInit();
    // A tiny server round trip proves the project is registered and the API is enabled.
    await cached("ee:status:probe", 10 * 60_000, () => evaluate<number>(ee.Number(1).add(1), 15_000));
    return { configured: true, authenticated: true, status: "ACTIVE" };
  } catch (err) {
    return {
      configured: true,
      authenticated: false,
      status: "ERROR",
      error: err instanceof Error ? err.message : "Earth Engine unavailable",
    };
  }
}

/* -------------------------------------------------------------- recipes -- */

const DAY = 86_400_000;
const CLEAR_THRESHOLD = 0.6; // Cloud Score+ cs_cdf: 0.6 is Google's recommended balance for S2.

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function shiftDay(date: string, days: number): string {
  return isoDay(new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY));
}

/** Sentinel-2 surface reflectance (0–1) with Cloud Score+ cloud and shadow masking. */
function s2Clear(start: string, end: string, region?: EeObject): EeObject {
  let col = ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED").filterDate(start, end);
  if (region) col = col.filterBounds(region);
  return col
    .linkCollection(ee.ImageCollection("GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED"), ["cs_cdf"])
    .map((img: EeObject) =>
      img
        .select(["B2", "B3", "B4", "B5", "B8", "B8A", "B11"])
        .divide(10000)
        .updateMask(img.select("cs_cdf").gte(CLEAR_THRESHOLD))
        .addBands(img.select("cs_cdf"))
        .set("system:time_start", img.get("system:time_start"))
    );
}

/**
 * Latest clear pixel up to the chosen date. Kharif cloud over AP often hides a whole pass,
 * so each pixel falls back to the most recent clear look within 30 days instead of a hole.
 */
function s2LatestClear(date: string): EeObject {
  return s2Clear(shiftDay(date, -30), shiftDay(date, 1)).sort("system:time_start").mosaic();
}

/* The newest pass that was clear enough, place by place. Cloud is counted over squares of the map's own grid, about
   5 km wide, on 64 samples each: fine enough for one village, and the same answer at every zoom. */
const HALF_WORLD = 20037508.342789244;
const CELL_M = (2 * HALF_WORLD) / 2 ** 13;
const onGrid = (metres: number) => ({ crs: "EPSG:3857", crsTransform: [metres, 0, -HALF_WORLD, 0, -metres, HALF_WORLD] });

function latestPasses(date: string): EeObject {
  const end = Date.parse(`${date}T00:00:00Z`) + DAY;
  return ee
    .ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
    .filterDate(shiftDay(date, 1 - LATEST.days), shiftDay(date, 1))
    .filterBounds(ee.Geometry.Rectangle([SOUTH.west, SOUTH.south, SOUTH.east, SOUTH.north], null, false))
    .linkCollection(ee.ImageCollection("GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED"), ["cs_cdf"])
    .map((img: EeObject) => {
      const coarse = onGrid(CELL_M / 8);
      // the pass of today arrives before its cloud score: until then the satellite's own cloud map decides
      const scl = img.select("SCL").reproject(coarse);
      const own = scl.eq(3).or(scl.gte(8).and(scl.lte(10)));
      const cloud = img
        .select("cs_cdf")
        .reproject(coarse)
        .lt(CLEAR_THRESHOLD)
        .unmask(own)
        .updateMask(scl.mask())
        .reduceResolution({ reducer: ee.Reducer.mean(), maxPixels: 256 })
        .reproject(onGrid(CELL_M))
        .rename("cloud");
      // made from a band, not from a constant: a constant has no edges, and every pass on earth would be read
      const age = img.select("B4").multiply(0).add(ee.Number(end).subtract(img.get("system:time_start")).divide(DAY).floor()).toFloat().rename("age");
      return img.select(["B4", "B3", "B2"]).divide(10000).resample("bicubic").addBands(cloud).addBands(age).copyProperties(img, ["system:time_start"]);
    })
    .sort("system:time_start");
}
const clearEnough = (passes: EeObject): EeObject => passes.map((img: EeObject) => img.updateMask(img.select("cloud").lt(LATEST.cloud))).mosaic();

const NDVI_PALETTE = ["c4aa84", "d6cd78", "8ec466", "409a4a", "126630"];
const MOISTURE_PALETTE = ["a16207", "eab308", "f1f5f9", "38bdf8", "1d4ed8"];

function indexImage(layer: EeLayer, s2: EeObject): EeObject {
  const b = (n: string) => s2.select(n);
  switch (layer) {
    case "ndvi":
      return s2.normalizedDifference(["B8", "B4"]).visualize({ min: 0, max: 0.8, palette: NDVI_PALETTE });
    case "ndmi":
      return s2.normalizedDifference(["B8", "B11"]).visualize({ min: -0.2, max: 0.5, palette: MOISTURE_PALETTE });
    case "ndre":
      return s2.normalizedDifference(["B8A", "B5"]).visualize({ min: 0, max: 0.55, palette: NDVI_PALETTE });
    case "evi":
      return b("B8")
        .subtract(b("B4"))
        .multiply(2.5)
        .divide(b("B8").add(b("B4").multiply(6)).subtract(b("B2").multiply(7.5)).add(1))
        .visualize({ min: 0, max: 0.7, palette: NDVI_PALETTE });
    case "savi":
      return b("B8")
        .subtract(b("B4"))
        .multiply(1.5)
        .divide(b("B8").add(b("B4")).add(0.5))
        .visualize({ min: 0, max: 0.7, palette: NDVI_PALETTE });
    case "false_colour":
      return s2.visualize({ bands: ["B8", "B4", "B3"], min: 0, max: 0.45, gamma: 1.1 });
    case "true_colour":
    default:
      return s2.visualize({ bands: ["B4", "B3", "B2"], min: 0, max: 0.3, gamma: 1.2 });
  }
}

function dem(): EeObject {
  const col = ee.ImageCollection("COPERNICUS/DEM/GLO30").select("DEM");
  return col.mosaic().setDefaultProjection(col.first().projection());
}

function buildLayerImage(layer: EeLayer, date: string): EeObject {
  switch (layer) {
    case "latest":
      return clearEnough(latestPasses(date)).visualize({ bands: ["B4", "B3", "B2"], min: 0, max: 0.3, gamma: 1.4 });
    case "latest_days": {
      const passes = latestPasses(date), shown = clearEnough(passes);
      return ee.Image.cat([shown.select("age").multiply(DAY_STEP), shown.select("cloud").multiply(CLOUD_STEP), passes.select("age").mosaic().multiply(DAY_STEP)]).visualize({ min: 0, max: 255 });
    }
    case "true_colour":
    case "false_colour":
    case "ndvi":
    case "evi":
    case "ndmi":
    case "ndre":
    case "savi":
      return indexImage(layer, s2LatestClear(date));
    case "cloud": {
      // Cloud Score+ on the chosen day itself: white = cloud or shadow, clear ground transparent.
      const cs = ee
        .ImageCollection("GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED")
        .filterDate(date, shiftDay(date, 1))
        .select("cs_cdf")
        .mosaic();
      return cs.updateMask(cs.lt(CLEAR_THRESHOLD)).visualize({ min: 0, max: CLEAR_THRESHOLD, palette: ["ffffff", "cbd5e1"] });
    }
    case "radar": {
      // Sentinel-1 sees through monsoon cloud. VV, VH and their dB difference as RGB.
      const s1 = ee
        .ImageCollection("COPERNICUS/S1_GRD")
        .filterDate(shiftDay(date, -12), shiftDay(date, 1))
        .filter(ee.Filter.eq("instrumentMode", "IW"))
        .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VV"))
        .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VH"))
        .sort("system:time_start")
        .mosaic();
      const rgb = ee.Image.cat([
        s1.select("VV").unitScale(-20, 0),
        s1.select("VH").unitScale(-26, -6),
        s1.select("VV").subtract(s1.select("VH")).unitScale(0, 15),
      ]);
      return rgb.visualize({ min: 0, max: 1 });
    }
    case "land_cover": {
      // Most frequent Dynamic World class in the 60 days up to the date (10 m, near real time).
      const label = ee
        .ImageCollection("GOOGLE/DYNAMICWORLD/V1")
        .filterDate(shiftDay(date, -60), shiftDay(date, 1))
        .select("label")
        .mode();
      return label.visualize({
        min: 0,
        max: 8,
        palette: ["419bdf", "397d49", "88b053", "7a87c6", "e49635", "dfc35a", "c4281b", "a59b8f", "b39fe1"],
      });
    }
    case "elevation": {
      const d = dem();
      // Square-root stretch: the delta lies within a few metres of the sea, the Eastern Ghats reach ~1,600 m.
      // A linear scale paints the whole delta one colour; sqrt keeps 0–20 m readable and the hills in range.
      const colour = d
        .max(0)
        .sqrt()
        .visualize({ min: 0, max: 40, palette: ["1d6f8a", "7fbf9a", "d9e7a6", "e9d08a", "c69a5c", "8f6b4a", "f4f1ea"] });
      const shade = ee.Terrain.hillshade(d).visualize({ min: 120, max: 255, opacity: 0.4 });
      return colour.blend(shade);
    }
    case "slope":
      return ee.Terrain.slope(dem()).visualize({ min: 0, max: 15, palette: ["f7fcf5", "c7e9c0", "fdd49e", "fc8d59", "b30000"] });
    case "surface_water": {
      const occ = ee.Image("JRC/GSW1_4/GlobalSurfaceWater").select("occurrence");
      return occ.updateMask(occ.gt(0)).visualize({ min: 0, max: 100, palette: ["bae6fd", "38bdf8", "1d4ed8"] });
    }
    case "canopy_height": {
      // Meta / WRI 1 m canopy height: trained on aerial lidar and calibrated with GEDI.
      const h = ee.ImageCollection("projects/meta-forest-monitoring-okw37/assets/CanopyHeight").mosaic().select(0);
      return h.updateMask(h.gte(1)).visualize({ min: 1, max: 25, palette: ["f0f9e8", "bae4bc", "7bccc4", "2b8cbe", "084081"] });
    }
    case "buildings": {
      const fc = ee
        .FeatureCollection("GOOGLE/Research/open-buildings/v3/polygons")
        .filter(ee.Filter.gte("confidence", 0.75));
      return fc.style({ color: "9a3412", fillColor: "f59e0b80", width: 1 });
    }
  }
}

/** Map ids are cached per layer and date. Undated layers share one id for every date. */
const mapIds = new Map<string, { urlFormat: string; expiresAt: number }>();
const mapIdsInflight = new Map<string, Promise<string>>();
const MAP_ID_TTL = 6 * 60 * 60_000;
/** a new pass can arrive at any hour */
const LATEST_TTL = 60 * 60_000, STALE = 4 * 60 * 60_000;

export async function getEeTileUrlFormat(layer: EeLayer, date: string, fresh = false): Promise<string> {
  await ensureInit();
  const key = `${layer}:${EE_DATED_LAYERS.has(layer) ? date : "static"}`;
  const hit = mapIds.get(key);
  const late = hit ? Date.now() - hit.expiresAt : Infinity;
  if (!fresh && late < 0) return hit!.urlFormat;
  const pending = mapIdsInflight.get(key);
  // Google keeps an address for a day or so: nobody waits for the new one while the old one still draws
  const old = !fresh && late < STALE ? hit!.urlFormat : null;
  if (pending) return old ?? pending;
  const exact = layer === "latest_days";
  // the first question of the day sometimes gets no answer at all, and every square of the screen waits for it: ask once more
  const task = getMapId(buildLayerImage(layer, date), exact, 12_000).catch(() => getMapId(buildLayerImage(layer, date), exact))
    .then(({ urlFormat }) => {
      if (mapIds.size > 300) mapIds.delete(mapIds.keys().next().value as string);
      mapIds.set(key, { urlFormat, expiresAt: Date.now() + (layer.startsWith("latest") ? LATEST_TTL : MAP_ID_TTL) });
      return urlFormat;
    })
    .finally(() => mapIdsInflight.delete(key));
  mapIdsInflight.set(key, task);
  if (!old) return task;
  task.catch(() => {});
  return old;
}

/** Fetches one tile, re-minting the map id once if Earth Engine has expired it. */
export async function fetchEeTile(
  layer: EeLayer,
  date: string,
  z: number,
  x: number,
  y: number
): Promise<{ status: number; body?: ArrayBuffer; contentType?: string; error?: string }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const urlFormat = await getEeTileUrlFormat(layer, date, attempt > 0);
    const url = urlFormat.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
    const token = ee.data.getAuthToken() as string | null;
    const res = await fetch(url, {
      headers: token ? { Authorization: token } : {},
      signal: AbortSignal.timeout(30_000),
    });
    if (res.ok) {
      return { status: 200, body: await res.arrayBuffer(), contentType: res.headers.get("content-type") ?? "image/png" };
    }
    if (attempt === 0 && (res.status === 400 || res.status === 404)) continue;
    return { status: res.status === 429 ? 429 : 502, error: `Earth Engine tile HTTP ${res.status}` };
  }
  return { status: 502, error: "Earth Engine tile unavailable" };
}

/* -------------------------------------------------------- scene catalog -- */

/** Sentinel-2 passes over a box in the last 90 days, newest first, one entry per day. */
export async function searchEeScenes(
  bbox: [number, number, number, number],
  maxCloudPct = 50
): Promise<SatelliteSceneSummary[]> {
  await ensureInit();
  const key = `ee:scenes:${bbox.map((n) => n.toFixed(2)).join(",")}:${maxCloudPct}`;
  return cached(key, 10 * 60_000, async () => {
    const now = new Date();
    const region = ee.Geometry.Rectangle(bbox);
    const col = ee
      .ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
      .filterBounds(region)
      .filterDate(isoDay(new Date(now.getTime() - 90 * DAY)), isoDay(new Date(now.getTime() + DAY)));
    const info = await evaluate<{ t: number[]; c: number[] }>(
      ee.Dictionary({ t: col.aggregate_array("system:time_start"), c: col.aggregate_array("CLOUDY_PIXEL_PERCENTAGE") })
    );
    const byDay = new Map<string, { at: number; cloud: number }>();
    info.t.forEach((t, i) => {
      const day = isoDay(new Date(t));
      const cloud = Number(info.c[i] ?? 100);
      const prev = byDay.get(day);
      byDay.set(day, { at: prev ? Math.min(prev.at, t) : t, cloud: prev ? Math.max(prev.cloud, cloud) : cloud });
    });
    return [...byDay.entries()]
      .filter(([, v]) => v.cloud <= maxCloudPct)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 10)
      .map(([day, v]) => ({
        id: `ee-s2-${day}`,
        provider: "sentinel2" as const,
        productLabel: "Sentinel-2 SR · Earth Engine (10 m)",
        itemType: "COPERNICUS/S2_SR_HARMONIZED",
        date: day,
        acquiredAt: new Date(v.at).toISOString(),
        cloudPct: Math.round(v.cloud * 10) / 10,
        resolutionM: 10,
        availableBands: ["B2 Blue", "B3 Green", "B4 Red", "B5 RedEdge", "B8 NIR", "B8A NIR", "B11 SWIR1", "Cloud Score+"],
        supportedIndices: ["true_colour", "false_colour", "ndvi", "evi", "ndmi", "ndre", "savi", "radar", "cloud"],
        previewUrl: null,
        attribution: "Contains modified Copernicus Sentinel data, processed in Google Earth Engine",
        licence: "Copernicus open licence; Earth Engine non-commercial terms",
        dataKind: "satellite_scene" as const,
      }));
  });
}

/* ---------------------------------------------------------- field stats -- */

export interface EeFieldStatsPoint {
  date: string;
  ndviMean: number | null;
  ndviMin: number | null;
  ndviMax: number | null;
  ndmiMean: number | null;
  eviMean: number | null;
  ndreMean: number | null;
  validPct: number;
  status: "valid" | "cloudy_or_nodata";
}

const round3 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);

/** Per-pass field averages at native 10 m, cloud-masked with Cloud Score+. */
export async function computeEeFieldStats(ring: GeoRing, days = 75): Promise<{ source: string; resolutionM: number; points: EeFieldStatsPoint[] }> {
  await ensureInit();
  const key = `ee:stats:${ring.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(";")}:${days}`;
  return cached(key, 30 * 60_000, async () => {
    const geom = ee.Geometry.Polygon([ring]);
    const to = new Date();
    const from = new Date(to.getTime() - days * DAY);
    const col = s2Clear(isoDay(from), isoDay(new Date(to.getTime() + DAY)), geom);

    const rows = col.map((img: EeObject) => {
      const ndvi = img.normalizedDifference(["B8", "B4"]).rename("ndvi");
      const ndmi = img.normalizedDifference(["B8", "B11"]).rename("ndmi");
      const ndre = img.normalizedDifference(["B8A", "B5"]).rename("ndre");
      const evi = img
        .select("B8")
        .subtract(img.select("B4"))
        .multiply(2.5)
        .divide(img.select("B8").add(img.select("B4").multiply(6)).subtract(img.select("B2").multiply(7.5)).add(1))
        .rename("evi");
      const stats = ee.Image.cat([ndvi, ndmi, ndre, evi]).reduceRegion({
        reducer: ee.Reducer.mean().combine({ reducer2: ee.Reducer.minMax(), sharedInputs: true }),
        geometry: geom,
        scale: 10,
        maxPixels: 1e8,
        bestEffort: false,
      });
      const clear = img
        .select("cs_cdf")
        .gte(CLEAR_THRESHOLD)
        .unmask(0)
        .reduceRegion({ reducer: ee.Reducer.mean(), geometry: geom, scale: 10, maxPixels: 1e8 });
      return ee.Feature(null, stats.set("clear", clear.get("cs_cdf")).set("t", img.get("system:time_start")));
    });

    const list = await evaluate<{ features: { properties: Record<string, number | null> }[] }>(rows, 45_000);
    const byDay = new Map<string, EeFieldStatsPoint>();
    for (const f of list.features ?? []) {
      const p = f.properties;
      if (typeof p.t !== "number") continue;
      const validPct = Math.round(Math.max(0, Math.min(1, Number(p.clear ?? 0))) * 100);
      const isGood = validPct >= 20 && typeof p.ndvi_mean === "number";
      const point: EeFieldStatsPoint = {
        date: isoDay(new Date(p.t)),
        ndviMean: isGood ? round3(p.ndvi_mean) : null,
        ndviMin: isGood ? round3(p.ndvi_min) : null,
        ndviMax: isGood ? round3(p.ndvi_max) : null,
        ndmiMean: isGood ? round3(p.ndmi_mean) : null,
        eviMean: isGood ? round3(p.evi_mean) : null,
        ndreMean: isGood ? round3(p.ndre_mean) : null,
        validPct,
        status: isGood ? "valid" : "cloudy_or_nodata",
      };
      // A field on a tile edge gets two images on one day: keep the clearer look.
      const prev = byDay.get(point.date);
      if (!prev || point.validPct > prev.validPct) byDay.set(point.date, point);
    }
    return {
      source: "Copernicus Sentinel-2 SR via Google Earth Engine (Cloud Score+ masked)",
      resolutionM: 10,
      points: [...byDay.values()].filter((p) => p.validPct > 0).sort((a, b) => b.date.localeCompare(a.date)),
    };
  });
}
