"use client";
import type { ReactNode } from "react";
import { fmt, useI18n } from "@/lib/i18n";
import { SPRAY_LIMITS, findSprayWindow, isStale, sumKnown, type SprayHour } from "@/lib/maps/agro";
import type { AirQualityStation, GroundwaterStation, SoilProfile } from "@/lib/maps/types";

export interface WeatherResponsePayload {
  lat: number;
  lon: number;
  timezone: string;
  source: string;
  resolutionNote: string;
  current: {
    time: string;
    tempC: number | null;
    humidityPct: number | null;
    precipitationMm: number | null;
    windKmh: number | null;
    windDirDeg: number | null;
    windGustKmh: number | null;
  };
  days: {
    date: string;
    tMaxC: number | null;
    tMinC: number | null;
    rainMm: number | null;
    rainProbPct: number | null;
    windMaxKmh: number | null;
    windDirDeg: number | null;
    solarMjM2: number | null;
    et0Mm: number | null;
    heatStress: boolean;
  }[];
  hours: SprayHour[];
}

export type LandSubTab = "soil" | "groundwater" | "air";

interface EnvironmentInspectorProps {
  section: "weather" | "land";
  landSubTab: LandSubTab;
  onLandSubTab: (sub: LandSubTab) => void;
  weather: WeatherResponsePayload | null;
  weatherLoading: boolean;
  groundwater: { stations: GroundwaterStation[] } | null;
  selectedGwCode: string | null;
  onSelectGw: (st: GroundwaterStation) => void;
  gwLoading: boolean;
  airQuality: {
    stations: AirQualityStation[];
    openAqConfigured: boolean;
    regionalModel: {
      time: string;
      pm25: number | null;
      pm10: number | null;
      co: number | null;
      no2: number | null;
      so2: number | null;
      o3: number | null;
    } | null;
  } | null;
  selectedAqId: number | null;
  onSelectAq: (st: AirQualityStation) => void;
  aqLoading: boolean;
  soil: SoilProfile | null;
  soilLoading: boolean;
}

const dayName = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" });
const shortDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const n = (v: number | null | undefined, unit = "", digits = 0) => (typeof v === "number" ? `${v.toFixed(digits)}${unit}` : "—");
const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const compass = (deg: number | null) => (deg === null ? "" : COMPASS[Math.round(deg / 45) % 8]!);

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat">
      <span className="stat-l">{label}</span>
      <span className="stat-v num">{value}</span>
      {sub && <span className="stat-s">{sub}</span>}
    </div>
  );
}

