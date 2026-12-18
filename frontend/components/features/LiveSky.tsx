"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useI18n, fmt } from "@/lib/i18n";
import { useLiveWeather } from "@/lib/data/live";
import { advisories, DEFAULT_POINT, type LiveWeather } from "@/lib/weather";
import { formatDateTime, formatDay, formatNumber, formatTime } from "@/lib/format";
import { skyFor, solarElevation, sunTimes } from "@/lib/sky";
import { useMotion } from "@/components/layout/Prefs";

/**
 * Today's live weather, set in its own sky. Nothing in the colour is decorative: the sun's elevation over the
 * reading's point at the reading's time sets the sky (lib/sky.ts) and rain falling, or likely within the hour, greys
 * it; streaks fall only while rain is measured. Under the reading, the next 12 hours: temperature as a line,
 * rain chance as bars. The source and time stay on the card, as on every reading.
 */
export function LiveSky({ point = DEFAULT_POINT, here = false }: { point?: { lat: number; lon: number }; here?: boolean } = {}) {
  const { d } = useI18n();
  const t = d.farm.weather;
  const { data, status } = useLiveWeather(point.lat, point.lon);
  const full = useMotion() === "full";
  if (!data) {
    return (
      <section className="sky sky-wait" aria-busy={status === "loading"}>
        <p className="stamp">{t.live}</p>
        <p className={status === "error" ? "sky-meta" : "sr-only"} role="status">{status === "error" ? t.unavailable : d.common.loading}</p>
        {status !== "error" && <div className="wx-skel" aria-hidden><i /><span><i /><i /><i /></span><i /></div>}
      </section>
    );
  }
  const measured = data.station;
  const temp = measured ? measured.tempC : data.current.tempC;
  const time = measured ? measured.time : data.current.time;
  const humidity = measured?.humidity ?? data.current.humidity;
  const wind = measured?.windKmh ?? data.current.windKmh;
  const today = data.days.find((x) => x.date === data.today);
  const first = advisories(data.days, data.today)[0];
  const value = (v: number | null, unit: string, digits = 0) => (v === null ? t.missingObs : `${formatNumber(v, "en", digits)} ${unit}`);

  // the sky is drawn for the model reading's own time, so the colour and the numbers describe the same moment
  const nowMs = Date.parse(data.current.time);
  const hours = data.hourly.filter((h) => Date.parse(h.time) > nowMs - 36e5).slice(0, 13);
  const raining = (data.current.rainMm ?? 0) > 0.05;
  const soon = (hours[0]?.rainProb ?? 0) >= 50 ? ((hours[0]?.rainProb ?? 0) / 100) * 0.6 : 0;
  const sky = skyFor(solarElevation(new Date(nowMs), data.point.lat, data.point.lon), raining ? 1 : soon);

  return (
    <section className="sky" aria-labelledby="sky-h" data-night={sky.night || undefined}
      style={{ ["--sky-top" as string]: sky.top, ["--sky-bottom" as string]: sky.bottom }}>
      {raining && full && <div className="sky-rain" aria-hidden />}
      <p className="sky-stamp" id="sky-h"><span className="sky-live" aria-hidden />{t.live} · {formatDateTime(time, "en")}</p>
      <p className="sky-temp num">{temp === null ? t.missingObs : <>{formatNumber(temp, "en", 0)}<span>°C</span></>}</p>
      <dl className="sky-dl">
        <div><dt>{t.humidity}</dt><dd className="num">{value(humidity, "%")}</dd></div>
        <div><dt>{t.wind}</dt><dd className="num">{value(wind, "km/h")}</dd></div>
        <div><dt>{t.rain}</dt><dd className="num">{value(today?.rainMm ?? null, d.units.mm, 1)}</dd></div>
      </dl>
      {!here && hours.length > 3 && <Hours hours={hours} label={t.next12} nowLabel={t.nowLabel} rainLabel={t.rainChance} />}
      {!here && <SunPath full={full} at={new Date(nowMs)} lat={data.point.lat} lon={data.point.lon} rise={t.sunrise} set={t.sunset} label={t.sunPath} />}
      <p className="sky-meta">
        {status === "error" ? `${t.stale} ` : ""}
        {measured ? fmt(t.station, { km: measured.distanceKm }) : fmt(t.place, { lat: formatNumber(data.point.lat, "en", 3), lon: formatNumber(data.point.lon, "en", 3) })}
        {!here && <>{" · "}<Link className="sky-link" href="/app/farm/weather">{d.maps.openWeather}</Link></>}
      </p>
      <p className="sr-only">{t.skyNote}</p>
      {first && <p className="sky-alert"><b>{formatDay(first.date, "en")}: {t.advisory[first.kind]} ({formatNumber(first.value, "en", 1)})</b> {t.computedNote}</p>}
    </section>
  );
}

