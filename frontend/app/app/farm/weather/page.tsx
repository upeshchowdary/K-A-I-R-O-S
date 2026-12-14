"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CloudRain, RefreshCw } from "lucide-react";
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
  const peak = Math.max(1, ...(data?.hourly.map((h) => h.rainMm ?? 0) ?? []));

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
            <section className="surface surface-pad" aria-labelledby="w-now">
              <SectionHead id="w-now" title={t.now}
                sub={`${fmt(t.place, { lat: formatNumber(lat, "en", 3), lon: formatNumber(lon, "en", 3) })} · ${t.asOf} ${formatDateTime(data.current.time, "en")} IST`}
                action={<TactileButton variant="secondary" size="sm" onClick={reload}><RefreshCw aria-hidden />{t.refresh}</TactileButton>} />
              {data.station && (
                <Notice tone="info" title={`${fmt(t.station, { km: data.station.distanceKm })}: ${n(data.station.tempC, "°C")}`}>
                  <p className="meta" style={{ margin: 0 }}>{t.humidity} {n(data.station.humidity, "%", 0)} · {t.wind} {n(data.station.windKmh, "km/h", 0)} · {formatDateTime(data.station.time, "en")}</p>
                </Notice>
              )}
              <p className="label">{t.estimate}</p>
              <p className="kpi num">{n(data.current.tempC, "°C")}</p>
              <dl className="kv">
                <dt>{t.humidity}</dt><dd className="num">{n(data.current.humidity, "%", 0)}</dd>
                <dt>{t.rain}</dt><dd className="num">{n(data.current.rainMm, d.units.mm)}</dd>
                <dt>{t.wind}</dt><dd className="num">{n(data.current.windKmh, "km/h")} · {t.gust} {n(data.current.gustKmh, "km/h")}</dd>
              </dl>
              <p className="meta">{t.modelNote}</p>
              <TactileButton variant="quiet" size="sm" href="/app/maps">{t.pickOnMap}</TactileButton>
            </section>

            <section aria-labelledby="w-warn">
              <SectionHead id="w-warn" title={t.warnings} sub={t.warningsSub} />
              {!data.alertsOk && <Notice tone="warn" title={t.alertsUnavailable} />}
              {data.alertsOk && !data.alerts.length && <p className="meta">{t.noAlerts}</p>}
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
              <div style={{ display: "flex", gap: 2, overflowX: "auto", alignItems: "flex-end" }} tabIndex={0} role="group" aria-label={t.hourly}>
                {data.hourly.map((h) => (
                  <div key={h.time} style={{ minWidth: 46, textAlign: "center" }} title={`${formatDateTime(h.time, "en")}: ${n(h.tempC, "°C")}, ${n(h.rainMm, d.units.mm)}, ${n(h.rainProb, "%", 0)}`}>
                    <div className="num">{h.tempC === null ? "—" : `${Math.round(h.tempC)}°`}</div>
                    <div aria-hidden style={{ height: 40, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
                      <div style={{ width: 10, height: `${((h.rainMm ?? 0) / peak) * 100}%`, background: "#216B83" }} />
                    </div>
                    <div className="meta num">{h.rainProb ?? "—"}%</div>
                    <div className="meta num">{h.time.slice(11, 13)}h</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="surface surface-pad" aria-labelledby="w-fc">
              <SectionHead id="w-fc" title={t.forecast} sub={`${t.fetched} ${formatDateTime(data.fetchedAt, "en")} · ${t.forecastSub}`} />
              <div className="wx-days" role="radiogroup" aria-label={t.selectDay}>
                {ahead.map((w) => (
                  <label key={w.date} className="wx-day" data-checked={w.date === sel.date || undefined}>
                    <input type="radio" name="wxd" className="sr-only" checked={w.date === sel.date} onChange={() => setPicked(w.date)} />
                    <span className="wx-d">{formatDay(w.date, "en")}</span>
                    <CloudRain aria-hidden width={20} style={{ opacity: Math.min(1, 0.25 + (w.rainProb ?? 0) / 100) }} />
                    <span className="num">{n(w.rainMm, d.units.mm)}</span>
                    <span className="meta num">{n(w.tMax, "°C", 0)}</span>
                  </label>
                ))}
              </div>
              <dl className="kv" style={{ marginTop: 16 }}>
                <dt>{t.rain}</dt><dd className="num">{n(sel.rainMm, d.units.mm)} · {t.chance} {n(sel.rainProb, "%", 0)}</dd>
                <dt>{t.temp}</dt><dd className="num">{n(sel.tMin, "°C")} – {n(sel.tMax, "°C")}</dd>
                <dt>{t.windMax}</dt><dd className="num">{n(sel.windKmh, "km/h")}</dd>
              </dl>
            </section>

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
              <table className="table">
                <thead><tr><th scope="col">{t.selectDay}</th><th scope="col" className="r">{t.rain}</th><th scope="col" className="r">{t.temp}</th></tr></thead>
                <tbody>
                  {past.map((w) => (
                    <tr key={w.date}>
                      <th scope="row">{formatDay(w.date, "en")}</th>
                      <td className="r num">{n(w.rainMm, d.units.mm)}</td>
                      <td className="r num">{n(w.tMin, "°C")} – {n(w.tMax, "°C")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <p className="meta"><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a> (CC BY 4.0) · <a href="https://www.gdacs.org/" target="_blank" rel="noreferrer">GDACS</a>, EC JRC / UN</p>
          </>
        )}
      </div>
    </>
  );
}
