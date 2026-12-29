import { readFileSync } from "node:fs";
import https from "node:https";
import { join } from "node:path";
import tls from "node:tls";
import { isStale, usdaTexture } from "../agro";
import { AP_DISTRICTS, matchApDistrict } from "../apRegistry";
import { findDistrictByPoint } from "../district";
import { haversineKm } from "../geometry";
import type { AirQualityStation, GroundwaterStation, SoilProfile } from "../types";
import { cached } from "./cache";
import { readMapEnv } from "./env";
import { reverseDistrictLookup } from "./geo";

const WRIS_WAIT = 12_000;
const HOUR = 3_600_000, SOON = 2 * 60_000;
let indiaWrisAgent: https.Agent | null = null;
function getIndiaWrisAgent(): https.Agent {
  if (indiaWrisAgent) return indiaWrisAgent;
  const pemPath = join(/*turbopackIgnore: true*/ process.cwd(), "lib", "maps", "server", "sectigo-r36.pem");
  let extraCa = "";
  try {
    extraCa = readFileSync(pemPath, "utf8");
  } catch {
    // Fallback cleanly to standard root certificates.
  }
  indiaWrisAgent = new https.Agent({
    ca: extraCa ? [...tls.rootCertificates, extraCa] : undefined,
    rejectUnauthorized: true,
    keepAlive: true,
  });
  return indiaWrisAgent;
}

