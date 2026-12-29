/** Live weather: the shape served by /api/weather and the pure mapping from Open-Meteo / GDACS. */
import { z } from "zod";

/** Andhra Pradesh bounds: the only area the live weather route serves. */
export const AP_BOUNDS = { minLat: 12.6, maxLat: 19.9, minLon: 76.7, maxLon: 84.8 };
export const DEFAULT_POINT = { lat: 16.506, lon: 80.648 };

const num = z.number().nullable();
const day = z.object({ date: z.string(), tMin: num, tMax: num, rainMm: num, rainProb: num, windKmh: num });
export const liveWeatherSchema = z.object({
  fetchedAt: z.string(),
  point: z.object({ lat: z.number(), lon: z.number(), gridLat: z.number(), gridLon: z.number(), elevationM: z.number() }),
  current: z.object({ time: z.string(), tempC: num, humidity: num, rainMm: num, windKmh: num, gustKmh: num, cloudPct: num.optional() }),
  hourly: z.array(z.object({ time: z.string(), tempC: num, rainMm: num, rainProb: num, windKmh: num.optional(), cloudPct: num.optional() })),
  today: z.string(),
  days: z.array(day),
  models: z.array(z.object({ date: z.string(), ecmwfMax: num, gfsMax: num, ecmwfRain: num, gfsRain: num })),
  alerts: z.array(z.object({ id: z.string(), level: z.string(), title: z.string(), from: z.string(), to: z.string(), url: z.string() })),
  alertsOk: z.boolean(),
  station: z.object({ distanceKm: z.number(), time: z.string(), tempC: z.number(), humidity: num, windKmh: num }).nullable(),
  modelsOk: z.boolean(),
});
export type LiveWeather = z.infer<typeof liveWeatherSchema>;
export type LiveDay = z.infer<typeof day>;

const series = z.array(z.number().nullable());
const times = z.array(z.string());
const forecastSchema = z.object({
  latitude: z.number(), longitude: z.number(), elevation: z.number(),
  current: z.object({ time: z.string(), temperature_2m: num, relative_humidity_2m: num, precipitation: num, wind_speed_10m: num, wind_gusts_10m: num, cloud_cover: num.optional() }),
  hourly: z.object({ time: times, temperature_2m: series, precipitation: series, precipitation_probability: series, wind_speed_10m: series.optional(), cloud_cover: series.optional() }),
  daily: z.object({ time: times, temperature_2m_max: series, temperature_2m_min: series, precipitation_sum: series, precipitation_probability_max: series, wind_speed_10m_max: series }),
});
const modelSchema = z.object({
  daily: z.object({ time: times, temperature_2m_max_ecmwf_ifs025: series, temperature_2m_max_gfs_seamless: series, precipitation_sum_ecmwf_ifs025: series, precipitation_sum_gfs_seamless: series }),
});

/** Open-Meteo is asked for Asia/Kolkata wall-clock times, which carry no offset. */
const ist = (t: string) => `${t}:00+05:30`;

