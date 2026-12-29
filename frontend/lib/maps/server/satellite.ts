import { bboxWidthDeg } from "../geometry";
import type { GeoRing, SatelliteProviderId, SatelliteSceneSummary } from "../types";
import { cached } from "./cache";
import { readMapEnv } from "./env";
import { computeEeFieldStats, isEarthEngineConfigured, searchEeScenes } from "./earthengine";
import { searchPlanetScenes } from "./planet";

const HALF = 20037508.342789244;
const mercX = (lon: number) => (lon * HALF) / 180;
const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 6378137;

export type RenderIndex =
  | "true_colour"
  | "false_colour"
  | "ndvi"
  | "evi"
  | "ndmi"
  | "ndre"
  | "savi"
  | "cloud"
  | "radar";

async function getCdseToken(): Promise<string | null> {
  const id = readMapEnv("CDSE_CLIENT_ID");
  const secret = readMapEnv("CDSE_CLIENT_SECRET");
  if (!id || !secret) return null;

  return cached("cdse:oauth_token", 4 * 60_000, async () => {
    const res = await fetch("https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: id,
        client_secret: secret,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`CDSE OAuth HTTP ${res.status}`);
    const js = (await res.json()) as { access_token: string };
    return js.access_token;
  });
}

const EVALSCRIPTS: Record<RenderIndex, { collection: "sentinel-2-l2a" | "sentinel-1-grd"; script: string; mime: string }> = {
  true_colour: {
    collection: "sentinel-2-l2a",
    mime: "image/jpeg",
    script: `//VERSION=3
function setup(){return{input:["B02","B03","B04","dataMask"],output:{bands:3}}}
function g(v){return Math.pow(Math.min(1,v*3.1),0.85)}
function evaluatePixel(s){return s.dataMask?[g(s.B04),g(s.B03),g(s.B02)]:[0,0,0]}`,
  },
  false_colour: {
    collection: "sentinel-2-l2a",
    mime: "image/jpeg",
    script: `//VERSION=3
function setup(){return{input:["B03","B04","B08","dataMask"],output:{bands:3}}}
function g(v){return Math.pow(Math.min(1,v*3.0),0.85)}
function evaluatePixel(s){return s.dataMask?[g(s.B08),g(s.B04),g(s.B03)]:[0,0,0]}`,
  },
  ndvi: {
    collection: "sentinel-2-l2a",
    mime: "image/png",
    script: `//VERSION=3
function setup(){return{input:["B04","B08","SCL","dataMask"],output:{bands:4,sampleType:"UINT8"}}}
function evaluatePixel(s){
  if(!s.dataMask||[0,1,3,8,9,10].indexOf(s.SCL)>=0) return [180,185,180,150];
  var v=(s.B08-s.B04)/(s.B08+s.B04+1e-6);
  if(v<0.15) return [196,170,132,215];
  if(v<0.30) return [214,205,120,215];
  if(v<0.50) return [142,196,102,220];
  if(v<0.70) return [64,154,74,225];
  return [18,102,48,235];
}`,
  },
  evi: {
    collection: "sentinel-2-l2a",
    mime: "image/png",
    script: `//VERSION=3
function setup(){return{input:["B02","B04","B08","SCL","dataMask"],output:{bands:4,sampleType:"UINT8"}}}
function evaluatePixel(s){
  if(!s.dataMask||[0,1,3,8,9,10].indexOf(s.SCL)>=0) return [180,185,180,150];
  var denom=s.B08+6*s.B04-7.5*s.B02+1;
  var v=denom===0?0:2.5*(s.B08-s.B04)/denom;
  if(v<0.15) return [196,166,126,215];
  if(v<0.30) return [212,202,115,215];
  if(v<0.50) return [132,190,94,220];
  if(v<0.68) return [56,148,70,225];
  return [16,96,44,235];
}`,
  },
  ndmi: {
    collection: "sentinel-2-l2a",
    mime: "image/png",
    script: `//VERSION=3
function setup(){return{input:["B08","B11","SCL","dataMask"],output:{bands:4,sampleType:"UINT8"}}}
function evaluatePixel(s){
  if(!s.dataMask||[0,1,3,8,9,10].indexOf(s.SCL)>=0) return [180,185,180,150];
  var v=(s.B08-s.B11)/(s.B08+s.B11+1e-6);
  if(v<0) return [198,136,92,215];
  if(v<0.15) return [218,194,126,215];
  if(v<0.30) return [124,186,188,220];
  return [22,114,158,235];
}`,
  },
  ndre: {
    collection: "sentinel-2-l2a",
    mime: "image/png",
    script: `//VERSION=3
function setup(){return{input:["B05","B8A","SCL","dataMask"],output:{bands:4,sampleType:"UINT8"}}}
function evaluatePixel(s){
  if(!s.dataMask||[0,1,3,8,9,10].indexOf(s.SCL)>=0) return [180,185,180,150];
  var v=(s.B8A-s.B05)/(s.B8A+s.B05+1e-6);
  if(v<0.15) return [196,158,120,215];
  if(v<0.30) return [212,200,112,215];
  if(v<0.45) return [122,188,92,220];
  return [22,112,56,235];
}`,
  },
  savi: {
    collection: "sentinel-2-l2a",
    mime: "image/png",
    script: `//VERSION=3
function setup(){return{input:["B04","B08","SCL","dataMask"],output:{bands:4,sampleType:"UINT8"}}}
function evaluatePixel(s){
  if(!s.dataMask||[0,1,3,8,9,10].indexOf(s.SCL)>=0) return [180,185,180,150];
  var v=1.5*(s.B08-s.B04)/(s.B08+s.B04+0.5);
  if(v<0.15) return [196,170,132,215];
  if(v<0.30) return [214,205,120,215];
  if(v<0.50) return [142,196,102,220];
  return [24,120,56,235];
}`,
  },
  cloud: {
    collection: "sentinel-2-l2a",
    mime: "image/png",
    script: `//VERSION=3
function setup(){return{input:["SCL","dataMask"],output:{bands:4,sampleType:"UINT8"}}}
function evaluatePixel(s){
  if(!s.dataMask) return [0,0,0,0];
  if(s.SCL===3) return [120,120,140,210];
  if(s.SCL===8||s.SCL===9||s.SCL===10) return [245,248,255,220];
  if(s.SCL===6) return [40,120,210,120];
  return [34,139,34,45];
}`,
  },
  radar: {
    collection: "sentinel-1-grd",
    mime: "image/png",
    script: `//VERSION=3
function setup(){return{input:["VV","VH","dataMask"],output:{bands:4,sampleType:"UINT8"}}}
function toDb(v){return Math.max(0,Math.min(255,Math.round(((10*Math.log(Math.max(v,1e-5))/Math.LN10)+25)/25*255)))}
function evaluatePixel(s){
  if(!s.dataMask) return [0,0,0,0];
  return [toDb(s.VV), toDb(s.VH*2.5), toDb(s.VV/(s.VH+1e-4)*0.05), 220];
}`,
  },
};