function postIndiaWrisJson(urlStr: string): Promise<{ statusCode: number; data?: unknown[] }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const req = https.request(
      url,
      {
        method: "POST",
        agent: getIndiaWrisAgent(),
        headers: { Accept: "application/json", "Content-Length": "0" },
        // the whole answer, not only its first word: this service often accepts a question and then says nothing
        signal: AbortSignal.timeout(WRIS_WAIT),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { statusCode?: number; data?: unknown[] };
            resolve({ statusCode: res.statusCode ?? 200, data: parsed.data ?? [] });
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

export async function fetchGroundwaterStations(opts: {
  lon: number;
  lat: number;
  state?: string;
  district?: string;
}): Promise<{
  stations: GroundwaterStation[];
  state: string;
  district: string;
  source: string;
  disclaimer: string;
  error?: string;
}> {
  let state = opts.state?.trim() ?? "";
  let district = opts.district?.trim() ?? "";
  if (!state || !district) {
    const rev = await reverseDistrictLookup(opts.lon, opts.lat);
    if (rev) {
      state = state || rev.state;
      district = district || rev.district;
    }
  }
  const apLocal = findDistrictByPoint(opts.lon, opts.lat);
  if (!state && apLocal) state = "Andhra Pradesh";
  if (!district && apLocal) district = apLocal.name;
  if (!state) state = "India";

  const cleanDist = district.replace(/\s+district$/i, "").trim();
  const apSpec = matchApDistrict(cleanDist) ?? apLocal;
  // Nearest wells often sit across a district line, so ask the neighbouring districts too.
  const neighbours = apSpec
    ? AP_DISTRICTS.filter((d) => d !== apSpec && haversineKm(d.labelCenter, [opts.lon, opts.lat]) < 75).map((d) => d.name)
    : [];
  const candidateDistricts = [...new Set([...(apSpec?.wrisDistricts ?? (cleanDist ? [cleanDist] : [])), ...neighbours])];
  const key = `gw:${state.toLowerCase()}:${candidateDistricts.join(",").toLowerCase()}`;

  const { stations: baseStations } = await cached(key, (x) => (x.silent ? SOON : 6 * HOUR), async () => {
    const end = new Date();
    const start = new Date(end.getTime() - 730 * 86_400_000);
    const startStr = start.toISOString().slice(0, 10);
    const endStr = end.toISOString().slice(0, 10);

    // all districts at once: one after another they took more than a minute when the service was slow
    const answers = await Promise.all(candidateDistricts.map(async (candidateDist): Promise<Record<string, unknown>[] | null> => {
      const url = new URL("https://indiawris.gov.in/Dataset/Ground%20Water%20Level");
      url.searchParams.set("stateName", state);
      url.searchParams.set("districtName", candidateDist);
      url.searchParams.set("agencyName", "CGWB");
      url.searchParams.set("startdate", startStr);
      url.searchParams.set("enddate", endStr);
      url.searchParams.set("download", "false");
      url.searchParams.set("page", "0");
      url.searchParams.set("size", "400");
      try {
        const res = await postIndiaWrisJson(url.toString());
        if (res.statusCode >= 500) return null;
        return Array.isArray(res.data) ? res.data.filter((item): item is Record<string, unknown> => !!item && typeof item === "object") : [];
      } catch {
        return null;
      }
    }));
    const rows = answers.flatMap((a) => a ?? []);

    const byCode = new Map<
      string,
      {
        stationCode: string;
        stationName: string;
        agencyName: string;
        state: string;
        district: string;
        lat: number;
        lon: number;
        readings: { date: string; depthM: number }[];
      }
    >();

    for (const r of rows) {
      const code = String(r.stationCode ?? "");
      const lat = Number(r.latitude);
      const lon = Number(r.longitude);
      const val = Number(r.dataValue);
      const dt = String(r.dataTime ?? "").slice(0, 10);
      if (!code || !Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(val) || !dt) continue;
      let st = byCode.get(code);
      if (!st) {
        st = {
          stationCode: code,
          stationName: String(r.stationName ?? code),
          agencyName: String(r.agencyName ?? "CGWB"),
          state: String(r.state ?? state),
          district: String(r.district ?? cleanDist),
          lat,
          lon,
          readings: [],
        };
        byCode.set(code, st);
      }
      // India-WRIS stores depth below ground level as negative values (e.g. -3.44 m -> 3.44 m bgl)
      const depthM = Math.round(Math.abs(val) * 100) / 100;
      if (!st.readings.some((x) => x.date === dt)) {
        st.readings.push({ date: dt, depthM });
      }
    }

    const stations = [...byCode.values()].map((st) => {
      const sorted = st.readings.sort((a, b) => a.date.localeCompare(b.date)).slice(-24);
      const latest = sorted.at(-1) ?? null;
      // Compare with the reading closest to one year earlier (same season), never across seasons.
      const yearAgo = latest ? Date.parse(latest.date) - 365 * 86_400_000 : 0;
      const prev = latest
        ? sorted
            .filter((r) => Math.abs(Date.parse(r.date) - yearAgo) <= 45 * 86_400_000)
            .sort((a, b) => Math.abs(Date.parse(a.date) - yearAgo) - Math.abs(Date.parse(b.date) - yearAgo))[0] ?? null
        : null;
      const delta = latest && prev ? Math.round((latest.depthM - prev.depthM) * 100) / 100 : null;
      const trend: GroundwaterStation["trend"] =
        delta === null ? "unknown" : delta > 0.35 ? "falling" : delta < -0.35 ? "rising" : "stable";
      return {
        stationCode: st.stationCode,
        stationName: st.stationName,
        agencyName: st.agencyName,
        state: st.state,
        district: st.district,
        lat: st.lat,
        lon: st.lon,
        latestDepthM: latest?.depthM ?? null,
        latestDate: latest?.date ?? null,
        trend,
        seasonalDeltaM: delta,
        distanceKm: null,
        classification:
          latest === null
            ? null
            : latest.depthM < 5
            ? "Shallow (< 5 m bgl)"
            : latest.depthM < 15
            ? "Moderate (5–15 m bgl)"
            : "Deep (> 15 m bgl)",
        history: sorted,
      };
    });
    return { stations, silent: answers.some((a) => a === null) };
  });

  const stations = baseStations
    .map((s) => ({
      ...s,
      distanceKm: haversineKm([opts.lon, opts.lat], [s.lon, s.lat]),
    }))
    .sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));

  const resolvedLabel = stations[0]?.district || cleanDist || "Nearby District";

  return {
    stations: stations.slice(0, 12),
    state,
    district: resolvedLabel,
    source: "Central Ground Water Board (CGWB) via India-WRIS",
    disclaimer:
      "Station readings reflect piezometer/observation well depth to water level (m below ground level). They are regional station measurements, not exact underground water depth directly beneath an unmonitored field and separate from surface water or soil moisture.",
  };
}

function indianNaqi(pm25: number | null, pm10: number | null): { score: number | null; category: string | null } {
  const subs: number[] = [];
  if (pm25 !== null && pm25 > 0) {
    const bp: [number, number, number, number][] = [
      [0, 30, 0, 50],
      [30, 60, 51, 100],
      [60, 90, 101, 200],
      [90, 120, 201, 300],
      [120, 250, 301, 400],
      [250, 500, 401, 500],
    ];
    for (const [clo, chi, ilo, ihi] of bp) {
      if (pm25 <= chi) {
        subs.push(((ihi - ilo) / (chi - clo)) * (pm25 - clo) + ilo);
        break;
      }
    }
  }
  if (pm10 !== null && pm10 > 0) {
    const bp: [number, number, number, number][] = [
      [0, 50, 0, 50],
      [50, 100, 51, 100],
      [100, 250, 101, 200],
      [250, 350, 201, 300],
      [350, 430, 301, 400],
      [430, 600, 401, 500],
    ];
    for (const [clo, chi, ilo, ihi] of bp) {
      if (pm10 <= chi) {
        subs.push(((ihi - ilo) / (chi - clo)) * (pm10 - clo) + ilo);
        break;
      }
    }
  }
  if (!subs.length) return { score: null, category: null };
  const score = Math.round(Math.max(...subs));
  const category =
    score <= 50
      ? "Good (NAQI)"
      : score <= 100
      ? "Satisfactory (NAQI)"
      : score <= 200
      ? "Moderate (NAQI)"
      : score <= 300
      ? "Poor (NAQI)"
      : score <= 400
      ? "Very Poor (NAQI)"
      : "Severe (NAQI)";
  return { score, category };
}

