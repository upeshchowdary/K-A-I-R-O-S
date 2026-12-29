"use client";
/** Marking a field: tap its corners on the photo, or stand on them. And the field's own card, with what the satellite saw of it. */
import type { GeoJSONSource, Map as MLMap, Marker } from "maplibre-gl";
import { ArrowRight, Footprints, Pencil, RotateCcw, Spline, Trash2, Undo2, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import Link from "@/inside/Link";
import { useI18n } from "@/lib/i18n";
import { acresAndCents } from "@/lib/maps/agro";
import { Button, Ghost, Input, Lines, say } from "../kit";
import { T, TONE } from "../desk/look";
import { fill, shortDay } from "../words";
import type { Point } from "./data";
import { moveHome } from "../land/own";
import { askLooks, clearOnes, useLooks } from "../land/seen";
import { land, measure, middle, readLand, useLand, type About, type Land } from "./land";
import s from "./maps.module.css";

/** "1 acre 20 cents", the way land is spoken of here. */
export function useArea() {
  const t = useI18n().d.inside.maps.field;
  return (acres: number) => { const a = acresAndCents(acres); return [a.acres > 0 ? fill(a.acres === 1 ? t.acre : t.acres, { n: a.acres }) : "", a.cents > 0 || a.acres === 0 ? fill(a.cents === 1 ? t.cent : t.cents, { n: a.cents }) : ""].filter(Boolean).join(" "); };
}

const shape = (all: { ring: Point[]; id: string }[]) => ({ type: "FeatureCollection" as const, features: all.filter((l) => l.ring.length > 1).map((l) => ({ type: "Feature" as const, properties: { id: l.id }, geometry: l.ring.length > 2 ? { type: "Polygon" as const, coordinates: [[...l.ring, l.ring[0]!]] } : { type: "LineString" as const, coordinates: l.ring } })) });
/** Outlines of saved fields and of the one being marked, on whichever map is given. */
function paint(m: MLMap, id: string, data: ReturnType<typeof shape>, look: { line: string; fill: string; dash?: boolean }) {
  const has = m.getSource(id) as GeoJSONSource | undefined;
  if (has) { has.setData(data); return; }
  m.addSource(id, { type: "geojson", data });
  m.addLayer({ id: `${id}-fill`, type: "fill", source: id, filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": look.fill, "fill-opacity": 0.2 } });
  m.addLayer({ id: `${id}-edge`, type: "line", source: id, layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#0b2a1b", "line-width": 6, "line-opacity": 0.45 } });
  m.addLayer({ id: `${id}-line`, type: "line", source: id, layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": look.line, "line-width": 3 } });
}
export function useOutlines(map: MLMap | null, glass: { current: { m: MLMap } | null }, ready: boolean, ring: Point[]) {
  const all = useLand();
  useEffect(() => { for (const m of [map, ready ? glass.current?.m : null]) { if (!m) continue; const go = () => { paint(m, "land", shape(all), { line: "#ffffff", fill: "#ffffff" }); paint(m, "marking", shape([{ id: "now", ring }]), { line: "#ffcf5c", fill: "#ffcf5c" }); }; try { go(); } catch { /* the style is not there yet */ m.once("style.load", go); } } }, [map, glass, all, ring, ready]);
}

/** One handle on every corner; it can be dragged with a finger. */
export function useCorners(map: MLMap | null, ml: typeof import("maplibre-gl") | null, ring: Point[], set: (r: Point[]) => void, grab: () => void) {
  const marks = useRef<Marker[]>([]);
  const now = useRef(ring);
  const held = useRef(grab);
  useEffect(() => { now.current = ring; held.current = grab; });
  useEffect(() => {
    if (!map || !ml) return;
    while (marks.current.length > ring.length) marks.current.pop()!.remove();
    ring.forEach((p, i) => {
      const old = marks.current[i];
      if (old) { const at = old.getLngLat(); if (at.lng !== p[0] || at.lat !== p[1]) old.setLngLat(p); return; }
      const el = document.createElement("div"); el.className = s.corner!; el.append(document.createElement("i"));
      const m = new ml.Marker({ element: el, draggable: true }).setLngLat(p).addTo(map);
      m.on("dragstart", () => held.current());
      m.on("drag", () => { const at = m.getLngLat(); set(now.current.map((q, k) => (marks.current[k] === m ? [at.lng, at.lat] : q))); });
      marks.current[i] = m;
    });
  }, [map, ml, ring, set]);
  useEffect(() => () => { marks.current.forEach((m) => m.remove()); marks.current = []; }, [map]);
}

/** What is being drawn: a new field, a first shape for a field that was only a name and a size, or new corners for a marked one. */
export interface Drawing { id: string; name: string; again: boolean; about?: About }
export function Marking({ ring, far, undo, clear, stand, close, done, old }: { ring: Point[]; far: boolean; undo?: () => void; clear: () => void; stand: () => void; close: () => void; done: (l: Land, undo?: () => void) => void; old: Drawing | null }) {
  const own = useI18n().d.inside.land;
  const t = useI18n().d.inside.maps.field;
  const area = useArea();
  const many = useLand().length;
  const [name, setName] = useState(old?.name ?? ""), title = old?.again ? own.shapeTitle : t.mark;
  const save = () => {
    if (old?.again) { const back = land.reshape(old.id, ring, m.acres), now = readLand().find((l) => l.id === old.id); if (now) done(now, back); return; }
    const one = land.add({ id: old?.id, about: old?.about, name: name.trim() || (many ? fill(t.nth, { n: many + 1 }) : t.mine), ring, acres: m.acres });
    // from now on Today and My farm show this ground instead of the sample
    moveHome();
    done(one);
  };
  const m = measure(ring);
  const hint = far ? t.closer : ring.length < 3 ? fill(ring.length ? t.more : t.first, { n: 3 - ring.length }) : m.wrong ? t.wrong[m.wrong] : fill(t.round, { n: Math.round(m.round) });
  return (
    <motion.section className={s.marking} aria-label={title} initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40, transition: { duration: 0.16 } }} transition={{ type: "spring", stiffness: 320, damping: 32 }}>
      <header><div><p>{title}{old && ` (${old.name})`}</p><h2 aria-live="polite">{m.acres ? area(m.acres) : far && !ring.length ? t.where : t.tap}</h2><small data-bad={(ring.length > 2 && !!m.wrong) || undefined} role="status">{hint}</small></div><button type="button" className={s.x} aria-label={t.stop} onClick={close}><X size={20} /></button></header>
      <div className={s.tools}><Button icon={Footprints} onClick={stand}>{t.stand}</Button><Button icon={Undo2} disabled={!undo} onClick={undo}>{t.undo}</Button><Button icon={RotateCcw} disabled={!ring.length} onClick={clear}>{t.again}</Button></div>
      {ring.length > 2 && !m.wrong && <form className={s.naming} onSubmit={(e) => { e.preventDefault(); save(); }}>{!old?.again && <Input value={name} maxLength={40} placeholder={many ? fill(t.nth, { n: many + 1 }) : t.mine} aria-label={t.name} onChange={(e) => setName(e.target.value)} />}<Button look="main" type="submit">{t.save}</Button></form>}
    </motion.section>
  );
}

/** What the satellite saw of this field in the last weeks, day by day. */
export function FieldCard({ field, close, shape, box }: { field: Land; close: () => void; shape: () => void; box: Ref<HTMLElement> }) {
  const own = useI18n().d.inside.land;
  const t = useI18n().d.inside.maps.field;
  const area = useArea();
  const looked = useLooks(useMemo(() => [field], [field]))[field.id]!, seen = looked.status;
  const [edit, setEdit] = useState<string | null>(null);
  const rename = () => { if (edit === null) { setEdit(field.name); return; } if (edit.trim()) land.rename(field.id, edit.trim()); setEdit(null); };
  const points = clearOnes(looked.passes).map((p) => ({ x: T(p.date), day: p.date, y: Math.round(p.green * 100) }));
  const last = points.at(-1), before = points.at(-2);
  const is = !last ? null : last.y >= 60 ? t.is.strong : last.y >= 40 ? t.is.growing : last.y >= 20 ? t.is.thin : t.is.bare;
  const way = !last || !before ? "" : last.y - before.y > 3 ? t.up : last.y - before.y < -3 ? t.down : t.same;
  return (
    <motion.section ref={box} className={s.fieldCard} aria-label={field.name} initial={{ opacity: 0, x: 32 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 32, transition: { duration: 0.16 } }} transition={{ type: "spring", stiffness: 300, damping: 32 }} onKeyDown={(e) => { if (e.key !== "Escape") return; if (edit === null) close(); else setEdit(null); }}>
      <header><div>{edit === null ? <h2>{field.name}</h2> : <form onSubmit={(e) => { e.preventDefault(); rename(); }}><Input autoFocus value={edit} maxLength={40} aria-label={t.name} onChange={(e) => setEdit(e.target.value)} /></form>}<p>{area(field.acres)}</p></div><button type="button" className={s.x} aria-label={t.close} onClick={close}><X size={20} /></button></header>
      {seen === "wait" ? <Ghost h="11rem" /> : last ? <>
        <p className={s.state} data-low={last.y < 40 || undefined}><strong>{is}</strong>{way && <span>{way}</span>}</p>
        {points.length > 1 && <Lines label={t.seen} height={150} right={12} from={points[0]!.x} to={last.x} ticks={[points[0]!, last].map((p) => ({ at: p.x, text: shortDay(p.day) }))} format={(v) => `${v}%`} marks={points.map((p) => p.x)} series={[{ id: field.id, tone: TONE.profit, area: true, points }]} tip={(i) => <><strong>{points[i]!.y}%</strong><p>{shortDay(points[i]!.day)}</p></>} />}
        <small>{fill(t.from, { day: shortDay(last.day) })}</small>
      </> : <div className={s.nothing}><p>{seen === "failed" ? t.failed : t.cloudy}</p>{seen === "failed" && <Button onClick={() => askLooks([field], true)}>{t.retry}</Button>}</div>}
      <Link className={s.openField} href={`/app/farm/fields/${field.id}${field.about ? "" : "?tell=1"}`}>{field.about ? own.open : own.tell}<ArrowRight size={17} aria-hidden="true" /></Link>
      <footer><Button icon={Spline} onClick={shape}>{own.reshape}</Button><Button icon={Pencil} onClick={rename}>{edit === null ? t.rename : t.save}</Button><Button icon={Trash2} look="danger" onClick={() => { const back = land.remove(field.id); close(); say(fill(t.gone, { name: field.name }), back); }}>{t.remove}</Button></footer>
    </motion.section>
  );
}
export { middle };