export async function searchSatelliteCatalog(
  bbox: [number, number, number, number],
  provider: SatelliteProviderId = "auto",
  maxCloudPct = 50
): Promise<{
  scenes: SatelliteSceneSummary[];
  activeProvider: string;
  fallbackReason?: string;
  providersChecked: string[];
}> {
  const cappedBbox: [number, number, number, number] =
    bboxWidthDeg(bbox) > 0.35
      ? [
          (bbox[0] + bbox[2]) / 2 - 0.08,
          (bbox[1] + bbox[3]) / 2 - 0.08,
          (bbox[0] + bbox[2]) / 2 + 0.08,
          (bbox[1] + bbox[3]) / 2 + 0.08,
        ]
      : bbox;

  const key = `sat:cat:${provider}:${cappedBbox.map((n) => n.toFixed(2)).join(",")}:${maxCloudPct}`;
  return cached(key, 10 * 60_000, async () => {
    const scenes: SatelliteSceneSummary[] = [];
    const providersChecked: string[] = [];
    let fallbackReason: string | undefined;

    const now = new Date();
    const from = new Date(now.getTime() - 90 * 86_400_000);
    const range = `${from.toISOString()}/${now.toISOString()}`;

    // 1. Check Planet if requested or auto
    if (provider === "auto" || provider === "planet") {
      providersChecked.push("PlanetScope (3 m)");
      const planetRes = await searchPlanetScenes(cappedBbox, maxCloudPct);
      scenes.push(...planetRes.scenes);
      if (provider === "planet" && planetRes.scenes.length === 0) {
        fallbackReason = planetRes.note ?? "Planet imagery unavailable or unconfigured; falling back to Copernicus Sentinel-2 L2A (10 m).";
      } else if (provider === "auto" && planetRes.scenes.length === 0 && planetRes.note) {
        fallbackReason = planetRes.note;
      }
    }

    // 2. Google Earth Engine Sentinel-2 SR (preferred when configured: Cloud Score+ masking, 10 m tiles)
    let eeScenes = 0;
    if (isEarthEngineConfigured() && (provider === "auto" || provider === "earthengine" || provider === "sentinel2")) {
      providersChecked.push("Google Earth Engine · Sentinel-2 SR (10 m)");
      try {
        const found = await searchEeScenes(cappedBbox, maxCloudPct);
        scenes.push(...found);
        eeScenes = found.length;
      } catch (err) {
        fallbackReason = `Earth Engine unavailable (${err instanceof Error ? err.message : "error"}); using Copernicus directly.`;
      }
    }

    // 3. Copernicus Sentinel-2 L2A & Sentinel-1 GRD via CDSE Catalog
    const cdseToken = await getCdseToken().catch(() => null);
    if (cdseToken && eeScenes === 0 && (provider === "auto" || provider === "sentinel2" || provider === "planet" || provider === "earthengine")) {
      providersChecked.push("Copernicus Sentinel-2 L2A (10 m)");
      try {
        const res = await fetch("https://sh.dataspace.copernicus.eu/api/v1/catalog/1.0.0/search", {
          method: "POST",
          headers: { Authorization: `Bearer ${cdseToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            collections: ["sentinel-2-l2a"],
            bbox: cappedBbox,
            datetime: range,
            limit: 40,
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            features?: { id: string; properties: { datetime: string; "eo:cloud_cover"?: number } }[];
          };
          const byDate = new Map<string, { acquiredAt: string; cloudPct: number }>();
          for (const f of data.features ?? []) {
            const dt = f.properties.datetime;
            const day = dt.slice(0, 10);
            const cloud = f.properties["eo:cloud_cover"] ?? 100;
            const prev = byDate.get(day);
            byDate.set(day, {
              acquiredAt: prev?.acquiredAt ?? dt,
              cloudPct: prev ? Math.max(prev.cloudPct, cloud) : cloud,
            });
          }
          const sortedDays = [...byDate.entries()]
            .filter(([, v]) => v.cloudPct <= maxCloudPct)
            .sort((a, b) => b[0].localeCompare(a[0]))
            .slice(0, 8);
          for (const [day, info] of sortedDays) {
            scenes.push({
              id: `s2-${day}`,
              provider: "sentinel2",
              productLabel: "Sentinel-2 L2A (10 m)",
              itemType: "sentinel-2-l2a",
              date: day,
              acquiredAt: info.acquiredAt,
              cloudPct: Math.round(info.cloudPct * 10) / 10,
              resolutionM: 10,
              availableBands: ["B02 Blue", "B03 Green", "B04 Red", "B05 RedEdge", "B08 NIR", "B8A NIR", "B11 SWIR1", "SCL Mask"],
              supportedIndices: ["true_colour", "false_colour", "ndvi", "evi", "ndmi", "ndre", "savi", "cloud"],
              previewUrl: null,
              attribution: "Contains modified Copernicus Sentinel data",
              licence: "Copernicus Open Access (Free & Open)",
              dataKind: "satellite_scene",
            });
          }
        }
      } catch {
        // Continue cleanly to other providers.
      }
    }

    if (cdseToken && (provider === "auto" || provider === "sentinel1")) {
      providersChecked.push("Copernicus Sentinel-1 GRD Radar (10 m)");
      try {
        const res = await fetch("https://sh.dataspace.copernicus.eu/api/v1/catalog/1.0.0/search", {
          method: "POST",
          headers: { Authorization: `Bearer ${cdseToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            collections: ["sentinel-1-grd"],
            bbox: cappedBbox,
            datetime: range,
            limit: 15,
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            features?: { id: string; properties: { datetime: string } }[];
          };
          const seenDates = new Set<string>();
          for (const f of data.features ?? []) {
            const day = f.properties.datetime.slice(0, 10);
            if (seenDates.has(day)) continue;
            seenDates.add(day);
            scenes.push({
              id: `s1-${day}`,
              provider: "sentinel1",
              productLabel: "Sentinel-1 GRD SAR (10 m)",
              itemType: "sentinel-1-grd",
              date: day,
              acquiredAt: f.properties.datetime,
              cloudPct: null,
              resolutionM: 10,
              availableBands: ["VV Polarisation", "VH Polarisation"],
              supportedIndices: ["radar"],
              previewUrl: null,
              attribution: "Contains modified Copernicus Sentinel data",
              licence: "Copernicus Open Access (Free & Open)",
              dataKind: "satellite_scene",
            });
            if (seenDates.size >= 4) break;
          }
        }
      } catch {
        // Non-blocking.
      }
    }

    // 4. Microsoft Planetary Computer STAC Landsat C2 L2 (30 m)
    if (provider === "auto" || provider === "landsat") {
      providersChecked.push("Landsat Collection 2 L2 (30 m)");
      try {
        const res = await fetch("https://planetarycomputer.microsoft.com/api/stac/v1/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            collections: ["landsat-c2-l2"],
            bbox: cappedBbox,
            datetime: range,
            query: { "eo:cloud_cover": { lte: maxCloudPct } },
            limit: 4,
          }),
          signal: AbortSignal.timeout(8_000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            features?: {
              id: string;
              properties: { datetime: string; "eo:cloud_cover"?: number; platform?: string };
              assets?: { rendered_preview?: { href?: string } };
            }[];
          };
          for (const f of data.features ?? []) {
            const dt = f.properties.datetime;
            scenes.push({
              id: f.id,
              provider: "landsat",
              productLabel: `Landsat C2 L2 (${f.properties.platform ?? "OLI"}, 30 m)`,
              itemType: "landsat-c2-l2",
              date: dt.slice(0, 10),
              acquiredAt: dt,
              cloudPct: f.properties["eo:cloud_cover"] !== undefined ? Math.round(f.properties["eo:cloud_cover"] * 10) / 10 : null,
              resolutionM: 30,
              availableBands: ["Blue", "Green", "Red", "NIR08", "SWIR16", "Thermal"],
              supportedIndices: ["true_colour", "ndvi", "ndmi"],
              previewUrl: f.assets?.rendered_preview?.href ?? null,
              attribution: "USGS / NASA Landsat via Microsoft Planetary Computer",
              licence: "USGS Public Domain",
              dataKind: "satellite_scene",
            });
          }
        }
      } catch {
        // Non-blocking fallback.
      }
    }

    const sorted = scenes.sort((a, b) => b.date.localeCompare(a.date));
    const hasPlanet = sorted.some((s) => s.provider === "planet");
    const activeProvider =
      provider === "planet" && hasPlanet
        ? "PlanetScope (3 m)"
        : provider === "sentinel1"
        ? "Copernicus Sentinel-1 GRD (10 m)"
        : provider === "landsat"
        ? "Landsat C2 L2 (30 m)"
        : sorted.find((s) => s.provider === "planet")
        ? "PlanetScope (3 m) + Sentinel-2 L2A (10 m)"
        : sorted.some((s) => s.provider === "sentinel2")
        ? "Copernicus Sentinel-2 L2A (10 m)"
        : "Esri World Imagery / NASA GIBS fallback";

    return { scenes: sorted, activeProvider, fallbackReason, providersChecked };
  });
}

