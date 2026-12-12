"use client";
import { useI18n, fmt } from "@/lib/i18n";
import { useLiveWeather } from "@/lib/data/live";
import { advisories, DEFAULT_POINT } from "@/lib/weather";
import { formatDateTime, formatDay, formatNumber } from "@/lib/format";
import { Notice } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";

/** One-line live weather for Today: current reading, plus the first computed advisory if there is one. */
export function LiveWeatherNow() {
  const { d } = useI18n();
  const t = d.farm.weather;
  const { data, status } = useLiveWeather(DEFAULT_POINT.lat, DEFAULT_POINT.lon);
  if (!data) return <p role="status" className="meta">{status === "error" ? t.unavailable : d.common.loading}</p>;
  const first = advisories(data.days, data.today)[0];
  const c = data.station ? { ...data.current, tempC: data.station.tempC, time: data.station.time } : data.current;
  const value = (v: number | null, unit: string) => (v === null ? t.missingObs : `${formatNumber(v, "en", 1)} ${unit}`);
  return (
    <Notice
      tone={first ? "warn" : "info"}
      title={`${t.live}: ` + (first ? `${formatDay(first.date, "en")}: ${t.advisory[first.kind]} (${formatNumber(first.value, "en", 1)})` : `${t.now}: ${value(c.tempC, "°C")} · ${t.rain} ${value(c.rainMm, d.units.mm)}`)}
      action={<TactileButton variant="quiet" size="sm" href="/app/farm/weather">{d.maps.openWeather}</TactileButton>}
    >
      <p className="meta" style={{ margin: 0 }}>
        {status === "error" ? `${t.stale} ` : ""}{fmt(t.place, { lat: formatNumber(data.point.lat, "en", 3), lon: formatNumber(data.point.lon, "en", 3) })} · {formatDateTime(c.time, "en")} · {data.station ? fmt(t.station, { km: data.station.distanceKm }) : "Open-Meteo"}
      </p>
    </Notice>
  );
}
