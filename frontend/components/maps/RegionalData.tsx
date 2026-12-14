"use client";

import { useCallback, useEffect, useState } from "react";
import { regionalSnapshot, type RegionalSource } from "@/lib/api/client";
import { z } from "zod";

const rows = z.object({
  fetched_at: z.iso.datetime({ offset: true }),
  rows: z.array(z.record(z.string(), z.string().nullable())).min(1),
});
const roads = z.object({
  fetched_at: z.iso.datetime({ offset: true }),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  lines: z.array(z.array(z.tuple([z.number(), z.number()]))),
});

function useSnapshot<T>(name: RegionalSource, schema: z.ZodType<T>) {
  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [checkedAt, setCheckedAt] = useState(0);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision(v => v + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setStatus("loading");
      setCheckedAt(Date.now());
      try {
        const result = schema.parse(await regionalSnapshot(name, controller.signal));
        if (!controller.signal.aborted) { setData(result); setStatus("ready"); }
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }
    void load();
    const timer = window.setInterval(load, 300000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [name, schema, revision]);
  return { data, status, reload, checkedAt };
}

const stamp = (value: string) => new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";

export function RegionalWeather() {
  const { data, status, reload, checkedAt } = useSnapshot("noaa_gfs_0p25", rows);
  const forecast = data?.rows.find(r => r.variable_id === "air_temperature");
  const rainfall = data?.rows.find(r => r.variable_id === "precipitation" && r.accumulation === "BUCKET");
  return <section className="surface surface-pad" aria-label="Regional weather">
    <h2>Vijayawada regional forecast</h2>
    <p>NOAA GFS · 0.25° grid · 16.50° N, 80.50° E</p>
    <button type="button" className="btn" disabled={status === "loading"} onClick={reload}>Refresh forecast</button>
    {status === "error" && <p role="status">The latest regional forecast is unavailable.</p>}
    {forecast?.valid_end && forecast.init_time && <dl className="kv">
      <dt>Model run</dt><dd>{stamp(forecast.init_time)}</dd>
      <dt>Forecast valid at</dt><dd>{stamp(forecast.valid_end)} {Date.parse(forecast.valid_end) < checkedAt && " · Expired"}</dd>
      <dt>Air temperature</dt><dd>{forecast.value === null ? "Unavailable" : `${forecast.value} °C`}</dd>
      {rainfall?.valid_start && rainfall.valid_end && <><dt>Rain from {stamp(rainfall.valid_start)} to {stamp(rainfall.valid_end)}</dt><dd>{rainfall.value === null ? "Unavailable" : `${rainfall.value} mm`}</dd></>}
    </dl>}
    {data && <p className="meta">Retrieved {stamp(data.fetched_at)}</p>}
  </section>;
}

function Scene({ source, title }: { source: RegionalSource; title: string }) {
  const { data, status } = useSnapshot(source, rows);
  const scene = data?.rows[0];
  return <div><strong>{title}</strong>
    {scene?.acquisition_time && scene.scene_id && <p>Acquired {stamp(scene.acquisition_time)} · <a href={`https://browser.stac.dataspace.copernicus.eu/collections/${scene.collection}/items/${encodeURIComponent(scene.scene_id)}`}>View scene</a></p>}
    {status === "error" && <p>Catalogue refresh unavailable.</p>}
  </div>;
}

export function RegionalMap() {
  const { data, status } = useSnapshot("roads", roads);
  return <section className="surface surface-pad" aria-label="Regional reference map">
    <h2>Vijayawada reference map</h2>
    <p>Public road network near 16.51° N, 80.61° E</p>
    {data && <><svg role="img" aria-label="Road geometry around central Vijayawada, north up" viewBox="0 0 320 334" style={{ width: "100%", maxHeight: 300, background: "#eaf0e8" }}>
      {data.lines.map((line, i) => <polyline key={i} fill="none" stroke="#69786e" strokeWidth="1.5" points={line.map(([x,y]) => [
        320 * (x-data.bbox[0])/(data.bbox[2]-data.bbox[0]), 334 * (data.bbox[3]-y)/(data.bbox[3]-data.bbox[1])
      ].join(",")).join(" ")} />)}
    </svg><p className="meta"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors · ODbL</a> · Retrieved {stamp(data.fetched_at)}</p></>}
    {status === "error" && <p>Road extract unavailable.</p>}
    <Scene source="cdse_sentinel_2_l2a" title="Sentinel-2 optical imagery" />
    <Scene source="cdse_sentinel_1_grd" title="Sentinel-1 radar imagery" />
  </section>;
}
