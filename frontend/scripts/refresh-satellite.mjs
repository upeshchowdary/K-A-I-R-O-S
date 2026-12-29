// Fetches the real map layers for the live area into public/regional/ (git-ignored).
// Copernicus Data Space: Sentinel-2 L2A (true colour + NDVI/NDMI data) and Copernicus DEM GLO-30.
// OpenStreetMap (Overpass): main roads, waterways, place names.
// Needs CDSE_CLIENT_ID / CDSE_CLIENT_SECRET (read from ../.env). Credentials never reach the browser.
//   pnpm maps:refresh            one refresh
//   pnpm maps:refresh --watch    refresh every 6 hours
import { mkdir, readFile, rename, writeFile, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "public", "regional");
/** Vijayawada, the Krishna river, its hills and the delta paddy to the south. */
const BBOX = [80.52, 16.4, 80.72, 16.56];
const DATES_WANTED = 4;
const MAX_CLOUD = 30;
const DEM_ZOOMS = [10, 11, 12, 13];
const R = 6378137;
const HALF = Math.PI * R;

const merc = ([lon, lat]) => [(lon * HALF) / 180, Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * R];

async function env() {
  const out = { ...process.env };
  for (const file of [join(ROOT, "..", ".env"), join(ROOT, ".env.local")]) {
    const text = await readFile(file, "utf8").catch(() => "");
    for (const line of text.split(/\r?\n/)) {
      const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
      if (m && !out[m[1]]) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
  return out;
}

async function request(url, init, attempts = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(90_000) });
      if (res.ok) return res;
      throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
    } catch (error) {
      if (i >= attempts) throw new Error(`${new URL(url).host}: ${error.message}`);
      await new Promise((r) => setTimeout(r, 2000 * i));
    }
  }
}

async function publish(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, data);
  await rename(`${path}.tmp`, path);
}

async function token() {
  const e = await env();
  if (!e.CDSE_CLIENT_ID || !e.CDSE_CLIENT_SECRET) throw new Error("CDSE_CLIENT_ID / CDSE_CLIENT_SECRET not set");
  const res = await request("https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: e.CDSE_CLIENT_ID, client_secret: e.CDSE_CLIENT_SECRET }),
  });
  return (await res.json()).access_token;
}

/** Newest acquisitions under the cloud limit, one entry per day. */
async function acquisitions(auth) {
  const now = new Date();
  const from = new Date(now.getTime() - 120 * 86_400_000);
  const res = await request("https://sh.dataspace.copernicus.eu/api/v1/catalog/1.0.0/search", {
    method: "POST",
    headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" },
    body: JSON.stringify({ collections: ["sentinel-2-l2a"], bbox: BBOX, datetime: `${from.toISOString()}/${now.toISOString()}`, limit: 100 }),
  });
  const days = new Map();
  for (const f of (await res.json()).features) {
    const at = f.properties.datetime;
    const day = at.slice(0, 10);
    const cloud = f.properties["eo:cloud_cover"];
    const seen = days.get(day);
    // a day can have several granules: keep the worst cloud figure so the label never flatters
    days.set(day, { date: day, acquired: seen?.acquired ?? at, cloudPct: Math.max(seen?.cloudPct ?? 0, cloud) });
  }
  return [...days.values()].filter((d) => d.cloudPct <= MAX_CLOUD).sort((a, b) => b.date.localeCompare(a.date)).slice(0, DATES_WANTED);
}

async function process3857(auth, bbox3857, width, height, data, evalscript, type) {
  const res = await request("https://sh.dataspace.copernicus.eu/api/v1/process", {
    method: "POST",
    headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" },
    body: JSON.stringify({
      input: { bounds: { bbox: bbox3857, properties: { crs: "http://www.opengis.net/def/crs/EPSG/0/3857" } }, data: [data] },
      output: { width, height, responses: [{ identifier: "default", format: { type } }] },
      evalscript,
    }),
  });
  return Buffer.from(await res.arrayBuffer());
}

const TRUE_COLOUR = `//VERSION=3
function setup(){return{input:["B02","B03","B04","dataMask"],output:{bands:3}}}
function g(v){return Math.pow(Math.min(1,v*3.2),0.85)}
function evaluatePixel(s){return[g(s.B04),g(s.B03),g(s.B02)]}`;

// R = NDVI, G = NDMI (both -1..1 -> 0..255), B = 255 when usable, 0 for cloud, shadow or no data.
const INDICES = `//VERSION=3
function setup(){return{input:["B04","B08","B11","SCL","dataMask"],output:{bands:3,sampleType:"UINT8"}}}
function enc(a,b){return a+b===0?127:Math.round(((a-b)/(a+b)+1)*127.5)}
function evaluatePixel(s){
  var bad=!s.dataMask||[0,1,3,8,9,10].indexOf(s.SCL)>=0;
  return[enc(s.B08,s.B04),enc(s.B08,s.B11),bad?0:255]}`;

