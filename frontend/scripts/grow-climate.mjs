#!/usr/bin/env node
/**
 * Refresh script: 1991-2020 monthly climate normals for the headquarters town of each of the
 * 26 Andhra Pradesh districts (2022 boundaries), for the Grow suggestion engine.
 *
 *   pnpm grow:climate        (or: node scripts/grow-climate.mjs)
 *
 * Source: NASA POWER Monthly & Annual point API, community AG (public, no key).
 *   https://power.larc.nasa.gov/docs/services/api/temporal/monthly/
 * Writes data/grow/climate-normals.json. Requests are sequential with a pause between them,
 * retried with backoff, and carry no personal data (generic User-Agent only).
 *
 * ET0: FAO-56 Penman-Monteith, monthly form (Allen et al. 1998, eq. 6), with
 *   soil heat flux from eq. 44, net radiation from measured Rs (eqs. 21, 37, 38, 39),
 *   actual vapour pressure from dew point (eq. 14), computed for every year-month and then averaged.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, "..", "data", "grow", "climate-normals.json");

const FIRST_YEAR = 1991;
const LAST_YEAR = 2020;
const HOT_MAX_C = 38;
const PAUSE_MS = 1500;
const RETRIES = 4;
const USER_AGENT = "kairos-grow-climate-script";
const API = "https://power.larc.nasa.gov/api/temporal/monthly/point";
const PARAMS = ["T2M_MAX_AVG", "T2M_MIN_AVG", "PRECTOTCORR_SUM", "ALLSKY_SFC_SW_DWN", "WS2M", "T2MDEW"];

/** District key (matches lib/grow/zones.ts DISTRICT_ZONE) -> headquarters town and its public coordinates. */
const DISTRICTS = {
  Srikakulam: { hq: "Srikakulam", lat: 18.298, lon: 83.897 },
  Vizianagaram: { hq: "Vizianagaram", lat: 18.106, lon: 83.395 },
  Visakhapatnam: { hq: "Visakhapatnam", lat: 17.687, lon: 83.218 },
  Anakapalli: { hq: "Anakapalli", lat: 17.691, lon: 83.004 },
  "Parvathipuram Manyam": { hq: "Parvathipuram", lat: 18.783, lon: 83.426 },
  "Alluri Sitharama Raju": { hq: "Paderu", lat: 18.068, lon: 82.668 },
  Kakinada: { hq: "Kakinada", lat: 16.989, lon: 82.247 },
  "East Godavari": { hq: "Rajamahendravaram", lat: 17.0, lon: 81.804 },
  "Dr. B.R. Ambedkar Konaseema": { hq: "Amalapuram", lat: 16.578, lon: 82.006 },
  "West Godavari": { hq: "Bhimavaram", lat: 16.544, lon: 81.521 },
  Eluru: { hq: "Eluru", lat: 16.711, lon: 81.095 },
  Krishna: { hq: "Machilipatnam", lat: 16.187, lon: 81.138 },
  NTR: { hq: "Vijayawada", lat: 16.506, lon: 80.648 },
  Guntur: { hq: "Guntur", lat: 16.306, lon: 80.436 },
  Bapatla: { hq: "Bapatla", lat: 15.904, lon: 80.467 },
  Palnadu: { hq: "Narasaraopet", lat: 16.234, lon: 80.049 },
  Prakasam: { hq: "Ongole", lat: 15.503, lon: 80.044 },
  "Sri Potti Sriramulu Nellore": { hq: "Nellore", lat: 14.443, lon: 79.987 },
  Tirupati: { hq: "Tirupati", lat: 13.629, lon: 79.419 },
  Chittoor: { hq: "Chittoor", lat: 13.217, lon: 79.1 },
  Annamayya: { hq: "Rayachoti", lat: 14.058, lon: 78.751 },
  Kurnool: { hq: "Kurnool", lat: 15.828, lon: 78.037 },
  Nandyal: { hq: "Nandyal", lat: 15.478, lon: 78.484 },
  Anantapur: { hq: "Anantapur", lat: 14.682, lon: 77.601 },
  "Sri Sathya Sai": { hq: "Puttaparthi", lat: 14.165, lon: 77.811 },
  "YSR Kadapa": { hq: "Kadapa", lat: 14.467, lon: 78.824 },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (x) => Math.round(x * 10) / 10;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Percentile by linear interpolation between order statistics (Hyndman-Fan type 7). */
function percentile(xs, p) {
  const s = [...xs].sort((a, b) => a - b);
  const h = (s.length - 1) * p;
  const lo = Math.floor(h);
  return s[lo] + (h - lo) * ((s[Math.min(lo + 1, s.length - 1)] ?? s[lo]) - s[lo]);
}

async function fetchPoint(name, { lat, lon }) {
  // One year earlier than the period so January 1991 has a December for the soil heat flux term.
  const url =
    `${API}?parameters=${PARAMS.join(",")}&community=AG&latitude=${lat}&longitude=${lon}` +
    `&start=${FIRST_YEAR - 1}&end=${LAST_YEAR}&format=JSON`;
  let lastErr;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) await sleep(2000 * 2 ** (attempt - 1));
    try {
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
      if (!res.ok) {
        const body = (await res.text()).slice(0, 300);
        lastErr = new Error(`HTTP ${res.status}: ${body}`);
        if (res.status >= 400 && res.status < 500 && res.status !== 429) break; // bad request: do not retry
        continue;
      }
      const json = await res.json();
      if (!json?.properties?.parameter) throw new Error(`no parameter block: ${JSON.stringify(json).slice(0, 300)}`);
      return json;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`NASA POWER failed for ${name} (${lat}, ${lon}) after ${RETRIES + 1} tries: ${lastErr?.message ?? lastErr}`);
}

