"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { LiveSky } from "@/components/features/LiveSky";
import { DayRanges, HourlyChart } from "@/components/data/WeatherCharts";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { formatDay, formatDateTime, formatNumber } from "@/lib/format";
import { useFarmFields } from "@/components/features/farm";
import { Notice, Status, SectionHead } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { useLiveWeather } from "@/lib/data/live";
import { AP_BOUNDS, DEFAULT_POINT, advisories } from "@/lib/weather";
import { usePageControl } from "@/lib/assistant/store";

export default function WeatherPage() {
  return <Suspense><Weather /></Suspense>;
}

function Weather() {
  const fields = useFarmFields();
  const { d } = useI18n();
  const t = d.farm.weather;
  const sp = useSearchParams();
  const at = (key: "lat" | "lon", min: number, max: number) => {
    const n = Number(sp.get(key));
    return sp.get(key) && n >= min && n <= max ? Math.round(n * 1000) / 1000 : DEFAULT_POINT[key];
  };
  const lat = at("lat", AP_BOUNDS.minLat, AP_BOUNDS.maxLat);
  const lon = at("lon", AP_BOUNDS.minLon, AP_BOUNDS.maxLon);
  const { data, status, reload } = useLiveWeather(lat, lon);
  const [picked, setPicked] = useState("");

  usePageControl("weather", (patch) => {
    if (typeof patch.pickedDate === "string") setPicked(patch.pickedDate);
    if (patch.refresh === true) reload();
  });

  const n = (v: number | null, u: string, digits = 1) => (v === null ? t.missingObs : `${formatNumber(v, "en", digits)} ${u}`);
  const ahead = data?.days.filter((x) => x.date >= data.today) ?? [];
  const past = data?.days.filter((x) => x.date < data.today) ?? [];
  const sel = ahead.find((x) => x.date === picked) ?? ahead[0];
  const computed = data ? advisories(data.days, data.today) : [];

  return (
    <>
      <PageHeader
        actions={
          <TactileButton variant="primary" href={fields[0] ? `/app/farm/fields/${fields[0].id}` : "/app/farm/fields"}>
            {t.fieldContext}
          </TactileButton>
        }
      />
      <div className="wrap stack">
        {status === "loading" && !data && <p role="status" className="meta">{d.common.loading}</p>}
        {status === "error" && (
          <Notice tone="warn" title={data ? t.stale : t.unavailable}
            action={<TactileButton variant="secondary" size="sm" onClick={reload}><RefreshCw aria-hidden />{t.retry}</TactileButton>} />
        )}
        {data && sel && (
          <>
            <div className="wx-top">
              <div className="wx-now">
                <LiveSky point={{ lat, lon }} here />
                <section className="wx-model" aria-labelledby="w-now">
                  <div className="wx-model-head">
                    <h2 id="w-now" className="wx-h">{t.estimate}</h2>
                    <TactileButton variant="quiet" size="sm" onClick={reload}><RefreshCw aria-hidden />{t.refresh}</TactileButton>
                  </div>
                  <dl className="wx-kv">
                    <div><dt>{t.temp}</dt><dd className="num">{n(data.current.tempC, "°C")}</dd></div>
                    <div><dt>{t.humidity}</dt><dd className="num">{n(data.current.humidity, "%", 0)}</dd></div>
                    <div><dt>{t.rain}</dt><dd className="num">{n(data.current.rainMm, d.units.mm)}</dd></div>
                    <div><dt>{t.wind}</dt><dd className="num">{n(data.current.windKmh, "km/h", 0)} · {t.gust} {n(data.current.gustKmh, "km/h", 0)}</dd></div>
                  </dl>
                  <p className="meta">{fmt(t.place, { lat: formatNumber(lat, "en", 3), lon: formatNumber(lon, "en", 3) })} · {t.asOf} {formatDateTime(data.current.time, "en")} IST. {t.modelNote}</p>
                  <TactileButton variant="quiet" size="sm" href="/app/maps">{t.pickOnMap}</TactileButton>
                </section>
              </div>
              <section className="surface wx-week" aria-labelledby="w-fc">
                <SectionHead id="w-fc" title={t.forecast} sub={`${t.fetched} ${formatDateTime(data.fetchedAt, "en")} · ${t.forecastSub}`} />
                <DayRanges days={ahead} selected={sel.date} onSelect={setPicked} name="wxd" mmLabel={d.units.mm} rainLabel={t.chance} />
                <dl className="wx-kv wx-sel">
                  <div><dt>{formatDay(sel.date, "en")} · {t.rain}</dt><dd className="num">{n(sel.rainMm, d.units.mm)} · {t.chance} {n(sel.rainProb, "%", 0)}</dd></div>
                  <div><dt>{t.temp}</dt><dd className="num">{n(sel.tMin, "°C")} – {n(sel.tMax, "°C")}</dd></div>
                  <div><dt>{t.windMax}</dt><dd className="num">{n(sel.windKmh, "km/h")}</dd></div>
                </dl>
              </section>
            </div>

            <section aria-labelledby="w-warn" className="wx-warn">
              <SectionHead id="w-warn" title={t.warnings} sub={t.warningsSub} />
              {!data.alertsOk && <Notice tone="warn" title={t.alertsUnavailable} />}
              {data.alertsOk && !data.alerts.length && !computed.length && <p className="wx-clear"><span aria-hidden />{t.noAlerts}</p>}
              {data.alerts.map((a) => (
                <div key={a.id} style={{ marginBottom: 10 }}>
                  <Notice tone={a.level === "Green" ? "info" : "warn"} title={`${a.title} · GDACS ${a.level}`}>
                    <p className="meta" style={{ margin: 0 }}>{formatDay(a.from, "en")} → {formatDay(a.to, "en")} · <a href={a.url} target="_blank" rel="noreferrer">{t.report}</a></p>
                  </Notice>
                </div>
              ))}
              {computed.map((c) => (
                <div key={`${c.date}-${c.kind}`} style={{ marginBottom: 10 }}>
                  <Notice tone="warn" title={`${formatDay(c.date, "en")}: ${t.advisory[c.kind]} (${formatNumber(c.value, "en", 1)})`}>
                    <p className="meta" style={{ margin: 0 }}>{t.computedNote}</p>
                  </Notice>
                </div>
              ))}
            </section>

            <section className="surface surface-pad" aria-labelledby="w-hr">
              <SectionHead id="w-hr" title={t.hourly} sub={t.hourlySub} />
              <HourlyChart hours={data.hourly} label={t.hourly} rainLabel={t.rainChance} mmLabel={d.units.mm} nowLabel={t.nowLabel} />
            </section>

            <div className="wx-two">
            <section className="surface surface-pad" aria-labelledby="w-mod">
              <SectionHead id="w-mod" title={t.agreement} sub={t.agreementSub} />
              {!data.modelsOk ? <p className="meta">{t.modelsUnavailable}</p> : (
                <div style={{ overflowX: "auto" }}>
                  <table className="table">
                    <thead><tr><th scope="col">{t.selectDay}</th><th scope="col" className="r">ECMWF {t.maxTemp}</th><th scope="col" className="r">GFS {t.maxTemp}</th><th scope="col" className="r">ECMWF {t.rain}</th><th scope="col" className="r">GFS {t.rain}</th></tr></thead>
                    <tbody>
                      {data.models.map((m) => (
                        <tr key={m.date}>
                          <th scope="row">{formatDay(m.date, "en")}{m.ecmwfMax !== null && m.gfsMax !== null && Math.abs(m.ecmwfMax - m.gfsMax) >= 3 && <> <Status tone="warn">{t.disagree}</Status></>}</th>
                          <td className="r num">{n(m.ecmwfMax, "°C")}</td><td className="r num">{n(m.gfsMax, "°C")}</td>
                          <td className="r num">{n(m.ecmwfRain, d.units.mm)}</td><td className="r num">{n(m.gfsRain, d.units.mm)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="surface surface-pad" aria-labelledby="w-ob">
              <SectionHead id="w-ob" title={t.past} sub={t.pastSub} />
              <DayRanges days={past} name="wxp" mmLabel={d.units.mm} rainLabel={t.chance} />
            </section>
            </div>
            <p className="meta"><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a> (CC BY 4.0) · <a href="https://www.gdacs.org/" target="_blank" rel="noreferrer">GDACS</a>, EC JRC / UN</p>
          </>
        )}
      </div>
    </>
  );
}
