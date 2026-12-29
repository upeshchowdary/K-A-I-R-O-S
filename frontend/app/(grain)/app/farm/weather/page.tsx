import type { Metadata } from "next";
import { Weather } from "@/inside/farm/Weather";
import { AP_BOUNDS } from "@/lib/weather";

export const metadata: Metadata = { title: "Weather | KAIROS" };
/** A place from a link counts only when it lies in Andhra Pradesh. */
const within = (v: string | undefined, min: number, max: number) => { const n = Number(v); return v?.trim() && n >= min && n <= max ? Math.round(n * 1000) / 1000 : undefined; };
export default async function Page({ searchParams }: { searchParams: Promise<{ lat?: string; lon?: string }> }) {
  const q = await searchParams, lat = within(q.lat, AP_BOUNDS.minLat, AP_BOUNDS.maxLat), lon = within(q.lon, AP_BOUNDS.minLon, AP_BOUNDS.maxLon);
  return lat !== undefined && lon !== undefined ? <Weather key={`${lat},${lon}`} lat={lat} lon={lon} /> : <Weather />;
}