// ---------- FAO-56 helpers (Allen et al. 1998) ----------
const e0 = (t) => 0.6108 * Math.exp((17.27 * t) / (t + 237.3)); // eq. 11, kPa
const delta = (t) => (4098 * e0(t)) / (t + 237.3) ** 2; // eq. 13
const SIGMA = 4.903e-9; // MJ K^-4 m^-2 day^-1

/** Extraterrestrial radiation Ra (MJ m^-2 day^-1) for the middle of a month, eq. 21 with J = INT(30.4M - 15). */
function ra(latDeg, month) {
  const J = Math.floor(30.4 * month - 15);
  const phi = (latDeg * Math.PI) / 180;
  const dr = 1 + 0.033 * Math.cos(((2 * Math.PI) / 365) * J); // eq. 23
  const dec = 0.409 * Math.sin(((2 * Math.PI) / 365) * J - 1.39); // eq. 24
  const ws = Math.acos(-Math.tan(phi) * Math.tan(dec)); // eq. 25
  return ((24 * 60) / Math.PI) * 0.082 * dr * (ws * Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.sin(ws));
}

/** Monthly ET0 in mm/day by FAO-56 Penman-Monteith (eq. 6). */
function et0Day({ tMax, tMin, tPrev, rs, u2, tDew, z, lat, month }) {
  const t = (tMax + tMin) / 2;
  const P = 101.3 * ((293 - 0.0065 * z) / 293) ** 5.26; // eq. 7
  const gamma = 0.665e-3 * P; // eq. 8
  const es = (e0(tMax) + e0(tMin)) / 2; // eq. 12
  const ea = Math.min(e0(tDew), es); // eq. 14
  const Ra = ra(lat, month);
  const rso = (0.75 + 2e-5 * z) * Ra; // eq. 37
  const rsRso = Math.min(rs / rso, 1);
  const rns = (1 - 0.23) * rs; // eq. 38
  const rnl = SIGMA * (((tMax + 273.16) ** 4 + (tMin + 273.16) ** 4) / 2) * (0.34 - 0.14 * Math.sqrt(ea)) * (1.35 * rsRso - 0.35); // eq. 39
  const rn = rns - rnl; // eq. 40
  const G = 0.14 * (t - tPrev); // eq. 44
  const d = delta(t);
  const et0 = (0.408 * d * (rn - G) + gamma * (900 / (t + 273)) * u2 * (es - ea)) / (d + gamma * (1 + 0.34 * u2));
  return Math.max(et0, 0);
}

