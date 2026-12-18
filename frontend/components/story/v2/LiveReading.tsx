"use client";
/** One-line live reading for the overview film: temperature now, where it was measured and when. */
import { fmt, useI18n } from "@/lib/i18n";
import { useLiveWeather } from "@/lib/data/live";
import { DEFAULT_POINT } from "@/lib/weather";
import { formatDateTime, formatNumber } from "@/lib/format";
import "@/styles/v2.css";

export function LiveReading({ className = "film-live" }: { className?: string }) {
  const { d } = useI18n();
  const t = d.farm.weather;
  const { data } = useLiveWeather(DEFAULT_POINT.lat, DEFAULT_POINT.lon);
  if (!data) return null;
  const st = data.station;
  const temp = st ? st.tempC : data.current.tempC;
  const time = st ? st.time : data.current.time;
  if (temp === null) return null;
  return (
    <p className={className} role="status">
      <span className="wx-live" aria-hidden />
      <span>{t.live}</span>
      <b className="num">{formatNumber(temp, "en", 0)} °C</b>
      <span>{st ? fmt(t.station, { km: st.distanceKm }) : fmt(t.place, { lat: formatNumber(data.point.lat, "en", 3), lon: formatNumber(data.point.lon, "en", 3) })} · {formatDateTime(time, "en")}</span>
    </p>
  );
}
