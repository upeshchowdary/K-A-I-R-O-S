"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { useState } from "react";
import { CloudRain, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDay, formatDateTime, formatNumber, DEMO_NOW } from "@/lib/format";
import { useFarmFields } from "@/components/features/farm";
import { Evidence, Notice, Status, SectionHead } from "@/components/ui/primitives";

export default function WeatherPage() {
  const { WEATHER, WARNINGS, SRC } = useCatalog();
  const fields = useFarmFields();
  const { d, locale } = useI18n();
  const dismissed = useDemo((s) => s.dismissed);
  const set = useDemo((s) => s.set);
  const fc = WEATHER.filter((w) => w.kind === "forecast");
  const ob = WEATHER.filter((w) => w.kind === "observation");
  const [day, setDay] = useState(fc[0]!.date);
  const [obsState, setObsState] = useState<"error" | "loading" | "ok">("error"); // simulated first-load failure
  const sel = fc.find((w) => w.date === day)!;
  const warnings = WARNINGS.filter((w) => !dismissed.includes(w.id));
  const n = (v: number | null, u: string) => (v === null ? d.farm.weather.missingObs : `${formatNumber(v, locale, 1)} ${u}`);

  return (
    <>
      <PageHeader actions={<Link className="btn btn-primary" href={fields[0] ? `/app/farm/fields/${fields[0].id}` : "/app/farm/fields"}>{d.farm.weather.fieldContext}</Link>} />
      <div className="wrap stack">
        <section aria-labelledby="w-warn">
          <SectionHead id="w-warn" title={d.farm.weather.warnings} />
          {warnings.length === 0 ? <p className="meta">{d.notifications.allRead}</p> : warnings.map((w) => {
            const expired = new Date(w.validTo) < DEMO_NOW;
            return (
              <div key={w.id} style={{ marginBottom: 10 }}>
                <Notice tone={expired ? "none" : "warn"} title={<>{lt(w.title, locale)} <Status tone={expired ? "none" : "warn"}>{expired ? d.farm.weather.expired : d.farm.weather.active}</Status></>}
                  action={expired ? <button type="button" className="btn btn-quiet btn-sm" onClick={() => set("dismissed", [...dismissed, w.id])}>{d.farm.weather.dismissExpired}</button> : undefined}>
                  <p style={{ margin: "2px 0" }}>{lt(w.body, locale)}</p>
                  <p className="meta" style={{ margin: 0 }}>{d.farm.weather.issued} {formatDateTime(w.issued, locale)} · {d.farm.weather.valid} → {formatDateTime(w.validTo, locale)}</p>
                  <Evidence source={w.source} />
                </Notice>
              </div>
            );
          })}
        </section>

        <section className="surface surface-pad" aria-labelledby="w-fc">
          <SectionHead id="w-fc" title={d.farm.weather.forecast} sub={`${d.farm.weather.issued} ${formatDateTime(fc[0]!.issued, locale)} · ${fmt(d.farm.weather.resolution, { km: fc[0]!.resolutionKm })}`} />
          <div className="wx-days" role="radiogroup" aria-label={d.farm.weather.selectDay}>
            {fc.map((w) => (
              <label key={w.date} className="wx-day" data-checked={w.date === day || undefined}>
                <input type="radio" name="wxd" className="sr-only" checked={w.date === day} onChange={() => setDay(w.date)} />
                <span className="wx-d">{formatDay(w.date, locale)}</span>
                <CloudRain aria-hidden width={20} style={{ opacity: Math.min(1, 0.25 + (w.rainProbPct ?? 0) / 100) }} />
                <span className="num">{n(w.rainMm, d.units.mm)}</span>
                <span className="meta num">{w.rainProbPct}%</span>
              </label>
            ))}
          </div>
          <dl className="kv" style={{ marginTop: 16 }}>
            <dt>{d.farm.weather.rain}</dt><dd>{n(sel.rainMm, d.units.mm)} · {d.farm.weather.chance} {sel.rainProbPct}%</dd>
            <dt>{d.farm.weather.temp}</dt><dd>{n(sel.tMinC, "°C")} – {n(sel.tMaxC, "°C")}</dd>
            <dt>{d.farm.weather.wind}</dt><dd>{sel.windKmh} km/h</dd>
            <dt>{d.farm.weather.valid}</dt><dd>{formatDateTime(sel.validFrom, locale)} → {formatDateTime(sel.validTo, locale)}</dd>
          </dl>
          <Evidence source={SRC.forecast} />
        </section>

        <section className="surface surface-pad" aria-labelledby="w-ob">
          <SectionHead id="w-ob" title={d.farm.weather.observed} sub={d.farm.weather.stationNote} />
          {obsState === "error" ? (
            <Notice tone="warn" title={d.farm.weather.loadFailed} action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => { setObsState("loading"); setTimeout(() => setObsState("ok"), 700); }}><RefreshCw aria-hidden />{d.farm.weather.retry}</button>} />
          ) : obsState === "loading" ? <p role="status" className="meta">{d.common.loading}</p> : (
            <table className="table">
              <thead><tr><th scope="col">{d.farm.weather.selectDay}</th><th scope="col" className="r">{d.farm.weather.rain}</th><th scope="col" className="r">{d.farm.weather.temp}</th></tr></thead>
              <tbody>{ob.map((w) => <tr key={w.date}><th scope="row">{formatDay(w.date, locale)}</th><td className="r">{n(w.rainMm, d.units.mm)}</td><td className="r">{n(w.tMinC, "°C")} – {n(w.tMaxC, "°C")}</td></tr>)}</tbody>
            </table>
          )}
          <Evidence source={SRC.obsWx} />
        </section>
      </div>
    </>
  );
}
