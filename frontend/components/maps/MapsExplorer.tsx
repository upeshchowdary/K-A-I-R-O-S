"use client";
import { useAllFields, useCatalog, useFields, catalog } from "@/lib/data";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Box, Compass, Layers, List, Map as MapIcon, Maximize2, Minus, Plus, RotateCcw, Search, X } from "lucide-react";
import { useI18n, fmt } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatDate, formatNumber, formatShort, type Paise } from "@/lib/format";
import { STAGE_FILL, ndviColor, ndmiColor, FieldMap } from "@/components/data/FieldMap";
import { RegionMap, PRESSURE_FILL } from "@/components/data/RegionMap";
import { Money, Status, Evidence, Notice } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { ObservationDialog, FieldDraftDialog, mappedAcres } from "@/components/features/farm";
import { useMotion } from "@/components/layout/Prefs";
import { FieldElevation3D, type FieldPolygon } from "@/components/three/TerrainCanvas";
import { LiveMap } from "./LiveMap";
import { MapCanvas, hasWebGL, type MapCanvasHandle, type MapFeature, type MapMode } from "./MapCanvas";

type Layer = "stage" | "ndvi" | "ndmi" | "soil" | "weather" | "prices" | "forecast" | "pressure";
const LAYERS: Record<MapMode, Layer[]> = { field: ["stage", "ndvi", "ndmi", "soil", "weather"], markets: ["prices", "forecast"], regional: ["pressure"] };
const IDX_DATES = [...new Set(catalog.INDICES.map((i) => i.date))].sort();
const MKT_DATES = catalog.MARKET_REPORT_DATES;
const WX_CELL = catalog.WEATHER_CELL;
const subscribeNoop = () => () => {};

function customFieldRing(idx: number, acres: number): [number, number][] {
  const size = Math.max(0.00024, Math.min(0.00052, Math.sqrt(Math.max(0.1, acres)) * 0.00032));
  const ox = 0.00142 + (idx % 3) * 0.00045;
  const oy = -0.00035 + Math.floor(idx / 3) * 0.00048;
  return [
    [ox, oy],
    [ox + size, oy],
    [ox + size, oy + size],
    [ox, oy + size],
    [ox, oy],
  ];
}

export function MapsExplorer() {
  const params = useSearchParams();
  const path = usePathname();
  const nav = useRouter();
  const { d: copy } = useI18n();
  const asked = params.get("mode");
  const live = asked === "live" || (!asked && !params.get("selected"));
  const modeSwitch = (
    <div role="radiogroup" aria-label={copy.maps.mode} className="seg" style={{ marginTop: 0 }}>
      {(["live", "field", "markets", "regional"] as const).map((m) => (
        <label key={m} className="seg-opt">
          <input type="radio" name="mm" checked={live ? m === "live" : m === (asked ?? "field")} onChange={() => nav.replace(`${path}?mode=${m}`, { scroll: false })} />
          <span>{copy.maps.modes[m]}</span>
        </label>
      ))}
    </div>
  );
  return live ? <LiveMap modeSwitch={modeSwitch} /> : <SampleExplorer modeSwitch={modeSwitch} />;
}