/** temperature line over rain-chance bars, one column per hour; labels every third hour (IST) */
function Hours({ hours, label, nowLabel, rainLabel }: { hours: LiveWeather["hourly"]; label: string; nowLabel: string; rainLabel: string }) {
  const W = 300, H = 74, top = 14, line = 40, base = 66;
  const temps = hours.map((h) => h.tempC).filter((v): v is number => v !== null);
  if (temps.length < 2) return null;
  const lo = Math.min(...temps), hi = Math.max(...temps), span = Math.max(1, hi - lo);
  const x = (i: number) => 6 + (i / (hours.length - 1)) * (W - 12);
  const y = (v: number) => top + (1 - (v - lo) / span) * (line - top);
  const pts = hours.map((h, i) => (h.tempC === null ? null : `${x(i).toFixed(1)},${y(h.tempC).toFixed(1)}`)).filter(Boolean).join(" ");
  const hourOf = (s: string) => new Date(s).toLocaleString("en-IN", { hour: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  const hiI = hours.findIndex((h) => h.tempC === hi), loI = hours.findIndex((h) => h.tempC === lo);
  return (
    <figure className="sky-hours">
      <figcaption>{label}</figcaption>
      <svg viewBox={`0 0 ${W} ${H + 14}`} role="img" aria-label={`${label}: ${hours.map((h) => `${hourOf(h.time)}:00 ${h.tempC ?? "–"}°C, ${rainLabel.toLowerCase()} ${h.rainProb ?? "–"}%`).join("; ")}`}>
        {hours.map((h, i) => (h.rainProb ?? 0) > 0 && (
          <rect key={`r${i}`} x={x(i) - 4} y={base - ((h.rainProb ?? 0) / 100) * 22} width={8} height={((h.rainProb ?? 0) / 100) * 22} rx={2} className="sky-bar" />
        ))}
        <line x1={0} x2={W} y1={base} y2={base} className="sky-base" />
        <polyline points={pts} className="sky-line" />
        {[hiI, loI].filter((i, k, a) => i >= 0 && a.indexOf(i) === k).map((i) => (
          <text key={`t${i}`} x={x(i)} y={y(hours[i]!.tempC!) - 6} textAnchor="middle" className="sky-tv">{Math.round(hours[i]!.tempC!)}°</text>
        ))}
        {hours.map((h, i) => (i % 3 === 0) && (
          <text key={`h${i}`} x={x(i)} y={H + 10} textAnchor="middle" className="sky-hl">{i === 0 ? nowLabel : hourOf(h.time)}</text>
        ))}
      </svg>
    </figure>
  );
}

/**
 * The sun's path today over the reading's point: sunrise to sunset as one arc, travelled so far in solid white, the
 * sun where it stands at the reading's time. Computed from the same solar model as the sky's colour (lib/sky.ts).
 */
function SunPath({ at, lat, lon, rise, set, label, full }: { at: Date; lat: number; lon: number; rise: string; set: string; label: string; full: boolean }) {
  const s = sunTimes(at, lat, lon);
  const target = s ? (at.getTime() - s.rise.getTime()) / (s.set.getTime() - s.rise.getTime()) : 0;
  // on arrival the sun travels its path from sunrise to where it stands now, once (full motion only)
  const [k, setK] = useState<number | null>(null);
  useEffect(() => {
    if (!full || target <= 0) { setK(null); return; }
    const goal = Math.min(1, target), t0 = performance.now(), dur = 1500;
    let raf = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - t0 - 250) / dur);
      setK(p <= 0 ? 0 : goal * (1 - Math.pow(2, -10 * p)));
      if (p < 1) raf = requestAnimationFrame(step); else setK(null);
    });
    return () => cancelAnimationFrame(raf);
  }, [full, target]);
  if (!s) return null;
  const W = 300, base = 40, lift = 30, x0 = 8, x1 = W - 8;
  const f = k ?? target;
  const day = target >= 0 && target <= 1;
  const pt = (k: number) => [x0 + k * (x1 - x0), base - Math.sin(Math.PI * k) * lift] as const;
  const arc = (to: number) => Array.from({ length: 41 }, (_, i) => pt((i / 40) * to)).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [sx, sy] = pt(Math.max(0, Math.min(1, f)));
  const r = formatTime(s.rise, "en"), st = formatTime(s.set, "en");
  return (
    <figure className="sky-sun">
      <svg viewBox={`0 0 ${W} 48`} role="img" aria-label={label.replace("{rise}", r).replace("{set}", st)}>
        <line x1={0} x2={W} y1={base} y2={base} className="sky-base" />
        <polyline points={arc(1)} className="sky-sun-path" />
        {day && <polyline points={arc(f)} className="sky-sun-done" />}
        {day && <circle cx={sx} cy={sy} r={5} className="sky-sun-dot" />}
      </svg>
      <figcaption><span>{rise} <b className="num">{r}</b></span><span>{set} <b className="num">{st}</b></span></figcaption>
    </figure>
  );
}