export async function fetchAirQuality(lon: number, lat: number): Promise<{
  stations: AirQualityStation[];
  openAqConfigured: boolean;
  openAqError?: string;
  regionalModel: {
    source: string;
    spatialCoverage: string;
    time: string;
    pm25: number | null;
    pm10: number | null;
    co: number | null;
    no2: number | null;
    so2: number | null;
    o3: number | null;
    europeanAqi: number | null;
  } | null;
}> {
  const openaqKey = readMapEnv("OPENAQ_API_KEY");
  const cacheKey = `aq:${lon.toFixed(2)},${lat.toFixed(2)}:${Boolean(openaqKey)}`;

  return cached(cacheKey, 15 * 60_000, async () => {
    const camsUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,european_aqi`;

    const camsPromise = fetch(camsUrl, { signal: AbortSignal.timeout(8_000) })
      .then(async (r) => (r.ok ? ((await r.json()) as { current?: Record<string, number | string> }) : null))
      .catch(() => null);

    let stations: AirQualityStation[] = [];
    let openAqError: string | undefined;

    if (openaqKey) {
      try {
        const locUrl = `https://api.openaq.org/v3/locations?coordinates=${lat.toFixed(4)},${lon.toFixed(4)}&radius=25000&limit=8`;
        const locRes = await fetch(locUrl, {
          headers: { "X-API-Key": openaqKey, Accept: "application/json" },
          signal: AbortSignal.timeout(9_000),
        });
        if (!locRes.ok) {
          openAqError = `OpenAQ HTTP ${locRes.status}`;
        } else {
          const locJson = (await locRes.json()) as {
            results?: {
              id: number;
              name?: string;
              locality?: string | null;
              country?: { code?: string };
              provider?: { name?: string };
              coordinates?: { latitude: number; longitude: number };
              sensors?: { id: number; parameter?: { name?: string; units?: string } }[];
              datetimeLast?: { utc?: string };
            }[];
          };

          const rawStations = locJson.results ?? [];
          stations = await Promise.all(
            rawStations.slice(0, 6).map(async (st) => {
              const sensorMap = new Map<number, { name: string; unit: string }>();
              for (const s of st.sensors ?? []) {
                if (s.id && s.parameter?.name) {
                  sensorMap.set(s.id, { name: s.parameter.name, unit: s.parameter.units ?? "" });
                }
              }
              const measurements: AirQualityStation["measurements"] = [];
              try {
                const latestRes = await fetch(`https://api.openaq.org/v3/locations/${st.id}/latest`, {
                  headers: { "X-API-Key": openaqKey },
                  signal: AbortSignal.timeout(7_000),
                });
                if (latestRes.ok) {
                  const latestJson = (await latestRes.json()) as {
                    results?: { sensorsId: number; value: number; datetime?: { utc?: string } }[];
                  };
                  for (const m of latestJson.results ?? []) {
                    const meta = sensorMap.get(m.sensorsId);
                    if (!meta || typeof m.value !== "number") continue;
                    if (!["pm25", "pm10", "co", "no2", "so2", "o3"].includes(meta.name)) continue;
                    measurements.push({
                      parameter: meta.name,
                      value: Math.round(m.value * 100) / 100,
                      unit: meta.unit,
                      lastUpdated: m.datetime?.utc ?? st.datetimeLast?.utc ?? "",
                    });
                  }
                }
              } catch {
                // Keep station card even if latest timeout happens.
              }

              const fresh = (name: string) => measurements.find((x) => x.parameter === name && !isStale(x.lastUpdated))?.value ?? null;
              const pm25 = fresh("pm25");
              const pm10 = fresh("pm10");
              const naqi = indianNaqi(pm25, pm10);
              const sLat = st.coordinates?.latitude ?? lat;
              const sLon = st.coordinates?.longitude ?? lon;
              return {
                id: st.id,
                name: st.name ?? `Station ${st.id}`,
                locality: st.locality ?? null,
                country: st.country?.code ?? "IN",
                provider: st.provider?.name ?? "OpenAQ",
                lat: sLat,
                lon: sLon,
                distanceKm: haversineKm([lon, lat], [sLon, sLat]),
                lastUpdated: st.datetimeLast?.utc ?? measurements[0]?.lastUpdated ?? null,
                naqi: naqi.score,
                naqiCategory: naqi.category,
                measurements,
              };
            })
          );
        }
      } catch (err) {
        openAqError = err instanceof Error ? err.message : "OpenAQ station fetch failed";
      }
    }

    const camsRaw = await camsPromise;
    const c = camsRaw?.current;
    const regionalModel = c
      ? {
          source: "Copernicus CAMS via Open-Meteo",
          spatialCoverage: "~40 km (0.4 deg) regional model estimate — not a direct field measurement",
          time: String(c.time ?? ""),
          pm25: typeof c.pm2_5 === "number" ? c.pm2_5 : null,
          pm10: typeof c.pm10 === "number" ? c.pm10 : null,
          co: typeof c.carbon_monoxide === "number" ? c.carbon_monoxide : null,
          no2: typeof c.nitrogen_dioxide === "number" ? c.nitrogen_dioxide : null,
          so2: typeof c.sulphur_dioxide === "number" ? c.sulphur_dioxide : null,
          o3: typeof c.ozone === "number" ? c.ozone : null,
          europeanAqi: typeof c.european_aqi === "number" ? c.european_aqi : null,
        }
      : null;

    return {
      stations: stations.sort((a, b) => {
        const aRecent = isStale(a.lastUpdated) ? 1 : 0;
        const bRecent = isStale(b.lastUpdated) ? 1 : 0;
        if (aRecent !== bRecent) return aRecent - bRecent;
        return (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999);
      }),
      openAqConfigured: Boolean(openaqKey),
      openAqError,
      regionalModel,
    };
  });
}

