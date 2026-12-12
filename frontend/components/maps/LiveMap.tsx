"use client";
/**
 * Real 3D map of the live area: Sentinel-2 imagery and indices draped over Copernicus elevation,
 * OSM names, live weather, and farmer-drawn fields measured from the 10 m data. All files are same-origin.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { GeoJSONSource, Map as MLMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { ChevronDown, ChevronUp, Compass, Maximize2, Minus, Plus, RotateCcw, RotateCw, Search } from "lucide-react";
import { useI18n, fmt } from "@/lib/i18n";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { useLiveWeather, useReference, useSatellite, type Reference, type Satellite } from "@/lib/data/live";
import { getLocal } from "@/lib/api/client";
import { acres, decode, sample, zonal, type BBox, type LonLat, type Raster, type Stats } from "@/lib/geo-raster";
import { AP_BOUNDS, DEFAULT_POINT } from "@/lib/weather";
import { ndviColor, ndmiColor } from "@/components/data/FieldMap";
import { useMotion } from "@/components/layout/Prefs";
import { Notice, SectionHead } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { hasWebGL } from "./MapCanvas";

type Layer = "satellite" | "ndvi" | "ndmi" | "terrain";
const LAYERS: Layer[] = ["satellite", "ndvi", "ndmi", "terrain"];
const FIELD_KEY = "kairos-live-field";
const subscribeNoop = () => () => {};
const regional = (path: string) => `/regional/${path}`;
const corners = ([w, s, e, n]: BBox): [LonLat, LonLat, LonLat, LonLat] => [[w, n], [e, n], [e, s], [w, s]];

async function pixels(path: string, signal: AbortSignal) {
  const bitmap = await createImageBitmap(await (await getLocal(path, signal)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width; canvas.height = bitmap.height;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bitmap, 0, 0);
  return g.getImageData(0, 0, canvas.width, canvas.height);
}

/** Index data -> colour overlay; cloud and no-data pixels are hatched grey, never a value. */
function colourise(raster: Raster, index: "ndvi" | "ndmi"): Promise<string> {
  const channel = index === "ndvi" ? 0 : 1;
  const lut = Array.from({ length: 256 }, (_, b) => {
    const hex = (index === "ndvi" ? ndviColor : ndmiColor)(decode(b));
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  });
  const out = new ImageData(raster.width, raster.height);
  for (let i = 0, p = 0; i < out.data.length; i += 4, p++) {
    const stripe = ((p % raster.width) + Math.floor(p / raster.width)) % 12 < 3;
    const rgb = raster.data[i + 2]! < 128 ? (stripe ? [142, 154, 145] : [225, 228, 224]) : lut[raster.data[i + channel]!]!;
    out.data[i] = rgb[0]!; out.data[i + 1] = rgb[1]!; out.data[i + 2] = rgb[2]!; out.data[i + 3] = 255;
  }
  const canvas = document.createElement("canvas");
  canvas.width = raster.width; canvas.height = raster.height;
  canvas.getContext("2d")!.putImageData(out, 0, 0);
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(URL.createObjectURL(b)) : fail(new Error("canvas"))), "image/png"));
}

/** Ground height at a point, read from the same terrarium tiles the 3D surface uses. */
async function elevation([lon, lat]: LonLat, zoom: number, signal: AbortSignal): Promise<number> {
  const scale = 2 ** zoom;
  const x = ((lon + 180) / 360) * scale;
  const y = ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * scale;
  const tile = await pixels(regional(`dem/${zoom}/${Math.floor(x)}/${Math.floor(y)}.png`), signal);
  const i = (Math.floor((y % 1) * 256) * 256 + Math.floor((x % 1) * 256)) * 4;
  return tile.data[i]! * 256 + tile.data[i + 1]! + tile.data[i + 2]! / 256 - 32768;
}

type GeoData = Extract<Parameters<GeoJSONSource["setData"]>[0], { type: string }>;
function fieldData(ring: LonLat[]): GeoData {
  const features: Extract<GeoData, { type: "FeatureCollection" }>["features"] = ring.map((p) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
  if (ring.length >= 2) features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring.length >= 3 ? [...ring, ring[0]!] : ring } });
  if (ring.length >= 3) features.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...ring, ring[0]!]] } });
  return { type: "FeatureCollection", features };
}

