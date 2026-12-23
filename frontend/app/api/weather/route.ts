/**
 * Same-origin live weather. Open-Meteo (CC BY 4.0, non-commercial hosted tier) + GDACS events + airport METAR (NOAA).
 * Cached server-side so visitors share one upstream call.
 */
import { AP_BOUNDS, DEFAULT_POINT, normaliseAlerts, normaliseForecast, normaliseModels, normaliseStation, STATION, type LiveWeather } from "@/lib/weather";

const OPEN_METEO = "https://api.open-meteo.com/v1/forecast";
const GDACS = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC,FL,DR&country=India";

async function get(url: string, revalidate: number): Promise<unknown> {
  const res = await fetch(url, { next: { revalidate }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`upstream ${res.status}`);
  return res.json();
}

function coordinate(value: string | null, fallback: number, min: number, max: number): number | null {
  if (value === null) return fallback;
  const n = Number(value);
  return value.trim() && n >= min && n <= max ? Math.round(n * 1000) / 1000 : null;
}

export async function GET(request: Request): Promise<Response> {
  const q = new URL(request.url).searchParams;
  const lat = coordinate(q.get("lat"), DEFAULT_POINT.lat, AP_BOUNDS.minLat, AP_BOUNDS.maxLat);
  const lon = coordinate(q.get("lon"), DEFAULT_POINT.lon, AP_BOUNDS.minLon, AP_BOUNDS.maxLon);
  if (lat === null || lon === null) return Response.json({ error: "Point is outside Andhra Pradesh" }, { status: 400 });

  const where = `latitude=${lat}&longitude=${lon}&timezone=Asia%2FKolkata`;
  const daily = "temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max";
  const forecast = `${OPEN_METEO}?${where}&past_days=7&forecast_days=10&daily=${daily}` +
    "&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_gusts_10m,cloud_cover" +
    "&hourly=temperature_2m,precipitation,precipitation_probability,wind_speed_10m,cloud_cover";
  const models = `${OPEN_METEO}?${where}&forecast_days=7&daily=temperature_2m_max,precipitation_sum&models=ecmwf_ifs025,gfs_seamless`;

  const metar = `https://aviationweather.gov/api/data/metar?ids=${STATION.id}&format=json&hours=3`;
  const [main, compare, events, station] = await Promise.allSettled([get(forecast, 900), get(models, 3600), get(GDACS, 1800), get(metar, 600)]);
  try {
    if (main.status === "rejected") throw main.reason;
    const body: LiveWeather = { ...normaliseForecast(main.value, { lat, lon }, new Date()), models: [], modelsOk: false, alerts: [], alertsOk: false, station: null };
    if (station.status === "fulfilled") try { body.station = normaliseStation(station.value, { lat, lon }, new Date()); } catch {}
    // A failed side source is reported as unavailable, never as "no alerts".
    if (compare.status === "fulfilled") try { body.models = normaliseModels(compare.value); body.modelsOk = true; } catch {}
    if (events.status === "fulfilled") try { body.alerts = normaliseAlerts(events.value, { lat, lon }); body.alertsOk = true; } catch {}
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "Weather source unavailable" }, { status: 502 });
  }
}