// Terrarium encoding, read by MapLibre raster-dem.
const DEM = `//VERSION=3
function setup(){return{input:["DEM"],output:{bands:3,sampleType:"UINT8"}}}
function evaluatePixel(s){var v=s.DEM+32768;return[Math.floor(v/256),Math.floor(v)%256,Math.floor((v-Math.floor(v))*256)]}`;

async function imagery(auth) {
  const [w, s] = merc([BBOX[0], BBOX[1]]);
  const [e, n] = merc([BBOX[2], BBOX[3]]);
  const width = 2048;
  const height = Math.round((width * (n - s)) / (e - w));
  const scenes = await acquisitions(auth);
  if (!scenes.length) throw new Error(`No Sentinel-2 pass under ${MAX_CLOUD}% cloud in the last 120 days`);
  for (const scene of scenes) {
    const data = { type: "sentinel-2-l2a", dataFilter: { timeRange: { from: `${scene.date}T00:00:00Z`, to: `${scene.date}T23:59:59Z` } } };
    scene.rgb = `s2/${scene.date}-rgb.jpg`;
    scene.data = `s2/${scene.date}-idx.png`;
    for (const [name, script, type] of [[scene.rgb, TRUE_COLOUR, "image/jpeg"], [scene.data, INDICES, "image/png"]]) {
      const path = join(OUT, name);
      if (await access(path).then(() => true, () => false)) continue;
      await publish(path, await process3857(auth, [w, s, e, n], width, height, data, script, type));
    }
  }
  return { scenes, width, height };
}

async function terrain(auth) {
  let count = 0;
  for (const z of DEM_ZOOMS) {
    const size = (2 * HALF) / 2 ** z;
    const [w, s] = merc([BBOX[0], BBOX[1]]);
    const [e, n] = merc([BBOX[2], BBOX[3]]);
    for (let x = Math.floor((w + HALF) / size); x <= Math.floor((e + HALF) / size); x++) {
      for (let y = Math.floor((HALF - n) / size); y <= Math.floor((HALF - s) / size); y++) {
        const path = join(OUT, "dem", String(z), String(x), `${y}.png`);
        count++;
        if (await access(path).then(() => true, () => false)) continue;
        const box = [-HALF + x * size, HALF - (y + 1) * size, -HALF + (x + 1) * size, HALF - y * size];
        await publish(path, await process3857(auth, box, 256, 256, { type: "dem", dataFilter: { demInstance: "COPERNICUS_30" } }, DEM, "image/png"));
      }
    }
  }
  return count;
}

async function reference() {
  const [w, s, e, n] = BBOX;
  const box = `${s},${w},${n},${e}`;
  const query = `[out:json][timeout:60];(way[highway~"^(motorway|trunk|primary|secondary|tertiary)$"](${box});way[waterway~"^(river|canal)$"](${box});node[place~"^(city|town|village|suburb)$"](${box}););out geom;`;
  let lastError;
  for (const host of ["overpass-api.de", "maps.mail.ru/osm/tools/overpass", "overpass.private.coffee"]) {
    try {
      const res = await request(`https://${host}/api/interpreter`, { method: "POST", headers: { "user-agent": "FarmMargin/1.0 (map reference)" }, body: new URLSearchParams({ data: query }) }, 2);
      const { elements } = await res.json();
      const features = elements.flatMap((el) => {
        const name = el.tags?.["name:en"] ?? el.tags?.name ?? "";
        if (el.type === "node") return [{ type: "Feature", properties: { kind: "place", name, rank: ["city", "town", "village", "suburb"].indexOf(el.tags.place) }, geometry: { type: "Point", coordinates: [el.lon, el.lat] } }];
        if (!el.geometry) return [];
        return [{ type: "Feature", properties: { kind: el.tags.waterway ? "water" : "road", name }, geometry: { type: "LineString", coordinates: el.geometry.map((p) => [p.lon, p.lat]) } }];
      });
      if (!features.length) throw new Error("empty result");
      return { type: "FeatureCollection", features };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

async function refresh() {
  let failed = false;
  const step = async (name, run) => {
    try {
      await run();
    } catch (error) {
      failed = true;
      console.error(`${name}: ${error.message}`);
    }
  };
  let auth;
  await step("sign-in", async () => { auth = await token(); });
  if (auth) {
    await step("terrain", async () => console.log(`terrain: ${await terrain(auth)} tiles`));
    await step("imagery", async () => {
      const { scenes, width, height } = await imagery(auth);
      await publish(join(OUT, "satellite.json"), JSON.stringify({ fetchedAt: new Date().toISOString(), bbox: BBOX, width, height, demZoom: [DEM_ZOOMS[0], DEM_ZOOMS.at(-1)], scenes }));
      console.log(`imagery: ${scenes.map((x) => x.date).join(", ")}`);
    });
  }
  await step("reference", async () => {
    const geo = await reference();
    await publish(join(OUT, "reference.json"), JSON.stringify(geo));
    console.log(`reference: ${geo.features.length} features`);
  });
  return failed ? 1 : 0;
}

if (process.argv.includes("--watch")) {
  for (;;) {
    await refresh();
    await new Promise((r) => setTimeout(r, 6 * 3600_000));
  }
} else {
  process.exitCode = await refresh();
}