function Weather({ weather, loading }: { weather: WeatherResponsePayload | null; loading: boolean }) {
  const { d } = useI18n();
  const t = d.mapUi.weather;
  if (loading) return <p className="meta" role="status">{t.loading}</p>;
  if (!weather) return <p className="meta" role="status">{t.none}</p>;

  const today = weather.current.time.slice(0, 10);
  const at = Math.max(0, weather.days.findIndex((x) => x.date === today));
  const week = weather.days.slice(at, at + 7);
  const past = sumKnown(weather.days.slice(Math.max(0, at - 7), at).map((x) => x.rainMm));
  const rain = sumKnown(week.map((x) => x.rainMm));
  const et0 = sumKnown(week.map((x) => x.et0Mm));
  const maxRain = Math.max(10, ...week.map((x) => x.rainMm ?? 0));
  const spray = findSprayWindow(weather.hours ?? [], weather.current.time);
  const c = weather.current;

  return (
    <div className="stack" style={{ gap: 12 }}>
      <section className="card">
        <div className="now">
          <span className="now-temp num">{n(c.tempC, "°C", 1)}</span>
          <span className="meta">
            {t.now}, {fmt(t.asOf, { time: c.time.slice(11, 16) })}
          </span>
        </div>
        <div className="stats">
          <Stat label={t.humidity} value={n(c.humidityPct, "%")} />
          <Stat label={t.wind} value={n(c.windKmh, " km/h")} sub={compass(c.windDirDeg)} />
          <Stat label={t.past} value={n(past, " mm", 1)} />
          <Stat label={t.next} value={n(rain, " mm", 1)} />
        </div>
      </section>

      <section className="card" data-tone={spray ? "ok" : "warn"}>
        <h3 className="card-h">{t.spray}</h3>
        <p className="card-big">
          {spray
            ? fmt(t.sprayFound, { day: dayName(spray.start.slice(0, 10)), from: spray.start.slice(11, 16), to: spray.end.slice(11, 16) })
            : t.sprayNone}
        </p>
        <p className="fine">{fmt(t.sprayRule, { min: SPRAY_LIMITS.minWindKmh, wind: SPRAY_LIMITS.maxWindKmh, temp: SPRAY_LIMITS.maxTempC, dry: SPRAY_LIMITS.dryHoursAfter })}</p>
      </section>

      <section className="card">
        <h3 className="card-h">{t.week}</h3>
        <table className="week">
          <caption className="sr-only">{t.week}</caption>
          <tbody>
            {week.map((x) => (
              <tr key={x.date}>
                <th scope="row">
                  {dayName(x.date)}
                  {x.heatStress && <span className="week-hot">{t.hot}</span>}
                </th>
                <td className="num week-temp">
                  {n(x.tMinC, "°")} / <b>{n(x.tMaxC, "°")}</b>
                </td>
                <td className="week-bar" aria-hidden>
                  <span style={{ width: `${((x.rainMm ?? 0) / maxRain) * 100}%` }} />
                </td>
                <td className="num week-rain">
                  {n(x.rainMm, " mm", 1)}
                  <small>{x.rainProbPct === null ? "" : fmt(t.chance, { pct: x.rainProbPct })}</small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {et0 !== null && rain !== null && (
          <div className="balance">
            <Stat label={t.et0} value={n(et0, " mm")} />
            <p className="fine">{rain < et0 ? fmt(t.balanceShort, { mm: Math.round(et0 - rain) }) : t.balanceOk}</p>
          </div>
        )}
      </section>
      <p className="fine">{t.source}</p>
    </div>
  );
}

function Soil({ soil, loading }: { soil: SoilProfile | null; loading: boolean }) {
  const { d } = useI18n();
  const t = d.mapUi.soil;
  if (loading) return <p className="meta" role="status">{t.loading}</p>;
  if (!soil || (soil.clayPct === null && soil.phWater === null)) return <p className="meta" role="status">{t.none}</p>;
  const mix = [
    { key: "sand", label: t.sand, v: soil.sandPct },
    { key: "silt", label: t.silt, v: soil.siltPct },
    { key: "clay", label: t.clay, v: soil.clayPct },
  ];
  const ph = soil.phWater;
  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <section className="card">
        <h3 className="card-h">{t.texture}</h3>
        <p className="card-big">{soil.textureClass ?? "—"}</p>
        <div className="mix" aria-hidden>
          {mix.map((m) => (
            <span key={m.key} data-part={m.key} style={{ flexGrow: m.v ?? 0 }} />
          ))}
        </div>
        <ul className="mix-key">
          {mix.map((m) => (
            <li key={m.key} data-part={m.key}>
              {m.label} <b className="num">{n(m.v, "%")}</b>
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <div className="stats">
          <Stat label={t.ph} value={n(ph, "", 1)} sub={ph === null ? null : ph < 6.5 ? t.phAcid : ph <= 7.5 ? t.phNeutral : t.phAlkaline} />
          <Stat label={t.soc} value={n(soil.organicCarbonGKg, " g/kg", 1)} />
          <Stat label={t.bulk} value={n(soil.bulkDensityKgDm3, " kg/dm³", 2)} />
          <Stat label={t.cec} value={n(soil.cecCmolKg, " cmol/kg", 1)} />
        </div>
      </section>
      <section className="card">
        <h3 className="card-h">{t.moisture}</h3>
        <div className="stats">
          <Stat label={t.surface} value={pct(soil.soilMoistureSurfaceM3M3)} />
          <Stat label={t.root} value={pct(soil.soilMoistureRootM3M3)} />
        </div>
      </section>
      <p className="fine">{t.source}</p>
    </div>
  );
}

function Water({
  groundwater,
  loading,
  selected,
  onSelect,
}: {
  groundwater: { stations: GroundwaterStation[] } | null;
  loading: boolean;
  selected: string | null;
  onSelect: (s: GroundwaterStation) => void;
}) {
  const { d } = useI18n();
  const t = d.mapUi.water;
  if (loading) return <p className="meta" role="status">{t.loading}</p>;
  const stations = groundwater?.stations ?? [];
  const chosen = stations.find((s) => s.stationCode === selected) ?? stations[0];
  if (!chosen) return <p className="meta" role="status">{t.none} ({t.source})</p>;
  const delta = chosen.seasonalDeltaM;
  const trend =
    delta === null ? t.noTrend : Math.abs(delta) <= 0.35 ? t.same : fmt(delta > 0 ? t.deeper : t.shallower, { m: Math.abs(delta).toFixed(1) });
  return (
    <div className="stack" style={{ gap: 12 }}>
      <section className="card">
        <h3 className="card-h">{t.nearest}</h3>
        <p className="card-hero num">
          {n(chosen.latestDepthM, "", 1)} <small>{t.below}</small>
        </p>
        <p className="card-big">{chosen.stationName}</p>
        <p className="fine">
          {chosen.latestDate ? fmt(t.measured, { date: shortDate(chosen.latestDate) }) : "—"} · {fmt(t.away, { km: n(chosen.distanceKm) })}
        </p>
        <p className="fine">{trend}</p>
        {(chosen.distanceKm ?? 999) > 10 && <p className="card-warn">{t.far}</p>}
      </section>
      {stations.length > 1 && (
        <section className="card">
          <h3 className="card-h">{t.others}</h3>
          <ul className="picks">
            {stations
              .filter((s) => s !== chosen)
              .slice(0, 6)
              .map((s) => (
                <li key={s.stationCode}>
                  <button type="button" onClick={() => onSelect(s)}>
                    <span>
                      {s.stationName}
                      <small>{fmt(t.away, { km: n(s.distanceKm) })}</small>
                    </span>
                    <b className="num">{n(s.latestDepthM, " m", 1)}</b>
                  </button>
                </li>
              ))}
          </ul>
        </section>
      )}
      <p className="fine">{t.source}</p>
    </div>
  );
}

function Air({
  air,
  loading,
  selected,
  onSelect,
}: {
  air: EnvironmentInspectorProps["airQuality"];
  loading: boolean;
  selected: number | null;
  onSelect: (s: AirQualityStation) => void;
}) {
  const { d } = useI18n();
  const t = d.mapUi.air;
  if (loading) return <p className="meta" role="status">{t.loading}</p>;
  const stations = air?.stations ?? [];
  const chosen = stations.find((s) => s.id === selected) ?? stations[0];
  const model = air?.regionalModel;
  const when = (s: AirQualityStation) =>
    s.lastUpdated
      ? new Date(s.lastUpdated).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
      : "—";
  return (
    <div className="stack" style={{ gap: 12 }}>
      {!chosen ? (
        <p className="meta" role="status">{air?.openAqConfigured === false ? t.noKey : t.noStation}</p>
      ) : (
        <section className="card" data-tone={chosen.naqi === null ? undefined : chosen.naqi <= 100 ? "ok" : "warn"}>
          <h3 className="card-h">{t.index}</h3>
          <p className="card-hero num">
            {chosen.naqi ?? "—"} <small>{chosen.naqiCategory?.replace(" (NAQI)", "")}</small>
          </p>
          <p className="card-big">{chosen.name}</p>
          <p className="fine">{fmt(t.station, { km: n(chosen.distanceKm, "", 1), time: when(chosen) })}</p>
          {isStale(chosen.lastUpdated) ? (
            <p className="card-warn">{fmt(t.old, { date: chosen.lastUpdated ? shortDate(chosen.lastUpdated) : "—" })}</p>
          ) : (
            <p className="fine">{chosen.naqi === null ? t.noPm : t.indexNote}</p>
          )}
        </section>
      )}
      {stations.length > 1 && (
        <ul className="picks">
          {stations
            .filter((s) => s !== chosen)
            .map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => onSelect(s)}>
                  <span>
                    {s.name}
                    <small>{fmt(t.station, { km: n(s.distanceKm, "", 1), time: when(s) })}</small>
                  </span>
                  <b className="num">{s.naqi ?? "—"}</b>
                </button>
              </li>
            ))}
        </ul>
      )}
      {model && (
        <section className="card">
          <h3 className="card-h">{t.model} · CAMS</h3>
          <div className="stats">
            <Stat label="PM2.5" value={n(model.pm25)} sub={t.unit} />
            <Stat label="PM10" value={n(model.pm10)} sub={t.unit} />
            <Stat label="NO₂" value={n(model.no2)} sub={t.unit} />
            <Stat label="O₃" value={n(model.o3)} sub={t.unit} />
          </div>
        </section>
      )}
    </div>
  );
}

export function EnvironmentInspectorPanel(props: EnvironmentInspectorProps) {
  const { d } = useI18n();
  if (props.section === "weather") return <Weather weather={props.weather} loading={props.weatherLoading} />;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="map-subpills" role="tablist" aria-label={d.mapUi.tabs.land}>
        {(["soil", "groundwater", "air"] as LandSubTab[]).map((id) => (
          <button key={id} type="button" role="tab" className="map-subpill" aria-selected={props.landSubTab === id} onClick={() => props.onLandSubTab(id)}>
            {d.mapUi.sub[id]}
          </button>
        ))}
      </div>
      {props.landSubTab === "soil" && <Soil soil={props.soil} loading={props.soilLoading} />}
      {props.landSubTab === "groundwater" && (
        <Water groundwater={props.groundwater} loading={props.gwLoading} selected={props.selectedGwCode} onSelect={props.onSelectGw} />
      )}
      {props.landSubTab === "air" && <Air air={props.airQuality} loading={props.aqLoading} selected={props.selectedAqId} onSelect={props.onSelectAq} />}
    </div>
  );
}