/** The two questions to Open-Meteo, asked by the server, or by the visitor's browser when the server's shared address is refused. */
export function openMeteoUrls(lat: number, lon: number): { forecast: string; models: string } {
  const base = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=Asia%2FKolkata`;
  return {
    forecast: `${base}&past_days=7&forecast_days=10&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_gusts_10m,cloud_cover&hourly=temperature_2m,precipitation,precipitation_probability,wind_speed_10m,cloud_cover`,
    models: `${base}&forecast_days=7&daily=temperature_2m_max,precipitation_sum&models=ecmwf_ifs025,gfs_seamless`,
  };
}

export function normaliseForecast(raw: unknown, point: { lat: number; lon: number }, now: Date): Omit<LiveWeather, "models" | "modelsOk" | "alerts" | "alertsOk" | "station"> {
  const f = forecastSchema.parse(raw);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
  const hourAgo = now.getTime() - 3_600_000;
  const h = f.hourly, d = f.daily, c = f.current;
  // Open-Meteo gives rain for the hour that ENDS at its time. Here an hour is known by its beginning, so its rain stands one place later.
  return {
    fetchedAt: now.toISOString(),
    point: { ...point, gridLat: f.latitude, gridLon: f.longitude, elevationM: f.elevation },
    current: { time: ist(c.time), tempC: c.temperature_2m, humidity: c.relative_humidity_2m, rainMm: c.precipitation, windKmh: c.wind_speed_10m, gustKmh: c.wind_gusts_10m, cloudPct: c.cloud_cover ?? null },
    hourly: h.time
      .map((t, i) => ({ time: ist(t), tempC: h.temperature_2m[i] ?? null, rainMm: h.precipitation[i + 1] ?? null, rainProb: h.precipitation_probability[i + 1] ?? null, windKmh: h.wind_speed_10m?.[i] ?? null, cloudPct: h.cloud_cover?.[i] ?? null }))
      .filter((x) => Date.parse(x.time) > hourAgo)
      .slice(0, 48),
    today,
    days: d.time.map((date, i) => ({
      date,
      tMin: d.temperature_2m_min[i] ?? null, tMax: d.temperature_2m_max[i] ?? null,
      rainMm: d.precipitation_sum[i] ?? null, rainProb: d.precipitation_probability_max[i] ?? null,
      windKmh: d.wind_speed_10m_max[i] ?? null,
    })),
  };
}

export function normaliseModels(raw: unknown): LiveWeather["models"] {
  const d = modelSchema.parse(raw).daily;
  return d.time.map((date, i) => ({
    date,
    ecmwfMax: d.temperature_2m_max_ecmwf_ifs025[i] ?? null, gfsMax: d.temperature_2m_max_gfs_seamless[i] ?? null,
    ecmwfRain: d.precipitation_sum_ecmwf_ifs025[i] ?? null, gfsRain: d.precipitation_sum_gfs_seamless[i] ?? null,
  }));
}

/** Vijayawada airport (VOBZ): the measured reading, offered only near the airport and while recent. */
export const STATION = { id: "VOBZ", lat: 16.53, lon: 80.797 };
const metarSchema = z.array(z.object({ obsTime: z.number(), temp: z.number().nullish(), dewp: z.number().nullish(), wspd: z.number().nullish() }));

export function normaliseStation(raw: unknown, point: { lat: number; lon: number }, now: Date): LiveWeather["station"] {
  const distanceKm = Math.round(Math.hypot(point.lat - STATION.lat, (point.lon - STATION.lon) * Math.cos((point.lat * Math.PI) / 180)) * 111);
  const latest = metarSchema.parse(raw).sort((a, b) => b.obsTime - a.obsTime)[0];
  if (distanceKm > 50 || !latest || latest.temp == null || now.getTime() / 1000 - latest.obsTime > 3 * 3600) return null;
  const vapour = (t: number) => Math.exp((17.625 * t) / (243.04 + t));
  return {
    distanceKm, time: new Date(latest.obsTime * 1000).toISOString(), tempC: latest.temp,
    humidity: latest.dewp == null ? null : Math.round((100 * vapour(latest.dewp)) / vapour(latest.temp)),
    windKmh: latest.wspd == null ? null : Math.round(latest.wspd * 1.852),
  };
}

const gdacsSchema = z.object({
  features: z.array(z.object({
    geometry: z.object({ coordinates: z.array(z.unknown()) }).nullable(),
    properties: z.object({
      eventtype: z.string(), eventid: z.number(), alertlevel: z.string(), name: z.string(), iscurrent: z.string(),
      fromdate: z.string(), todate: z.string(), url: z.object({ report: z.string() }),
    }),
  })).default([]),
});

/** Current GDACS events: droughts are country-wide records; cyclones and floods must be within ~600 km. */
export function normaliseAlerts(raw: unknown, point: { lat: number; lon: number }): LiveWeather["alerts"] {
  return gdacsSchema.parse(raw).features.flatMap(({ geometry, properties: p }) => {
    if (p.iscurrent !== "true") return [];
    const [lon, lat] = geometry?.coordinates ?? [];
    const near = typeof lon === "number" && typeof lat === "number" && Math.hypot(lat - point.lat, (lon - point.lon) * Math.cos((point.lat * Math.PI) / 180)) * 111 <= 600;
    if (p.eventtype !== "DR" && !near) return [];
    const url = p.url.report.startsWith("https://www.gdacs.org/") ? p.url.report : "https://www.gdacs.org/";
    return [{ id: `${p.eventtype}-${p.eventid}`, level: p.alertlevel, title: p.name, from: `${p.fromdate}Z`, to: `${p.todate}Z`, url }];
  });
}

export type Advisory = { date: string; kind: "veryHeavyRain" | "heavyRain" | "heat" | "wind"; value: number };

/** Computed from the forecast (IMD rainfall categories; 40 °C heat; 40 km/h wind). Not official warnings. */
export function advisories(days: LiveDay[], today: string): Advisory[] {
  return days.filter((d) => d.date >= today).flatMap((d) => {
    const out: Advisory[] = [];
    if ((d.rainMm ?? 0) >= 115.6) out.push({ date: d.date, kind: "veryHeavyRain", value: d.rainMm! });
    else if ((d.rainMm ?? 0) >= 64.5) out.push({ date: d.date, kind: "heavyRain", value: d.rainMm! });
    if ((d.tMax ?? 0) >= 40) out.push({ date: d.date, kind: "heat", value: d.tMax! });
    if ((d.windKmh ?? 0) >= 40) out.push({ date: d.date, kind: "wind", value: d.windKmh! });
    return out;
  });
}