export async function fetchSoilProfile(lon: number, lat: number): Promise<SoilProfile> {
  const key = `soil:${lon.toFixed(3)},${lat.toFixed(3)}`;
  // an empty answer is most often a service that was busy: it must not stand for six hours
  return cached(key, (x) => (x.textureClass || x.phWater !== null ? 6 * HOUR : SOON), async () => {
    const sgUrl =
      `https://rest.isric.org/soilgrids/v2.0/properties/query?lon=${lon.toFixed(4)}&lat=${lat.toFixed(4)}` +
      `&property=soc&property=phh2o&property=sand&property=silt&property=clay&property=bdod&property=cec&depth=0-5cm&value=mean`;
    const smUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&current=soil_temperature_0cm,soil_moisture_0_to_1cm,soil_moisture_3_to_9cm`;

    const [sgRes, smRes] = await Promise.allSettled([
      fetch(sgUrl, { signal: AbortSignal.timeout(12_000) }).then(async (r) => (r.ok ? r.json() : null)),
      fetch(smUrl, { signal: AbortSignal.timeout(8_000) }).then(async (r) => (r.ok ? r.json() : null)),
    ]);

    const val = (prop: string): number | null => {
      if (sgRes.status !== "fulfilled" || !sgRes.value) return null;
      const layers = (sgRes.value as { properties?: { layers?: { name: string; unit_measure?: { d_factor?: number }; depths?: { values?: { mean?: number } }[] }[] } })
        .properties?.layers;
      const layer = layers?.find((l) => l.name === prop);
      const raw = layer?.depths?.[0]?.values?.mean;
      if (typeof raw !== "number") return null;
      const df = layer?.unit_measure?.d_factor ?? 1;
      return Math.round((raw / df) * 100) / 100;
    };

    const sand = val("sand");
    const silt = val("silt");
    const clay = val("clay");
    const smCurr = smRes.status === "fulfilled" && smRes.value ? (smRes.value as { current?: Record<string, number> }).current : undefined;

    return {
      lon,
      lat,
      resolutionM: 250,
      source: "ISRIC SoilGrids v2.0 + Open-Meteo Soil Moisture",
      licence: "CC BY 4.0",
      depthLabel: "0–5 cm",
      organicCarbonGKg: val("soc"),
      phWater: val("phh2o"),
      sandPct: sand,
      siltPct: silt,
      clayPct: clay,
      textureClass: usdaTexture(sand, silt, clay),
      bulkDensityKgDm3: val("bdod"),
      cecCmolKg: val("cec"),
      uncertaintyNote: "250 m global machine-learning soil model prediction (mean estimate).",
      soilMoistureSurfaceM3M3: typeof smCurr?.soil_moisture_0_to_1cm === "number" ? smCurr.soil_moisture_0_to_1cm : null,
      soilMoistureRootM3M3: typeof smCurr?.soil_moisture_3_to_9cm === "number" ? smCurr.soil_moisture_3_to_9cm : null,
      disclaimer:
        "Modelled SoilGrids 250 m characteristics do not replace field-specific soil lab sampling. NPK values are intentionally not fabricated.",
    };
  });
}