function SampleExplorer({ modeSwitch }: { modeSwitch: React.ReactNode }) {
  const { INDICES, SOIL, WEATHER, SRC, MARKETS, SUPPLY_REGIONS, priceSeries, lastReported, forecast, BIDS, FIELD_GEOMETRY, CONTEXT_PLOTS, CANAL_POLYGON } = useCatalog();
  const farmFieldsRes = useFields().data;
  const allFieldsRes = useAllFields().data;
  const farmFields = useMemo(() => farmFieldsRes ?? [], [farmFieldsRes]);
  const allFields = useMemo(() => allFieldsRes ?? [], [allFieldsRes]);
  const { d } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const motion = useMotion();
  const webgl = useSyncExternalStore(subscribeNoop, () => sp.get("nowebgl") !== "1" && hasWebGL(), () => true);
  const [failed, setFailed] = useState(false);
  const [legendOpen, setLegendOpen] = useState(true);
  const [q, setQ] = useState("");
  const [obsOpen, setObsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [cmp, setCmp] = useState(false);
  const handle = useRef<MapCanvasHandle>(null);

  // ---- URL state (validated; invalid -> defaults)
  const mode: MapMode = (["field", "markets", "regional"] as const).find((m) => m === sp.get("mode")) ?? "field";
  const layer: Layer = LAYERS[mode].find((l) => l === sp.get("layer")) ?? LAYERS[mode][0]!;
  const dateOpts = layer === "ndvi" || layer === "ndmi" ? IDX_DATES : mode === "markets" ? MKT_DATES : [];
  const date = dateOpts.find((x) => x === sp.get("date")) ?? (layer === "ndvi" || layer === "ndmi" ? IDX_DATES.at(-1)! : dateOpts[0] ?? "");
  const viewParam = sp.get("view");
  const view: "map" | "3d" | "list" = viewParam === "list" ? "list" : viewParam === "3d" ? "3d" : "map";

  const setState = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") p.delete(k);
      else p.set(k, v);
    }
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };

  const idxAt = (fid: string, ix: "NDVI" | "NDMI") => INDICES.find((i) => i.fieldId === fid && i.index === ix && i.date === date);

  const customRings = useMemo(() => {
    let customIdx = 0;
    const map: Record<string, [number, number][]> = {};
    for (const f of farmFields) {
      if (!(f.id in FIELD_GEOMETRY)) {
        map[f.id] = customFieldRing(customIdx++, f.areaAcres);
      }
    }
    return map;
  }, [farmFields, FIELD_GEOMETRY]);

  const colorForField = (fid: string, targetLayer: Layer): string | null => {
    const f = allFields.find((x) => x.id === fid);
    if (!f) return "#8DBE6A";
    if (targetLayer === "ndvi" || targetLayer === "ndmi") {
      const o = idxAt(f.id, targetLayer === "ndvi" ? "NDVI" : "NDMI");
      return o && o.value !== null ? (targetLayer === "ndvi" ? ndviColor : ndmiColor)(o.value) : null;
    }
    if (targetLayer === "soil") {
      const s = SOIL.filter((x) => x.fieldId === f.id);
      return s.some((x) => x.kind === "lab-sample") ? "#8A6446" : s.some((x) => x.kind === "coarse-estimate") ? "#D2B48C" : null;
    }
    return STAGE_FILL[f.stage] ?? "#ccc";
  };

  // ---- features per mode/layer
  const features: MapFeature[] = useMemo(() => {
    if (mode === "field") {
      if (layer === "weather") return [{ id: "wx-cell", ring: WX_CELL, color: "#9CC7D3", label: d.maps.layer.weather }];
      return farmFields.map((f) => {
        const ring =
          f.id in FIELD_GEOMETRY
            ? (FIELD_GEOMETRY[f.id as keyof typeof FIELD_GEOMETRY].ring as unknown as [number, number][])
            : customRings[f.id]!;
        const color = colorForField(f.id, layer);
        return { id: f.id, ring, color, label: lt(f.name, "en") };
      });
    }
    if (mode === "markets") {
      const vals = MARKETS.map((m) => lastReported(priceSeries(m.id))?.modal ?? 0);
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      return MARKETS.map((m, i) => {
        const s = priceSeries(m.id).find((p) => p.date === date);
        const reported = s?.status === "reported";
        const t = (vals[i]! - lo) / (hi - lo || 1);
        const color = layer === "forecast" ? "#216B83" : reported ? ["#C5D99A", "#86B65C", "#3F7F3A", "#1F5A2C"][Math.min(3, Math.floor(t * 4))]! : null;
        return { id: m.id, point: m.lonlat as unknown as [number, number], color, label: lt(m.name, "en") };
      });
    }
    return SUPPLY_REGIONS.map((r) => ({
      id: r.id,
      ring: r.ring as [number, number][],
      color: r.pressure === "INSUFFICIENT_EVIDENCE" ? null : PRESSURE_FILL[r.pressure],
      label: lt(r.name, "en"),
    }));
  }, [mode, layer, date, farmFields, customRings, d]); // eslint-disable-line react-hooks/exhaustive-deps

  const terrainPolygons: FieldPolygon[] = useMemo(() => {
    const base = Object.entries(FIELD_GEOMETRY).map(([id, g]) => ({ id, ring: g.ring }));
    const extras = Object.entries(customRings).map(([id, ring]) => ({ id, ring }));
    return [...base, ...extras];
  }, [FIELD_GEOMETRY, customRings]);

  const filtered = features.filter((f) => f.label.toLowerCase().includes(q.trim().toLowerCase()));
  const selected = features.some((f) => f.id === sp.get("selected")) || (view === "3d" && terrainPolygons.some((f) => f.id === sp.get("selected")))
    ? sp.get("selected")
    : null;
  const select = (id: string | null) => setState({ selected: id });
  const useCanvas = webgl && !failed;
  const mappedFarmFields = farmFields.filter((f) => f.id in FIELD_GEOMETRY).map((f) => f.id);

  // ---- inspector
  const inspector = () => {
    if (!selected) {
      return (
        <div>
          <p className="meta">{d.maps.nothingSelected}</p>
          <ul className="row-list">
            {features.map((f) => (
              <li key={f.id}>
                <button type="button" className="row-item map-li" onClick={() => select(f.id)}>
                  <span className="sw" style={f.color ? { background: f.color } : undefined} data-hatch={!f.color || undefined} />
                  {f.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      );
    }
    if (mode === "field" && selected === "wx-cell") {
      const fc7 = WEATHER.filter((w) => w.kind === "forecast").slice(0, 7);
      const sum = fc7.reduce((s, w) => s + (w.rainMm ?? 0), 0);
      return (
        <div className="stack">
          <h2 className="sh-t">{d.maps.layer.weather}</h2>
          <dl className="kv">
            <dt>{d.maps.rainNext}</dt><dd className="num">{formatNumber(sum, "en", 1)} {d.units.mm}</dd>
            <dt>{d.farm.weather.issued}</dt><dd>{formatDate(fc7[0]!.issued, "en")}</dd>
          </dl>
          <p className="meta">{d.maps.layerHelp.weather}</p>
          <Evidence source={SRC.forecast} />
          <TactileButton variant="primary" href="/app/farm/weather">{d.maps.openWeather}</TactileButton>
        </div>
      );
    }
    if (mode === "field" || (view === "3d" && allFields.some((x) => x.id === selected))) {
      const f = allFields.find((x) => x.id === selected)!;
      const ix = layer === "ndvi" || layer === "ndmi" ? idxAt(f.id, layer === "ndvi" ? "NDVI" : "NDMI") : undefined;
      const soil = SOIL.filter((s) => s.fieldId === f.id);
      const allIx = INDICES.filter((i) => i.fieldId === f.id && i.index === (layer === "ndmi" ? "NDMI" : "NDVI"));
      const mAcres = mappedAcres(f.id);
      return (
        <div className="stack">
          <h2 className="sh-t">{lt(f.name, "en")}</h2>
          <dl className="kv">
            <dt>{d.farm.crop}</dt><dd>{f.crop ? `${lt(f.crop, "en")}${f.variety ? ` · ${lt(f.variety, "en")}` : ""}` : d.farm.noCrop}</dd>
            <dt>{d.farm.stage}</dt><dd>{d.farm.stages[f.stage]}</dd>
            <dt>{d.farm.recordedArea}</dt>
            <dd className="num">
              {formatNumber(f.areaAcres, "en")} {d.units.acre} · {d.farm.mappedArea}: {mAcres !== null ? formatNumber(mAcres, "en", 3) : d.common.notRecorded}
            </dd>
            <dt>{d.farm.lastObs}</dt><dd>{f.lastObservation ? formatDate(f.lastObservation, "en") : d.common.notRecorded}</dd>
          </dl>
          {(layer === "ndvi" || layer === "ndmi") && (ix ? (
            <div className="surface surface-pad" style={{ background: "var(--canvas)" }}>
              <p style={{ margin: 0 }}><b>{d.maps.layer[layer]}: <span className="num">{ix.value !== null ? ix.value.toFixed(2) : "—"}</span></b></p>
              <p className="meta" style={{ margin: "4px 0" }}>{formatDate(ix.date, "en")} · {ix.sensor} · {ix.resolutionM} m · {ix.coveragePct}%</p>
              <Status tone={ix.quality === "valid" ? "ok" : ix.quality === "insufficient" ? "none" : "warn"}>{d.farm.satellite.q[ix.quality]}</Status>
            </div>
          ) : <Notice tone="none" title={d.maps.noLayerData} />)}
          {layer === "soil" && (soil.length ? soil.map((s) => (
            <p key={s.id} style={{ margin: 0 }}>
              <Status tone={s.kind === "coarse-estimate" ? "warn" : "ok"}>{s.kind === "coarse-estimate" ? d.maps.soilKinds.estimate : d.maps.soilKinds.lab}</Status>{" "}
              {lt(s.property, "en")}: <span className="num">{s.value}{s.unit}</span>
            </p>
          )) : <Notice tone="none" title={d.maps.soilKinds.none} />)}
          <p className="meta">{d.maps.layerHelp[layer]}</p>
          {(layer === "ndvi" || layer === "ndmi") && allIx.length > 1 && f.id in FIELD_GEOMETRY && (
            <div>
              <TactileButton variant="quiet" size="sm" onClick={() => setCmp((c) => !c)}>{d.maps.compareDates}</TactileButton>
              {cmp && (
                <div className="grid-2" style={{ marginTop: 8 }}>
                  {[allIx[0]!, allIx.at(-1)!].map((o, k) => (
                    <div key={o.id} className="surface surface-pad">
                      <p className="label">{k === 0 ? d.maps.compareA : d.maps.compareB} · {formatShort(o.date, "en")}</p>
                      <FieldMap
                        focusField={f.id}
                        fills={{ [f.id]: o.value !== null ? { fill: (o.index === "NDVI" ? ndviColor : ndmiColor)(o.value) } : { fill: "#ccc", pattern: "hatch" } }}
                        height={110}
                        labelFor={() => (o.value !== null ? o.value.toFixed(2) : "—")}
                        ariaLabel={`${o.index} ${o.date}: ${o.value ?? d.status.insufficient}`}
                        idPrefix={`cmp${k}`}
                      />
                      <p className="meta" style={{ margin: "6px 0 0" }}>{d.farm.satellite.q[o.quality]}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="form-actions">
            <TactileButton variant="primary" href={`/app/farm/fields/${f.id}`}>{d.maps.openField}</TactileButton>
            <TactileButton variant="secondary" size="sm" onClick={() => setObsOpen(true)}>{d.maps.addObservation}</TactileButton>
          </div>
          <div className="form-actions">
            <TactileButton variant="quiet" size="sm" href="/app/farm/weather">{d.maps.openWeather}</TactileButton>
            <TactileButton variant="quiet" size="sm" href="/app/farm/scenarios">{d.maps.comparePlans}</TactileButton>
            <TactileButton variant="quiet" size="sm" onClick={() => setEditOpen(true)}>{d.maps.editBoundary}</TactileButton>
          </div>
        </div>
      );
    }
    if (mode === "markets") {
      const m = MARKETS.find((x) => x.id === selected)!;
      const s = priceSeries(m.id);
      const at = s.find((p) => p.date === date);
      const last = lastReported(s);
      const f7 = forecast(m.id).points.slice(0, 7);
      const bid = BIDS[m.id]?.[0];
      return (
        <div className="stack">
          <h2 className="sh-t">{lt(m.name, "en")}</h2>
          <p className="meta" style={{ margin: 0 }}>{fmt(d.markets.distance, { km: m.distanceKm })} · {catalog.MARKET_DEFAULTS.variety} · {catalog.MARKET_DEFAULTS.grade}</p>
          <div className="surface surface-pad" style={{ background: "var(--canvas)" }}>
            <p className="label">{d.markets.observed} · {formatDate(date, "en")}</p>
            {at?.status === "reported" ? (
              <p className="kpi num" style={{ fontSize: 26 }}><Money value={at.modal} /> <span className="kpi-unit">/ q</span></p>
            ) : (
              <Status tone="none">{at?.status === "closed" ? d.markets.statusClosed : d.markets.statusNotReported}</Status>
            )}
            {at?.status === "reported" && <p className="meta" style={{ margin: 0 }}>{d.markets.min} <Money value={at.min} /> · {d.markets.max} <Money value={at.max} /></p>}
            {at?.status !== "reported" && last && <p className="meta" style={{ margin: "6px 0 0" }}>{d.markets.lastReport}: {formatDate(last.date, "en")} · <Money value={last.modal} /></p>}
          </div>
          <div className="surface surface-pad" style={{ background: "var(--info-surface)" }}>
            <p className="label" style={{ color: "var(--info-ink)" }}>{d.markets.forecastRange}</p>
            <p className="num" style={{ margin: 0, fontWeight: 750 }}>
              <Money value={Math.min(...f7.map((p) => p.p10)) as Paise} /> – <Money value={Math.max(...f7.map((p) => p.p90)) as Paise} />
            </p>
          </div>
          {bid && <p className="meta" style={{ margin: 0 }}>{d.markets.bids}: <Money value={bid.price} /> · {fmt(d.markets.bidValid, { date: formatShort(bid.validTo, "en") })}</p>}
          <p className="meta">{d.markets.forecastNote}</p>
          <div className="form-actions">
            <TactileButton variant="primary" href={`/app/markets/${m.id}`}>{d.maps.openMarket}</TactileButton>
            <TactileButton variant="secondary" size="sm" href="/app/markets/harvest">{d.maps.compareHarvest}</TactileButton>
          </div>
        </div>
      );
    }
    const r = SUPPLY_REGIONS.find((x) => x.id === selected)!;
    const rg = (v: [number, number] | null, u: string) => (v ? `${formatNumber(v[0], "en")} – ${formatNumber(v[1], "en")} ${u}` : d.markets.supply.notReleased);
    return (
      <div className="stack">
        <h2 className="sh-t">{lt(r.name, "en")}</h2>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Status tone={r.pressure === "HIGH_PRESSURE" ? "warn" : r.pressure === "INSUFFICIENT_EVIDENCE" ? "none" : "ok"}>
            {d.markets.supply.classes[r.pressure]}
          </Status>
          <Status tone="none">{d.markets.supply.demandUnknown}</Status>
        </div>
        <dl className="kv">
          <dt>{d.markets.supply.production}</dt><dd className="num">{rg(r.productionT, d.markets.tonnes)}</dd>
          <dt>{d.markets.supply.arrivals}</dt><dd className="num">{rg(r.arrivalsT, d.markets.tonnes)}</dd>
          <dt>{d.markets.supply.release}</dt><dd>{formatDate(r.release, "en")}</dd>
        </dl>
        <p className="meta">{lt(r.caveat, "en")}</p>
        <div className="form-actions">
          <TactileButton variant="primary" href="/app/markets/supply">{d.maps.openSupply}</TactileButton>
          <TactileButton variant="secondary" size="sm" href="/app/markets">{d.maps.relatedMarkets}</TactileButton>
        </div>
      </div>
    );
  };

  const legend = (
    <div className="map-legend">
      <button type="button" className="btn btn-quiet btn-sm" aria-expanded={legendOpen} onClick={() => setLegendOpen((o) => !o)}>
        {legendOpen ? d.maps.hideLegend : d.maps.showLegend}
      </button>
      {legendOpen && (
        <div className="legend" style={{ marginTop: 4 }}>
          {layer === "stage" && [...new Set(farmFields.map((f) => f.stage))].map((s) => (
            <span key={s}><i className="sw" style={{ background: STAGE_FILL[s] }} />{d.farm.stages[s]}</span>
          ))}
          {layer === "ndvi" && [0.1, 0.3, 0.5, 0.7].map((v) => <span key={v}><i className="sw" style={{ background: ndviColor(v + 0.01) }} />≥ {v}</span>)}
          {layer === "ndmi" && [0, 0.1, 0.2, 0.3].map((v) => <span key={v}><i className="sw" style={{ background: ndmiColor(v + 0.01) }} />≥ {v}</span>)}
          {layer === "soil" && <><span><i className="sw" style={{ background: "#8A6446" }} />{d.maps.soilKinds.lab}</span><span><i className="sw" style={{ background: "#D2B48C" }} />{d.maps.soilKinds.estimate}</span></>}
          {layer === "pressure" && (["HIGH_PRESSURE", "NORMAL_RANGE", "LOW_PRESSURE"] as const).map((k) => <span key={k}><i className="sw" style={{ background: PRESSURE_FILL[k] }} />{d.markets.supply.classes[k]}</span>)}
          {layer === "prices" && <span><i className="sw" style={{ background: "linear-gradient(90deg,#C5D99A,#1F5A2C)" }} />{d.markets.modal}: low → high</span>}
          {layer === "forecast" && <span><i className="sw" style={{ background: "#216B83" }} />{d.markets.forecastRange}</span>}
          {layer !== "weather" && <span><i className="sw hatch" />{d.status.insufficient} / {d.status.cloudy} / {d.markets.statusNotReported}</span>}
          <span>{d.maps.layerHelp[layer]}</span>
        </div>
      )}
    </div>
  );

  const listTable = (
    <div className="ct-table surface">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{d.common.list}</th>
            <th scope="col">{d.maps.layers}</th>
            <th scope="col"><span className="sr-only">{d.common.open}</span></th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((f) => (
            <tr key={f.id} aria-selected={selected === f.id}>
              <th scope="row">{f.label}</th>
              <td>{f.color ? <span className="sw" style={{ background: f.color, display: "inline-block" }} /> : <Status tone="none">{d.maps.noLayerData}</Status>}</td>
              <td>
                <TactileButton variant="quiet" size="sm" onClick={() => select(f.id)}>
                  {d.common.open}
                </TactileButton>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const terrainColorLayer: Layer = layer === "ndvi" || layer === "ndmi" || layer === "soil" ? layer : "stage";

  return (
    <div className="wrap maps-wrap">
      <div className="map-toolbar" role="toolbar" aria-label={d.maps.layers}>
        {modeSwitch}
        <Popover.Root>
          <Popover.Trigger asChild>
            <button type="button" className="btn btn-secondary btn-sm"><Layers aria-hidden />{d.maps.layers}: {d.maps.layer[layer]}</button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="pop" sideOffset={6} align="start">
              <fieldset className="onb-fs">
                <legend className="label">{d.maps.layers}</legend>
                {LAYERS[mode].map((l) => (
                  <label key={l} className="check">
                    <input type="radio" name="ml" checked={layer === l} onChange={() => setState({ layer: l, date: null })} />
                    <span>
                      <b>{d.maps.layer[l]}</b>
                      <span className="meta" style={{ display: "block" }}>{d.maps.layerHelp[l]}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <span className="label">{d.maps.date}</span>
          <select
            className="select"
            style={{ width: "auto", minHeight: 40 }}
            value={date}
            disabled={!dateOpts.length}
            aria-describedby={!dateOpts.length ? "date-na" : undefined}
            onChange={(e) => setState({ date: e.target.value })}
          >
            {dateOpts.length ? dateOpts.map((x) => <option key={x} value={x}>{formatDate(x, "en")}</option>) : <option>—</option>}
          </select>
        </label>
        {!dateOpts.length && <span id="date-na" className="sr-only">{d.maps.unsupported}</span>}
        <label className="srch-input" style={{ flex: "1 1 200px", maxWidth: 280 }}>
          <Search aria-hidden width={18} />
          <span className="sr-only">{d.maps.searchPlaceholder}</span>
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              const hit = features.find((f) => f.label.toLowerCase().includes(e.target.value.trim().toLowerCase()));
              if (e.target.value.trim() && hit) select(hit.id);
            }}
            placeholder={d.maps.searchPlaceholder}
            style={{ minHeight: 42 }}
          />
          {q && (
            <button type="button" className="icon-btn" style={{ width: 36, height: 36 }} onClick={() => setQ("")} aria-label={d.common.clear}>
              <X aria-hidden />
            </button>
          )}
        </label>
        <div role="group" aria-label={d.maps.mapList} style={{ display: "flex", gap: 6 }}>
          <button type="button" className="chip" aria-pressed={view === "map"} onClick={() => setState({ view: null })}>
            <MapIcon aria-hidden width={16} />{d.common.map}
          </button>
          <button type="button" className="chip" aria-pressed={view === "3d"} onClick={() => setState({ view: "3d" })}>
            <Box aria-hidden width={16} />3D plots
          </button>
          <button type="button" className="chip" aria-pressed={view === "list"} onClick={() => setState({ view: "list" })}>
            <List aria-hidden width={16} />{d.common.list}
          </button>
        </div>
        <TactileButton variant="quiet" size="sm" onClick={() => router.replace(`${pathname}?mode=field`, { scroll: false })}>
          <RotateCcw aria-hidden />{d.common.reset}
        </TactileButton>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {selected ? fmt(d.maps.selectedAnnounce, { name: features.find((f) => f.id === selected)?.label ?? "" }) : ""}
      </p>

      <div className="map-grid">
        <div className="map-main">
          {view === "list" ? (
            listTable
          ) : view === "3d" ? (
            <div className="map-frame">
              <FieldElevation3D
                fields={terrainPolygons}
                selectedId={selected}
                onSelect={(id) => select(id)}
                colorFor={(id) => colorForField(id, terrainColorLayer) ?? "#9AA69D"}
              />
              <div className="map-ctrls" style={{ flexDirection: "row", gap: 6 }} role="group" aria-label="3D Terrain colour layer">
                {(["stage", "ndvi", "ndmi"] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    className="chip"
                    aria-pressed={terrainColorLayer === l}
                    onClick={() => setState({ mode: "field", layer: l })}
                  >
                    {l === "stage" ? "Stage" : l.toUpperCase()}
                  </button>
                ))}
              </div>
              <span className="map-badge">3D plots (sample; raised for viewing, not measured height) · Click any plot to inspect ({d.maps.layer[terrainColorLayer]})</span>
            </div>
          ) : useCanvas ? (
            <div className="map-frame">
              <MapCanvas
                handleRef={handle}
                mode={mode}
                features={features}
                selected={selected}
                onSelect={select}
                onFail={() => setFailed(true)}
                reducedMotion={motion !== "full"}
                context={CONTEXT_PLOTS.map((p) => p.ring as unknown as [number, number][])}
                canal={CANAL_POLYGON as unknown as [number, number][]}
                label={d.maps.canvasLabel}
              />
              <div className="map-ctrls" role="group" aria-label={d.maps.layers}>
                <button type="button" className="map-btn" onClick={() => handle.current?.zoomIn()} aria-label={d.maps.zoomIn}><Plus aria-hidden /></button>
                <button type="button" className="map-btn" onClick={() => handle.current?.zoomOut()} aria-label={d.maps.zoomOut}><Minus aria-hidden /></button>
                <button type="button" className="map-btn" onClick={() => handle.current?.fit()} aria-label={d.maps.fitAll}><Maximize2 aria-hidden /></button>
                <button type="button" className="map-btn" onClick={() => handle.current?.north()} aria-label={d.maps.north}><Compass aria-hidden /></button>
              </div>
              <span className="map-badge">{d.maps.demoMap}</span>
            </div>
          ) : (
            <div>
              <Notice tone="info" title={d.maps.fallback} />
              <div style={{ marginTop: 12 }}>
                {mode === "field" ? (
                  <FieldMap
                    interactive
                    fills={Object.fromEntries(features.filter((f) => f.id !== "wx-cell" && f.id in FIELD_GEOMETRY).map((f) => [f.id, f.color ? { fill: f.color } : { fill: "#ccc", pattern: "hatch" as const }]))}
                    selected={selected}
                    onSelect={select}
                    fitFields={mappedFarmFields.length ? mappedFarmFields : undefined}
                    height={420}
                    labelFor={(id) => features.find((f) => f.id === id)?.label ?? id}
                    ariaLabel={d.maps.canvasLabel}
                  />
                ) : (
                  <RegionMap
                    selected={mode === "regional" ? selected : null}
                    onSelect={mode === "regional" ? select : undefined}
                    showRegions={mode === "regional"}
                    showMarkets={mode === "markets"}
                    selectedMarket={mode === "markets" ? selected : null}
                    onSelectMarket={mode === "markets" ? select : undefined}
                    height={420}
                    label={d.maps.canvasLabel}
                    regionLabel={(id) => lt(SUPPLY_REGIONS.find((r) => r.id === id)?.name, "en")}
                    marketLabel={(id) => lt(MARKETS.find((m) => m.id === id)?.name, "en")}
                  />
                )}
              </div>
            </div>
          )}
          {legend}
          <p className="meta num">{fmt(d.maps.results, { n: filtered.length })}{mode === "field" ? ` · ${d.maps.scaleNote}` : ""}</p>
        </div>
        <aside className="map-inspector surface surface-pad" aria-label={d.maps.inspector}>
          {selected && (
            <TactileButton variant="quiet" size="sm" className="float-right" onClick={() => select(null)}>
              {d.common.clearSelection}
            </TactileButton>
          )}
          {inspector()}
        </aside>
      </div>
      <ObservationDialog open={obsOpen} onOpenChange={setObsOpen} fieldId={mode === "field" && selected && selected !== "wx-cell" ? selected : undefined} />
      {mode === "field" && selected && selected !== "wx-cell" && (
        <FieldDraftDialog open={editOpen} onOpenChange={setEditOpen} field={allFields.find((f) => f.id === selected)} />
      )}
    </div>
  );
}