const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function summarise(name, info, json) {
  const p = json.properties.parameter;
  const fill = json.header?.fill_value ?? -999;
  const z = json.geometry.coordinates[2];
  const get = (k, y, m) => {
    const v = p[k]?.[`${y}${String(m).padStart(2, "0")}`];
    return typeof v === "number" && v !== fill && v > -900 ? v : null;
  };
  const tMeanOf = (y, m) => {
    const a = get("T2M_MAX_AVG", y, m);
    const b = get("T2M_MIN_AVG", y, m);
    return a == null || b == null ? null : (a + b) / 2;
  };

  const months = [];
  const gaps = [];
  for (let m = 1; m <= 12; m++) {
    const tx = [], tn = [], rain = [], et = [];
    let hot = 0, hotN = 0;
    for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
      const tMax = get("T2M_MAX_AVG", y, m);
      const tMin = get("T2M_MIN_AVG", y, m);
      const pr = get("PRECTOTCORR_SUM", y, m);
      if (tMax != null) { tx.push(tMax); hotN++; if (tMax >= HOT_MAX_C) hot++; }
      if (tMin != null) tn.push(tMin);
      if (pr != null) rain.push(pr);
      const rs = get("ALLSKY_SFC_SW_DWN", y, m);
      const u2 = get("WS2M", y, m);
      const tDew = get("T2MDEW", y, m);
      const tPrev = m === 1 ? tMeanOf(y - 1, 12) : tMeanOf(y, m - 1);
      if (tMax != null && tMin != null && rs != null && u2 != null && tDew != null && tPrev != null) {
        et.push(et0Day({ tMax, tMin, tPrev, rs, u2, tDew, z, lat: info.lat, month: m }) * daysIn(y, m));
      }
    }
    const want = LAST_YEAR - FIRST_YEAR + 1;
    for (const [label, arr] of [["tMax", tx], ["tMin", tn], ["rain", rain], ["et0", et]]) {
      if (arr.length < want) gaps.push(`${label} m${m}: ${arr.length}/${want} years`);
      if (arr.length < 20) throw new Error(`${name}: too few years for ${label} in month ${m} (${arr.length})`);
    }
    months.push({
      m,
      tMax: r1(mean(tx)),
      tMin: r1(mean(tn)),
      rainMm: r1(mean(rain)),
      rainP20Mm: r1(percentile(rain, 0.2)),
      rainP80Mm: r1(percentile(rain, 0.8)),
      et0Mm: r1(mean(et)),
      hotYearsPct: Math.round((100 * hot) / hotN),
    });
  }
  if (gaps.length) console.warn(`  ${name}: missing values -> ${gaps.join("; ")}`);
  return { lat: info.lat, lon: info.lon, elevationM: Math.round(z), months };
}

async function main() {
  const districts = {};
  const failed = [];
  const names = Object.keys(DISTRICTS);
  for (const [i, name] of names.entries()) {
    const info = DISTRICTS[name];
    process.stdout.write(`[${i + 1}/${names.length}] ${name} (${info.hq}) ... `);
    try {
      const json = await fetchPoint(name, info);
      districts[name] = summarise(name, info, json);
      const d = districts[name];
      const annual = d.months.reduce((a, x) => a + x.rainMm, 0);
      console.log(`ok  rain ${Math.round(annual)} mm/yr, May max ${d.months[4].tMax} C, ET0 ${Math.round(d.months.reduce((a, x) => a + x.et0Mm, 0))} mm/yr`);
    } catch (err) {
      console.log("FAILED");
      console.error(`  ${err.message}`);
      failed.push(name);
    }
    if (i < names.length - 1) await sleep(PAUSE_MS);
  }
  if (failed.length) {
    console.error(`\n${failed.length} location(s) failed: ${failed.join(", ")}. Nothing written; re-run later.`);
    process.exit(1);
  }

  const out = {
    version: 1,
    generated: new Date().toISOString(),
    period: `${FIRST_YEAR}-${LAST_YEAR}`,
    source: {
      title: "NASA POWER Monthly & Annual point API (v2, community AG): MERRA-2 meteorology, CERES/GEWEX solar",
      url: "https://power.larc.nasa.gov/docs/services/api/temporal/monthly/",
      note: "gridded reanalysis/satellite estimates, ~0.5° grid (solar ~1°); not station observations. Values are for the grid cell around each district headquarters town, so hill towns and coastal towns can differ from their own station.",
    },
    method:
      `For each district headquarters point, NASA POWER monthly values for ${FIRST_YEAR - 1}-${LAST_YEAR} were downloaded ` +
      `(T2M_MAX_AVG, T2M_MIN_AVG = monthly means of daily max/min; PRECTOTCORR_SUM = bias-corrected monthly precipitation total; ` +
      `ALLSKY_SFC_SW_DWN; WS2M; T2MDEW; elevation from the response). Normals are plain means over the ${LAST_YEAR - FIRST_YEAR + 1} years ` +
      `${FIRST_YEAR}-${LAST_YEAR} (${FIRST_YEAR - 1} is used only for the January soil heat flux). rainP20Mm/rainP80Mm are the 20th/80th ` +
      `percentiles of each month's 30 totals (linear interpolation between order statistics, Hyndman-Fan type 7). hotYearsPct is the share ` +
      `of years in which that month's mean daily maximum was >= ${HOT_MAX_C} °C. et0Mm is FAO-56 Penman-Monteith reference ET (Allen et al. 1998, ` +
      `eq. 6) computed for every year-month from monthly means — T = (Tmax+Tmin)/2, es from eq. 12, ea from dew point (eq. 14), Rn = 0.77·Rs − Rnl ` +
      `with Rso = (0.75 + 2e-5·z)·Ra at mid-month (eqs. 21, 37, 39), G = 0.14·(T_month − T_previous month) (eq. 44), u2 = WS2M — ` +
      `multiplied by the days in that month, then averaged over the 30 years.`,
    districts,
  };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(`\nWrote ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
