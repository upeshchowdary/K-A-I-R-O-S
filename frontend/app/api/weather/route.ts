/**
 * Same-origin live weather. Open-Meteo (CC BY 4.0, non-commercial hosted tier) + GDACS events + airport METAR (NOAA).
 * Cached server-side so visitors share one upstream call.
 */
import { AP_BOUNDS, DEFAULT_POINT, normaliseAlerts, normaliseForecast, normaliseModels, normaliseStation, openMeteoUrls, STATION, type LiveWeather } from "@/lib/weather";

const GDACS = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC,FL,DR&country=India";

/** The forecast is worth waiting for. Warnings, other models and the airport come with it only if they are quick: slow ones must not hold it back. */
const MAIN_MS = 15_000, SIDE_MS = 6_000;
async function get(url: string, revalidate: number, ms = SIDE_MS): Promise<unknown> {
  const res = await fetch(url, { next: { revalidate }, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

function coordinate(value: string | null, fallback: number, min: number, max: number): number | null {
  if (value === null) return fallback;
  const n = Number(value);
  return value.trim() && n >= min && n <= max ? Math.round(n * 100) / 100 : null; // a kilometre: the forecast grid is far coarser, and neighbours share one question
}

/** Forecasts change by the hour: neighbours share one answer for ten minutes, and for half an hour more an old one is shown while a new one is fetched. It carries its own times. */
const KEEP = "public, max-age=0, s-maxage=600, stale-while-revalidate=1800";

export async function GET(request: Request): Promise<Response> {
  const q = new URL(request.url).searchParams;
  const lat = coordinate(q.get("lat"), DEFAULT_POINT.lat, AP_BOUNDS.minLat, AP_BOUNDS.maxLat);
  const lon = coordinate(q.get("lon"), DEFAULT_POINT.lon, AP_BOUNDS.minLon, AP_BOUNDS.maxLon);
  if (lat === null || lon === null) return Response.json({ error: "Point is outside Andhra Pradesh" }, { status: 400 });

  const { forecast, models } = openMeteoUrls(lat, lon);
  const metar = `https://aviationweather.gov/api/data/metar?ids=${STATION.id}&format=json&hours=3`;
  const [main, compare, events, station] = await Promise.allSettled([get(forecast, 900, MAIN_MS), get(models, 3600), get(GDACS, 1800, 10_000), get(metar, 600)]);
  const side: Pick<LiveWeather, "models" | "modelsOk" | "alerts" | "alertsOk" | "station"> = { models: [], modelsOk: false, alerts: [], alertsOk: false, station: null };
  if (station.status === "fulfilled") try { side.station = normaliseStation(station.value, { lat, lon }, new Date()); } catch {}
  // A failed side source is reported as unavailable, never as "no alerts".
  if (compare.status === "fulfilled") try { side.models = normaliseModels(compare.value); side.modelsOk = true; } catch {}
  if (events.status === "fulfilled") try { side.alerts = normaliseAlerts(events.value, { lat, lon }); side.alertsOk = true; } catch {}
  try {
    if (main.status === "rejected") throw main.reason;
    return Response.json({ ...normaliseForecast(main.value, { lat, lon }, new Date()), ...side } satisfies LiveWeather, { headers: { "cache-control": KEEP } });
  } catch (why) {
    // free hosts share one address between many sites, and Open-Meteo counts by address: the page then asks from the visitor's own (lib/api/client.ts)
    console.warn("weather:", why instanceof Error ? why.message : "unreadable answer");
    return Response.json({ error: "Weather source unavailable", side }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
