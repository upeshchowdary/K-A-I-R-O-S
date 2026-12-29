import { NextResponse } from "next/server";
import { pointOf } from "@/lib/maps/server/point";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const [lon, lat] = pointOf(searchParams);
  if (lon === undefined || lat === undefined) {
    return NextResponse.json({ error: "Valid lat (-85..85) and lon (-180..180) required" }, { status: 400 });
  }

  const where = `latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&timezone=auto`;
  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?${where}&past_days=7&forecast_days=10` +
    `&hourly=temperature_2m,precipitation,precipitation_probability,wind_speed_10m&forecast_hours=48&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant,shortwave_radiation_sum,et0_fao_evapotranspiration`;

  const [omRes] = await Promise.allSettled([
    fetch(forecastUrl, { next: { revalidate: 900 }, signal: AbortSignal.timeout(10_000) }).then(async (r) => (r.ok ? r.json() : null)),
  ]);

  const om =
    omRes.status === "fulfilled" && omRes.value
      ? (omRes.value as {
          timezone?: string;
          elevation?: number;
          current?: {
            time: string;
            temperature_2m?: number;
            relative_humidity_2m?: number;
            precipitation?: number;
            wind_speed_10m?: number;
            wind_direction_10m?: number;
            wind_gusts_10m?: number;
          };
          daily?: {
            time?: string[];
            temperature_2m_max?: (number | null)[];
            temperature_2m_min?: (number | null)[];
            precipitation_sum?: (number | null)[];
            precipitation_probability_max?: (number | null)[];
            wind_speed_10m_max?: (number | null)[];
            wind_direction_10m_dominant?: (number | null)[];
            shortwave_radiation_sum?: (number | null)[];
            et0_fao_evapotranspiration?: (number | null)[];
          };
          hourly?: {
            time?: string[];
            temperature_2m?: (number | null)[];
            precipitation?: (number | null)[];
            precipitation_probability?: (number | null)[];
            wind_speed_10m?: (number | null)[];
          };
        })
      : null;

  if (!om || !om.current) {
    return NextResponse.json({ error: "Weather source unavailable" }, { status: 502 });
  }

  const daily = (om.daily?.time ?? []).map((date, idx) => ({
    date,
    tMaxC: om.daily?.temperature_2m_max?.[idx] ?? null,
    tMinC: om.daily?.temperature_2m_min?.[idx] ?? null,
    rainMm: om.daily?.precipitation_sum?.[idx] ?? null,
    rainProbPct: om.daily?.precipitation_probability_max?.[idx] ?? null,
    windMaxKmh: om.daily?.wind_speed_10m_max?.[idx] ?? null,
    windDirDeg: om.daily?.wind_direction_10m_dominant?.[idx] ?? null,
    solarMjM2: om.daily?.shortwave_radiation_sum?.[idx] ?? null,
    et0Mm: om.daily?.et0_fao_evapotranspiration?.[idx] ?? null,
    heatStress:
      typeof om.daily?.temperature_2m_max?.[idx] === "number" && (om.daily.temperature_2m_max[idx] ?? 0) >= 38,
  }));

  return NextResponse.json(
    {
      lat,
      lon,
      timezone: om.timezone ?? "UTC",
      // Open-Meteo's own 90 m DEM height for the point (Copernicus GLO-90); null when it is not given
      elevationM: typeof om.elevation === "number" && Number.isFinite(om.elevation) ? Math.round(om.elevation) : null,
      source: "Open-Meteo (GFS / ECMWF IFS seamless ~11–25 km)",
      resolutionNote: "Gridded weather forecast/analysis (~11–25 km); does not capture hyper-local field microclimate.",
      current: {
        time: om.current.time,
        tempC: om.current.temperature_2m ?? null,
        humidityPct: om.current.relative_humidity_2m ?? null,
        precipitationMm: om.current.precipitation ?? null,
        windKmh: om.current.wind_speed_10m ?? null,
        windDirDeg: om.current.wind_direction_10m ?? null,
        windGustKmh: om.current.wind_gusts_10m ?? null,
      },
      days: daily,
      hours: (om.hourly?.time ?? []).map((time, i) => ({
        time,
        tempC: om.hourly?.temperature_2m?.[i] ?? null,
        // rain is given for the hour that ends at its time; here an hour is known by its beginning, as in lib/weather.ts
        rainMm: om.hourly?.precipitation?.[i + 1] ?? null,
        rainProbPct: om.hourly?.precipitation_probability?.[i + 1] ?? null,
        windKmh: om.hourly?.wind_speed_10m?.[i] ?? null,
      })),
    },
    { headers: { "cache-control": "private, max-age=300" } }
  );
}