export async function renderCdseOverlay(
  bbox: [number, number, number, number],
  date: string,
  index: RenderIndex
): Promise<{ status: number; body?: Buffer; contentType?: string; error?: string }> {
  const token = await getCdseToken().catch(() => null);
  if (!token) {
    return { status: 503, error: "Copernicus CDSE credentials are missing or unavailable." };
  }
  const span = bboxWidthDeg(bbox);
  if (span > 0.35) {
    return { status: 400, error: "Zoom in closer (AOI <= 0.35 deg) before rendering dynamic Copernicus 10 m layers." };
  }

  const cfg = EVALSCRIPTS[index] ?? EVALSCRIPTS.ndvi;
  const w = mercX(bbox[0]);
  const s = mercY(bbox[1]);
  const e = mercX(bbox[2]);
  const n = mercY(bbox[3]);
  // One output pixel per 10 m Sentinel cell (mercator metres shrink with latitude), within the API's limit.
  const groundM = (e - w) * Math.cos((((bbox[1] + bbox[3]) / 2) * Math.PI) / 180);
  const width = Math.max(256, Math.min(2000, Math.round(groundM / 10)));
  const height = Math.max(128, Math.min(2000, Math.round((width * (n - s)) / Math.max(1, e - w))));

  // Sentinel-1 window gives +-3 days so pass dates always align even with exact midnight UTC offsets
  const dt = new Date(`${date}T12:00:00Z`);
  const fromDate = cfg.collection === "sentinel-1-grd" ? new Date(dt.getTime() - 3 * 86_400_000).toISOString() : `${date}T00:00:00Z`;
  const toDate = cfg.collection === "sentinel-1-grd" ? new Date(dt.getTime() + 3 * 86_400_000).toISOString() : `${date}T23:59:59Z`;

  const cacheKey = `cdse:img:${cfg.collection}:${index}:${date}:${bbox.map((x) => x.toFixed(4)).join(",")}`;
  const imgBuf = await cached(cacheKey, 30 * 60_000, async () => {
    const res = await fetch("https://sh.dataspace.copernicus.eu/api/v1/process", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        input: {
          bounds: { bbox: [w, s, e, n], properties: { crs: "http://www.opengis.net/def/crs/EPSG/0/3857" } },
          data: [{ type: cfg.collection, dataFilter: { timeRange: { from: fromDate, to: toDate } } }],
        },
        output: { width, height, responses: [{ identifier: "default", format: { type: cfg.mime } }] },
        evalscript: cfg.script,
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) {
      throw new Error(`CDSE Process API ${res.status}`);
    }
    return Buffer.from(await res.arrayBuffer());
  });

  return { status: 200, body: imgBuf, contentType: cfg.mime };
}