function savedField(): LonLat[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(FIELD_KEY) ?? "[]");
    return Array.isArray(v) && v.every((p) => Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number") ? (v as LonLat[]) : [];
  } catch { return []; }
}

export function LiveMap({ modeSwitch }: { modeSwitch: React.ReactNode }) {
  const { d } = useI18n();
  const t = d.maps.live;
  const satellite = useSatellite();
  return (
    <div className="wrap maps-wrap">
      {satellite.data ? (
        <Explorer sat={satellite.data} modeSwitch={modeSwitch} />
      ) : (
        <>
          <div className="map-toolbar">{modeSwitch}</div>
          {satellite.status === "loading" ? <p role="status" className="meta">{d.common.loading}</p> : <Notice tone="warn" title={t.missing} />}
        </>
      )}
    </div>
  );
}

function Explorer({ sat, modeSwitch }: { sat: Satellite; modeSwitch: React.ReactNode }) {
  const { d } = useI18n();
  const t = d.maps.live;
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const motion = useMotion();
  const webgl = useSyncExternalStore(subscribeNoop, () => sp.get("nowebgl") !== "1" && hasWebGL(), () => true);
  const layer = LAYERS.find((l) => l === sp.get("layer")) ?? "satellite";
  const scene = sat.scenes.find((s) => s.date === sp.get("date")) ?? sat.scenes[0]!;
  const threeD = sp.get("view") !== "2d";
  const setState = (patch: Record<string, string>) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) p.set(k, v);
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };

  const reference = useReference().data;
  const [ring, setRing] = useState<LonLat[]>(savedField);
  const [drawing, setDrawing] = useState(false);
  const [point, setPoint] = useState<LonLat | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [exaggeration, setExaggeration] = useState(2);
  const [rasters, setRasters] = useState<Record<string, Raster>>({});
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const click = useRef<(p: LonLat) => void>(() => {});
  const duration = motion === "full" ? 500 : 0;
  const weatherAt = point && point[1] >= AP_BOUNDS.minLat && point[0] <= AP_BOUNDS.maxLon ? point : ([DEFAULT_POINT.lon, DEFAULT_POINT.lat] as LonLat);
  const weather = useLiveWeather(Math.round(weatherAt[1] * 1000) / 1000, Math.round(weatherAt[0] * 1000) / 1000);

  useEffect(() => { click.current = (p) => { if (drawing) setRing((r) => [...r, p]); else { setHeight(null); setPoint(p); } }; }, [drawing]);
  useEffect(() => { localStorage.setItem(FIELD_KEY, JSON.stringify(ring)); }, [ring]);

  // index data is large: load only what is on screen (all passes only for a finished field)
  const requested = useRef(new Set<string>());
  const needsAll = ring.length >= 3 && !drawing;
  const needsCurrent = layer === "ndvi" || layer === "ndmi" || point !== null;
  useEffect(() => {
    for (const s of sat.scenes) {
      const key = `${sat.fetchedAt}/${s.date}`;
      if (!(needsAll || (needsCurrent && s.date === scene.date)) || requested.current.has(key)) continue;
      requested.current.add(key);
      pixels(regional(s.data), new AbortController().signal)
        .then((img) => setRasters((r) => ({ ...r, [s.date]: { data: img.data, width: img.width, height: img.height, bbox: sat.bbox } })))
        .catch(() => requested.current.delete(key));
    }
  }, [sat, scene.date, needsAll, needsCurrent]);

  useEffect(() => {
    if (!point) return;
    const controller = new AbortController();
    elevation(point, sat.demZoom[1], controller.signal).then((h) => { if (!controller.signal.aborted) setHeight(h); }).catch(() => {});
    return () => controller.abort();
  }, [point, sat]);

  // map: created once
  useEffect(() => {
    if (!webgl) return;
    let cancelled = false;
    let m: MLMap | null = null;
    (async () => {
      try {
        const ml = await import("maplibre-gl");
        if (cancelled || !el.current) return;
        ml.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
        const [w, s, e, n] = sat.bbox;
        const dem = { type: "raster-dem" as const, tiles: [`${window.location.origin}/regional/dem/{z}/{x}/{y}.png`], tileSize: 256, encoding: "terrarium" as const, minzoom: sat.demZoom[0], maxzoom: sat.demZoom[1], bounds: sat.bbox };
        m = new ml.Map({
          container: el.current,
          style: {
            version: 8,
            sources: { dem, shade: dem },
            layers: [
              { id: "bg", type: "background", paint: { "background-color": "#DDE3D7" } },
              { id: "shade", type: "hillshade", source: "shade", paint: { "hillshade-exaggeration": 0.35 } },
            ],
          },
          center: [80.6, 16.49], zoom: 12.1, pitch: 60, maxBounds: [[w - 0.08, s - 0.08], [e + 0.08, n + 0.08]],
          minZoom: 10, maxZoom: 16.5, maxPitch: 75, attributionControl: false, cooperativeGestures: true,
        });
        map.current = m;
        m.getCanvas().setAttribute("aria-label", t.label);
        m.on("webglcontextlost", () => setFailed(true));
        m.on("load", () => {
          if (!m) return;
          m.addSource("field", { type: "geojson", data: fieldData([]) });
          m.addLayer({ id: "field-fill", type: "fill", source: "field", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#FFD54A", "fill-opacity": 0.2 } });
          m.addLayer({ id: "field-line", type: "line", source: "field", paint: { "line-color": "#FFD54A", "line-width": 3 } });
          m.addLayer({ id: "field-dot", type: "circle", source: "field", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 5, "circle-color": "#FFD54A", "circle-stroke-color": "#14251B", "circle-stroke-width": 2 } });
          m.on("click", (ev) => click.current([ev.lngLat.lng, ev.lngLat.lat]));
          el.current?.setAttribute("data-loaded", "1");
          setReady(true);
        });
      } catch { setFailed(true); }
    })();
    return () => { cancelled = true; setReady(false); m?.remove(); map.current = null; };
  }, [webgl, sat, t.label]);

  // imagery / index overlay
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    let cancelled = false, blobUrl = "";
    (async () => {
      const index = layer === "ndvi" || layer === "ndmi" ? layer : null;
      const raster = rasters[scene.date];
      const url = index ? (raster ? (blobUrl = await colourise(raster, index)) : null) : layer === "satellite" ? regional(scene.rgb) : null;
      if (cancelled) return;
      if (m.getLayer("image")) { m.removeLayer("image"); m.removeSource("image"); }
      if (!url) return;
      m.addSource("image", { type: "image", url, coordinates: corners(sat.bbox) });
      m.addLayer({ id: "image", type: "raster", source: "image", paint: { "raster-fade-duration": 0 } }, "shade");
    })().catch(() => {});
    return () => { cancelled = true; if (blobUrl) window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5000); };
  }, [ready, layer, scene, rasters, sat]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    m.setTerrain(threeD ? { source: "dem", exaggeration } : null);
  }, [ready, threeD, exaggeration]);
  useEffect(() => {
    if (ready) map.current?.easeTo({ pitch: threeD ? 60 : 0, duration });
  }, [ready, threeD, duration]);
  useEffect(() => {
    if (ready) (map.current?.getSource("field") as GeoJSONSource | undefined)?.setData(fieldData(ring));
  }, [ready, ring]);

  // OSM roads, water and place names
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !reference) return;
    const markers: Marker[] = [];
    let cancelled = false;
    if (!m.getSource("osm")) {
      m.addSource("osm", { type: "geojson", data: reference as unknown as GeoData });
      m.addLayer({ id: "osm-road", type: "line", source: "osm", filter: ["==", ["get", "kind"], "road"], paint: { "line-color": "#FFFFFF", "line-opacity": 0.6, "line-width": 1.2 } }, "field-fill");
      m.addLayer({ id: "osm-water", type: "line", source: "osm", filter: ["==", ["get", "kind"], "water"], paint: { "line-color": "#7FC4E0", "line-width": 1.6 } }, "field-fill");
    }
    import("maplibre-gl").then((ml) => {
      if (cancelled) return;
      // cities first; skip a label that would sit on top of one already placed
      const places = reference.features.flatMap((f) => (f.geometry.type === "Point" && f.properties.name ? [{ name: f.properties.name, at: f.geometry.coordinates, rank: f.properties.rank ?? 9 }] : []));
      const placed: LonLat[] = [];
      for (const f of places.sort((a, b) => a.rank - b.rank)) {
        if (placed.some(([x, y]) => Math.abs(x - f.at[0]) < 0.022 && Math.abs(y - f.at[1]) < 0.009)) continue;
        placed.push(f.at);
        const div = document.createElement("div");
        div.className = "map-label"; div.textContent = f.name; div.setAttribute("aria-hidden", "true");
        markers.push(new ml.Marker({ element: div }).setLngLat(f.at).addTo(m));
      }
    });
    return () => { cancelled = true; markers.forEach((x) => x.remove()); };
  }, [ready, reference]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !point) return;
    let marker: Marker | null = null, cancelled = false;
    import("maplibre-gl").then((ml) => { if (!cancelled) marker = new ml.Marker({ color: "#063822" }).setLngLat(point).addTo(m); });
    return () => { cancelled = true; marker?.remove(); };
  }, [ready, point]);

  const go = useCallback((to: LonLat) => { map.current?.easeTo({ center: to, zoom: 14, duration }); setHeight(null); setPoint(to); }, [duration]);
  const matches = q.trim().length >= 2 ? named(reference, q.trim().toLowerCase()) : [];
  const value = point && rasters[scene.date] ? sample(rasters[scene.date]!, point) : null;
  const history: { date: string; stats: Stats }[] = ring.length >= 3 && !drawing ? sat.scenes.flatMap((s) => (rasters[s.date] ? [{ date: s.date, stats: zonal(rasters[s.date]!, ring) }] : [])) : [];
  const area = acres(ring);
  const w = weather.data;
  const reading = (v: number | null, unit: string) => (v === null ? d.farm.weather.missingObs : `${formatNumber(v, "en", 1)} ${unit}`);
  const two = (v: number | undefined) => (v === undefined ? "—" : v.toFixed(2));
  const ctl = (label: string, icon: React.ReactNode, run: (m: MLMap) => void) => (
    <button type="button" className="map-btn" aria-label={label} title={label} onClick={() => map.current && run(map.current)}>{icon}</button>
  );

  return (
    <>
      <div className="map-toolbar" role="toolbar" aria-label={d.maps.layers}>
        {modeSwitch}
        <div role="radiogroup" aria-label={d.maps.layers} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {LAYERS.map((l) => (
            <button key={l} type="button" role="radio" className="chip" aria-checked={layer === l} onClick={() => setState({ layer: l })}>{t.layer[l]}</button>
          ))}
        </div>
        <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0, maxWidth: "100%" }}>
          <span className="label">{t.pass}</span>
          <select className="select" style={{ width: "auto", minWidth: 0, maxWidth: "100%", minHeight: 40 }} value={scene.date} disabled={layer === "terrain"} onChange={(e) => setState({ date: e.target.value })}>
            {sat.scenes.map((s) => <option key={s.date} value={s.date}>{fmt(t.passOption, { date: formatDate(s.date, "en"), cloud: formatNumber(s.cloudPct, "en", 1) })}</option>)}
          </select>
        </label>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className="chip" aria-pressed={threeD} onClick={() => setState({ view: "3d" })}>{t.view3d}</button>
          <button type="button" className="chip" aria-pressed={!threeD} onClick={() => setState({ view: "2d" })}>{t.view2d}</button>
        </div>
        <label className="srch-input" style={{ flex: "1 1 220px", maxWidth: 320 }}>
          <Search aria-hidden width={18} />
          <span className="sr-only">{t.search}</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} style={{ minHeight: 42 }} />
        </label>
      </div>
      {q.trim().length >= 2 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          {matches.length ? matches.map((m) => <button key={m.name} type="button" className="chip" onClick={() => { go(m.at); setQ(""); }}>{m.name}</button>) : <p role="status" className="meta">{t.noMatch}</p>}
        </div>
      )}

      <div className="map-grid">
        <div className="map-main">
          {webgl && !failed ? (
            <div className="map-frame">
              <div ref={el} className="map-canvas" role="region" aria-label={t.label} style={{ position: "absolute", inset: 0, cursor: drawing ? "crosshair" : undefined }} />
              <div className="map-ctrls" role="group" aria-label={d.maps.layers} style={{ flexDirection: "column", flexWrap: "wrap-reverse", maxHeight: "calc(100% - 16px)" }}>
                {ctl(d.maps.zoomIn, <Plus aria-hidden />, (m) => m.zoomIn({ duration }))}
                {ctl(d.maps.zoomOut, <Minus aria-hidden />, (m) => m.zoomOut({ duration }))}
                {ctl(t.tiltUp, <ChevronUp aria-hidden />, (m) => m.easeTo({ pitch: Math.min(75, m.getPitch() + 15), duration }))}
                {ctl(t.tiltDown, <ChevronDown aria-hidden />, (m) => m.easeTo({ pitch: Math.max(0, m.getPitch() - 15), duration }))}
                {ctl(t.rotateLeft, <RotateCcw aria-hidden />, (m) => m.easeTo({ bearing: m.getBearing() - 30, duration }))}
                {ctl(t.rotateRight, <RotateCw aria-hidden />, (m) => m.easeTo({ bearing: m.getBearing() + 30, duration }))}
                {ctl(d.maps.north, <Compass aria-hidden />, (m) => m.resetNorth({ duration }))}
                {ctl(d.maps.fitAll, <Maximize2 aria-hidden />, (m) => m.fitBounds([[sat.bbox[0], sat.bbox[1]], [sat.bbox[2], sat.bbox[3]]], { duration, pitch: threeD ? 60 : 0 }))}
              </div>
              <span className="map-badge">{layer === "terrain" ? t.layer.terrain : `${t.layer[layer]} · ${formatDate(scene.date, "en")}`}</span>
            </div>
          ) : (
            <div>
              <Notice tone="info" title={d.maps.fallback} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={regional(scene.rgb)} alt={t.label} style={{ width: "100%", borderRadius: 12, marginTop: 12 }} />
            </div>
          )}
          <p className="meta">{t.help[layer]}</p>
          {(layer === "ndvi" || layer === "ndmi") && (
            <div className="legend">
              {(layer === "ndvi" ? [0.1, 0.3, 0.5, 0.7, 0.9] : [0, 0.1, 0.2, 0.3]).map((v) => <span key={v}><i className="sw" style={{ background: (layer === "ndvi" ? ndviColor : ndmiColor)(v + 0.01) }} />≥ {v}</span>)}
              <span><i className="sw hatch" />{t.noValue}</span>
            </div>
          )}
          {threeD && (
            <label className="meta" style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {fmt(t.height, { x: exaggeration })}
              <input type="range" min={1} max={4} step={0.5} value={exaggeration} onChange={(e) => setExaggeration(Number(e.target.value))} />
            </label>
          )}
          <p className="meta">{t.attribution} · {fmt(t.fetched, { date: formatDateTime(sat.fetchedAt, "en") })}</p>
        </div>

        <aside className="stack" aria-label={d.maps.inspector}>
          <section className="surface surface-pad">
            <SectionHead id="m-wx" title={d.farm.weather.now} sub={w ? `${formatDateTime(w.current.time, "en")} IST · ${formatNumber(weatherAt[1], "en", 3)}° N, ${formatNumber(weatherAt[0], "en", 3)}° E` : undefined} />
            {w ? (
              <dl className="kv">
                <dt>{d.farm.weather.temp}</dt><dd className="num">{reading(w.current.tempC, "°C")}</dd>
                <dt>{d.farm.weather.humidity}</dt><dd className="num">{reading(w.current.humidity, "%")}</dd>
                <dt>{d.farm.weather.wind}</dt><dd className="num">{reading(w.current.windKmh, "km/h")}</dd>
                <dt>{d.maps.rainNext}</dt><dd className="num">{reading(weekRain(w.days.filter((x) => x.date >= w.today).slice(0, 7)), d.units.mm)}</dd>
              </dl>
            ) : <p className="meta">{weather.status === "error" ? d.farm.weather.unavailable : d.common.loading}</p>}
            <TactileButton variant="secondary" size="sm" href={`/app/farm/weather?lat=${weatherAt[1].toFixed(3)}&lon=${weatherAt[0].toFixed(3)}`}>{t.weatherHere}</TactileButton>
          </section>

          <section className="surface surface-pad" aria-live="polite">
            <SectionHead id="m-pt" title={t.point} />
            <TactileButton variant="quiet" size="sm" onClick={() => { const c = map.current?.getCenter(); if (c) { setHeight(null); setPoint([c.lng, c.lat]); } }}>{t.readCentre}</TactileButton>
            {!point ? <p className="meta">{t.hint}</p> : (
              <>
                <dl className="kv">
                  <dt>NDVI</dt><dd className="num">{two(value?.ndvi)}</dd>
                  <dt>NDMI</dt><dd className="num">{two(value?.ndmi)}</dd>
                  <dt>{t.elevation}</dt><dd className="num">{height === null ? "—" : `${formatNumber(height, "en", 0)} m`}</dd>
                </dl>
                {!value && <p className="meta">{t.noValue}</p>}
              </>
            )}
          </section>

          <section className="surface surface-pad">
            <SectionHead id="m-fd" title={t.yourField} sub={t.savedNote} />
            {drawing && <p className="meta" role="status">{t.drawing}</p>}
            <div className="form-actions">
              {!drawing && <TactileButton variant="primary" size="sm" onClick={() => { setRing([]); setDrawing(true); }}>{t.draw}</TactileButton>}
              {drawing && <TactileButton variant="secondary" size="sm" onClick={() => { const c = map.current?.getCenter(); if (c) setRing((r) => [...r, [c.lng, c.lat]]); }}>{t.addCentre}</TactileButton>}
              {drawing && <TactileButton variant="quiet" size="sm" onClick={() => setRing((r) => r.slice(0, -1))}>{t.undo}</TactileButton>}
              {drawing && ring.length >= 3 && <TactileButton variant="primary" size="sm" onClick={() => setDrawing(false)}>{t.finish}</TactileButton>}
              {!!ring.length && <TactileButton variant="quiet" size="sm" onClick={() => { setRing([]); setDrawing(false); }}>{t.clear}</TactileButton>}
            </div>
            {ring.length >= 3 && (
              <dl className="kv"><dt>{t.area}</dt><dd className="num">{formatNumber(area, "en", 2)} {d.units.acre}</dd></dl>
            )}
            {!!history.length && (history[0]!.stats.pixels < 4 ? <p className="meta">{t.tooSmall}</p> : (
              <>
                <p className="label">{t.history}</p>
                <table className="table">
                  <thead><tr><th scope="col">{t.date}</th><th scope="col" className="r">NDVI</th><th scope="col" className="r">NDMI</th><th scope="col" className="r">{t.clearPct}</th></tr></thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={h.date}>
                        <th scope="row">{formatDate(h.date, "en")}</th>
                        <td className="r num">{two(h.stats.ndvi?.[1])}</td>
                        <td className="r num">{two(h.stats.ndmi?.[1])}</td>
                        <td className="r num">{h.stats.validPct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ))}
          </section>
        </aside>
      </div>
    </>
  );
}

/** A total is only a total when every day is known. */
const weekRain = (days: { rainMm: number | null }[]) => (days.length && days.every((x) => x.rainMm !== null) ? days.reduce((s, x) => s + x.rainMm!, 0) : null);

function named(reference: Reference | null, needle: string): { name: string; at: LonLat }[] {
  const out = new Map<string, LonLat>();
  for (const f of reference?.features ?? []) {
    const { name } = f.properties;
    if (!name.toLowerCase().includes(needle) || out.has(name)) continue;
    out.set(name, f.geometry.type === "Point" ? f.geometry.coordinates : f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)]!);
    if (out.size === 8) break;
  }
  return [...out].map(([name, at]) => ({ name, at }));
}
