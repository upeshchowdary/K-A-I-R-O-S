"use client";
import Link from "next/link";
import { useI18n, fmt } from "@/lib/i18n";
import { useLiveWeather } from "@/lib/data/live";
import { advisories, DEFAULT_POINT } from "@/lib/weather";
import { formatDateTime, formatDay, formatNumber } from "@/lib/format";
import { Notice } from "@/components/ui/primitives";

/**
 * Live weather for Today, set as an instrument reading: the measured airport temperature when one is
 * recent and near, otherwise the model estimate, always with its source and time. A computed advisory,
 * if any, sits under the reading.
 */
export function LiveWeatherNow() {
  const { d } = useI18n();
  const t = d.farm.weather;
  const { data, status } = useLiveWeather(DEFAULT_POINT.lat, DEFAULT_POINT.lon);
  if (!data) {
    return (
      <div className="wx-inst" aria-busy={status === "loading"}>
        <p className="stamp">{t.live}</p>
        <p className={status === "error" ? "meta" : "sr-only"} role="status">{status === "error" ? t.unavailable : d.common.loading}</p>
        {status !== "error" && <div className="wx-skel" aria-hidden><i /><span><i /><i /><i /></span><i /></div>}
      </div>
    );
  }
  const first = advisories(data.days, data.today)[0];
  const measured = data.station;
  const temp = measured ? measured.tempC : data.current.tempC;
  const time = measured ? measured.time : data.current.time;
  const humidity = measured?.humidity ?? data.current.humidity;
  const wind = measured?.windKmh ?? data.current.windKmh;
  const value = (v: number | null, unit: string, digits = 0) => (v === null ? t.missingObs : `${formatNumber(v, "en", digits)} ${unit}`);
  const today = data.days.find((x) => x.date === data.today);
  return (
    <section className="wx-inst" aria-labelledby="wx-inst-h">
      <p className="stamp" id="wx-inst-h"><span className="wx-live" aria-hidden />{t.live} · {formatDateTime(time, "en")}</p>
      <p className="wx-temp num">{temp === null ? t.missingObs : <>{formatNumber(temp, "en", 0)}<span>°C</span></>}</p>
      <dl className="wx-dl">
        <div><dt>{t.humidity}</dt><dd className="num">{value(humidity, "%")}</dd></div>
        <div><dt>{t.wind}</dt><dd className="num">{value(wind, "km/h")}</dd></div>
        <div><dt>{t.rain}</dt><dd className="num">{value(today?.rainMm ?? null, d.units.mm, 1)}</dd></div>
      </dl>
      <p className="meta wx-src">
        {status === "error" ? `${t.stale} ` : ""}
        {measured ? fmt(t.station, { km: measured.distanceKm }) : fmt(t.place, { lat: formatNumber(data.point.lat, "en", 3), lon: formatNumber(data.point.lon, "en", 3) })}
        {" · "}<Link className="link" href="/app/farm/weather">{d.maps.openWeather}</Link>
      </p>
      {first && (
        <Notice tone="warn" title={`${formatDay(first.date, "en")}: ${t.advisory[first.kind]} (${formatNumber(first.value, "en", 1)})`}>
          <p className="meta" style={{ margin: 0 }}>{t.computedNote}</p>
        </Notice>
      )}
    </section>
  );
}