export async function computeFieldVegetationStats(
  ring: GeoRing,
  days = 75
): Promise<{
  source: string;
  resolutionM: number;
  points: {
    date: string;
    ndviMean: number | null;
    ndviMin: number | null;
    ndviMax: number | null;
    ndmiMean: number | null;
    eviMean: number | null;
    ndreMean: number | null;
    validPct: number;
    status: "valid" | "cloudy_or_nodata";
  }[];
  error?: string;
}> {
  if (isEarthEngineConfigured()) {
    try {
      return await computeEeFieldStats(ring, days);
    } catch {
      // Fall through to the Copernicus Statistical API.
    }
  }

  const token = await getCdseToken().catch(() => null);
  if (!token) {
    return { source: "Copernicus Sentinel-2 L2A", resolutionM: 10, points: [], error: "CDSE credentials unavailable" };
  }

  const key = `cdse:stats:${ring.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(";")}:${days}`;
  return cached(key, 30 * 60_000, async () => {
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);
    const evalscript = `//VERSION=3
function setup() {
  return {
    input: [{ bands: ["B02", "B04", "B05", "B08", "B8A", "B11", "SCL", "dataMask"] }],
    output: [
      { id: "indices", bands: 4 },
      { id: "dataMask", bands: 1 }
    ]
  };
}
function evaluatePixel(s) {
  var valid = s.dataMask === 1 && [0,1,3,8,9,10].indexOf(s.SCL) < 0;
  var ndvi = (s.B08 - s.B04) / (s.B08 + s.B04 + 1e-6);
  var ndmi = (s.B08 - s.B11) / (s.B08 + s.B11 + 1e-6);
  var eviDen = s.B08 + 6 * s.B04 - 7.5 * s.B02 + 1;
  var evi = eviDen === 0 ? 0 : 2.5 * (s.B08 - s.B04) / eviDen;
  var ndre = (s.B8A - s.B05) / (s.B8A + s.B05 + 1e-6);
  return {
    indices: [ndvi, ndmi, evi, ndre],
    dataMask: [valid ? 1 : 0]
  };
}`;

    const res = await fetch("https://sh.dataspace.copernicus.eu/api/v1/statistics", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        input: {
          bounds: {
            geometry: { type: "Polygon", coordinates: [ring] },
            properties: { crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84" },
          },
          data: [{ type: "sentinel-2-l2a" }],
        },
        aggregation: {
          timeRange: { from: from.toISOString(), to: to.toISOString() },
          aggregationInterval: { of: "P5D" },
          resx: 0.0001,
          resy: 0.0001,
          evalscript,
        },
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      return { source: "Copernicus Sentinel-2 L2A", resolutionM: 10, points: [], error: `CDSE Statistics HTTP ${res.status}` };
    }

    const json = (await res.json()) as {
      data?: {
        interval: { from: string; to: string };
        outputs?: {
          indices?: {
            bands?: {
              B0?: { stats?: { min?: number; max?: number; mean?: number; sampleCount?: number; noDataCount?: number } };
              B1?: { stats?: { mean?: number } };
              B2?: { stats?: { mean?: number } };
              B3?: { stats?: { mean?: number } };
            };
          };
        };
      }[];
    };

    const points = (json.data ?? [])
      .map((item) => {
        const b0 = item.outputs?.indices?.bands?.B0?.stats;
        const b1 = item.outputs?.indices?.bands?.B1?.stats;
        const b2 = item.outputs?.indices?.bands?.B2?.stats;
        const b3 = item.outputs?.indices?.bands?.B3?.stats;
        const sampleCount = b0?.sampleCount ?? 0;
        const noDataCount = b0?.noDataCount ?? 0;
        const validCount = Math.max(0, sampleCount - noDataCount);
        const validPct = sampleCount > 0 ? Math.round((validCount / sampleCount) * 100) : 0;
        const isGood = validCount > 0 && validPct >= 20 && Number.isFinite(b0?.mean);
        return {
          date: item.interval.from.slice(0, 10),
          ndviMean: isGood && typeof b0?.mean === "number" ? Math.round(b0.mean * 1000) / 1000 : null,
          ndviMin: isGood && typeof b0?.min === "number" ? Math.round(b0.min * 1000) / 1000 : null,
          ndviMax: isGood && typeof b0?.max === "number" ? Math.round(b0.max * 1000) / 1000 : null,
          ndmiMean: isGood && typeof b1?.mean === "number" ? Math.round(b1.mean * 1000) / 1000 : null,
          eviMean: isGood && typeof b2?.mean === "number" ? Math.round(b2.mean * 1000) / 1000 : null,
          ndreMean: isGood && typeof b3?.mean === "number" ? Math.round(b3.mean * 1000) / 1000 : null,
          validPct,
          status: (isGood ? "valid" : "cloudy_or_nodata") as "valid" | "cloudy_or_nodata",
        };
      })
      .filter((p) => p.validPct > 0 || p.status === "valid");

    return {
      source: "Copernicus Sentinel-2 L2A (Statistical API)",
      resolutionM: 10,
      points: points.sort((a, b) => b.date.localeCompare(a.date)),
    };
  });
}
