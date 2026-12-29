"use client";
/** Maps: the ground from above, and a lens that shows what the eye cannot see. */
import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MLMap } from "maplibre-gl";
import { useSearchParams } from "next/navigation";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { closest } from "@/features/atlas/engine/near";
import { PHOTO_LAYERS } from "@/features/atlas/engine/sources";
import { applyDetail, applyTerrain } from "@/features/atlas/engine/overlays";
import { useAtlasMap } from "@/features/atlas/engine/useAtlasMap";
import { LocationPuck } from "@/features/atlas/location/puck";
import { useLiveLocation, type LocateError } from "@/features/atlas/location/useLiveLocation";
import { dayIN, useNow } from "@/grain/app/now";
import { catalog, useDemo } from "@/grain/app/data";
import { localJson } from "@/lib/api/client";
import { usePageControl } from "@/lib/assistant/store";
import { useMapControl } from "@/lib/maps/mapControlStore";
import { fieldMeant, orderOf, orderOfPage, type MapOrder } from "@/lib/maps/orders";
import type { SearchPlaceResult } from "@/lib/maps/types";
import { useI18n } from "@/lib/i18n";
import { AP_DISTRICTS } from "@/lib/maps/apRegistry";
import { inSouth } from "@/lib/maps/latest";
import { landArea, measureDistanceMeters } from "@/lib/maps/geometry";
import { hasWebGL } from "@/lib/maps/webgl";
import { MapPinned, SquarePen } from "lucide-react";
import { Button, Lined, say } from "../kit";
import { FieldCard, Marking, useArea, useCorners, useOutlines, type Drawing } from "./Mark";
import { boxOf, readLand, useLand, withCorner, within } from "./land";
import { Glass, Pill } from "../ui";
import { fill } from "../words";
import type { Pass } from "@/lib/maps/latest";
import { inFull, useFacts, useTaken, type Point } from "./data";
import { Find, type Goal } from "./Find";
import { GlassMap, isDrawn, LATEST_FROM, RELIEF, VIEWS, type Loads, type View } from "./glass";
import { cropAt, forget, passAt, sharesIn, waterAt, type Share } from "./ground";
import { Sign } from "./icons";
import { Lens } from "./lens";
import { Spot } from "./Spot";
import { useWorld } from "./world";
import s from "./maps.module.css";

type Under = keyof ReturnType<typeof useI18n>["d"]["inside"]["maps"]["under"];
interface Reading { is: Under; ink?: string }
const ROAD: Record<string, Under> = { motorway: "highway", trunk: "highway", primary: "main", secondary: "main", tertiary: "main", minor: "village", service: "village", track: "village" };

const media = (q: string) => ({ on: (f: () => void) => { const m = matchMedia(q); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, is: () => matchMedia(q).matches });
const PHONE = media("(max-width: 900px)");
const STILL = media("(prefers-reduced-motion: reduce)");
const never = () => () => {};
const NONE: Point[] = [];
/** the same meaning as the colours in the lens */
const INKS: Record<string, string> = { strong: "#157a4c", growing: "#7fae3f", thin: "#d9820f", bare: "#a8764c", water: "#2f6fde", always: "#1d4da4", often: "#2f6fde", rare: "#8db4ee", dry: "#c9b48a" };

export function Maps() {
  const [tries, setTries] = useState(0);
  return <Land key={tries} onAgain={() => setTries((n) => n + 1)} />;
}

/** Corners can be told apart from here on. */
const MARK_FROM = 13.5;
/** All of Andhra Pradesh, from its districts. */
const STATE = boxOf(AP_DISTRICTS.flatMap(({ bbox: [west, south, east, north] }): Point[] => [[west, south], [east, north]]));

function Land({ onAgain }: { onAgain: () => void }) {
  const { maps: t, land: own } = useI18n().d.inside;
  const now = useNow().getTime();
  const phone = useSyncExternalStore(PHONE.on, PHONE.is, () => false);
  const still = useSyncExternalStore(STILL.on, STILL.is, () => false);
  const canDraw = useSyncExternalStore(never, hasWebGL, () => true);
  const mounted = useSyncExternalStore(never, () => true, () => false);

  const frame = useRef<HTMLElement>(null);
  const base = useRef<HTMLDivElement>(null);
  const glassBox = useRef<HTMLDivElement>(null);
  const viewBox = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLDivElement>(null);
  const old = useRef<HTMLCanvasElement>(null);
  const rim = useRef<HTMLButtonElement>(null);
  const tag = useRef<HTMLParagraphElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const fieldCard = useRef<HTMLElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const lens = useRef<Lens | null>(null);
  const glass = useRef<GlassMap | null>(null);

  const [view, setView] = useState<View>("photo");
  const [whole, setWhole] = useState(false);
  const [lensReady, setLensReady] = useState(false);
  /** how much of the frame the strip takes; it grows with its words */
  const [over, setOver] = useState(0);
  const [tilted, setTilted] = useState(false);
  const [spot, setSpot] = useState<Point | null>(null);
  /** the corners of the field being marked; null when nobody is marking */
  const [ring, setRing] = useState<Point[] | null>(null);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  /** the shape before each change, for Undo: a moved corner goes back to where it was */
  const [past, setPast] = useState<Point[][]>([]);
  const [field, setField] = useState<string | null>(null);
  const fields = useLand();
  const area = useArea();
  const [load, setLoad] = useState<Loads>({ latest: "wait", crops: "wait", water: "wait" });
  const [reading, setReading] = useState<Reading>({ is: "wait" });
  /** what the whole circle of the lens holds, and how much land that is */
  const [under, setUnder] = useState<{ acres: number; parts: Share[] } | null>(null);
  const [clash, setClash] = useState(false);
  const [slow, setSlow] = useState(false);
  /** not one piece of the photograph came through */
  const [blind, setBlind] = useState(false);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const { load: loadFacts, facts } = useFacts(now);
  const me = useLiveLocation();

  /* The ground: the engine's own map, quieter, and opened on the farmer's field when there is one. */
  const open = useCallback((at: Point) => { setField(null); setSpot(at); loadFacts(at); }, [loadFacts]);
  const tap = useRef<(at: Point) => void>(open);
  const redraw = (next: Point[]) => { if (ring) setPast([...past, ring]); setRing(next); };
  const missed = useRef(0);
  const seen = useRef(false);
  const { mapRef, map, ml, failed, move } = useAtlasMap(base, mounted && canDraw, "satellite", {
    onClick: (e) => tap.current([e.lngLat.lng, e.lngLat.lat]),
    onUserGesture: me.release,
    onTileError: (id) => { if (id === "imagery" && !seen.current && ++missed.current > 3) setBlind(true); },
    terrain: () => ({ on: tilted, exaggeration: RELIEF }),
  });
  useEffect(() => { tap.current = (at) => { if (ring) {
    // a tap on a corner, or the second half of a double tap, is not one more corner
    const m = mapRef.current, p = m?.project(at);
    me.release(); // the ground stays under the finger: it no longer follows the phone
    // from far away a finger covers a whole village: the first taps come closer
    if (m && m.getZoom() < MARK_FROM && !drawing?.again) { m.easeTo({ center: at, zoom: Math.min(16.6, m.getZoom() + 3), duration: still ? 0 : 900, essential: true }); return; }
    if (m && p && ring.some((c) => { const q = m.project(c); return Math.hypot(p.x - q.x, p.y - q.y) < 14; })) return;
    redraw(drawing?.again && ring.length > 2 ? withCorner(ring, at) : [...ring, at]); return; } const own = fields.find((f) => within(f.ring, at)); if (own) { setSpot(null); setField(own.id); } else open(at); }; });
  useEffect(() => {
    if (!mounted || !canDraw) return;
    let raf = 0;
    const first = () => {
      const m = mapRef.current;
      if (!m) { raf = requestAnimationFrame(first); return; }
      // until the phone says where it is, or when it may not: the farmer's own field, else the whole state
      const own = readLand()[0];
      // the field lies in the free ground above the strip, where the lens is
      const { clientWidth: w, clientHeight: h } = m.getContainer(), small = w < 700;
      m.fitBounds(own ? boxOf(own.ring) : STATE, { padding: own ? { top: h * 0.14, bottom: h * (small ? 0.4 : 0.26), left: w * 0.12, right: w * (small ? 0.12 : 0.08) } : 24, maxZoom: 16.4, duration: 0 });
      m.once("style.load", () => quiet(m));
      closest(m);
      m.on("sourcedata", (e) => { if (e.sourceId === "imagery" && e.tile?.state === "loaded") { seen.current = true; setBlind(false); } });
    };
    first();
    const wait = setTimeout(() => setSlow(true), 20_000);
    return () => { cancelAnimationFrame(raf); clearTimeout(wait); };
  }, [mounted, canDraw, mapRef, still]);

  /* 3D is Google's world, drawn under this map. Google allows nobody to trace on its pictures, so a field is marked on the photograph. */
  const world = useWorld(map, tilted && !ring, still);
  /** the world is sharper than the photograph: the lens would only show less, so it steps aside until another picture is chosen */
  const bare = world.here && view === "photo";
  const day = dayIN(now);
  const [photoPoint, setPhotoPoint] = useState<Point | null>(null);
  /** which day the latest picture was taken, under the lens or in the middle of the whole map */
  const [pass, setPass] = useState<Pass | null | undefined>(undefined);
  const far = view === "latest" && move.zoom < LATEST_FROM, outside = isDrawn(view) && (whole ? !inSouth(...move.center) : reading.is === "outside");
  const [when, what, note] = useTaken(view, whole ? move.center : photoPoint ?? move.center, move.zoom, day, pass, outside ? "outside" : far ? "far" : load.latest === "failed" ? "failed" : "", t.taken);

  /* What lies under the middle of the lens. Read from the map itself, at most ten times a second. */
  const latest = useRef({ view, load, day: "", whole });
  useEffect(() => { latest.current = { view, load, day, whole }; });
  const look = useCallback(() => {
    const l = lens.current;
    const g = glass.current;
    const m = mapRef.current;
    if (!l || !g || !m) return;
    const { view, load, day } = latest.current;
    const at = m.unproject([l.x, l.y]);
    if (view === "photo" && !latest.current.whole) {
      const lng = Number(at.lng.toFixed(4)), lat = Number(at.lat.toFixed(4));
      setPhotoPoint((p) => p?.[0] === lng && p[1] === lat ? p : [lng, lat]);
    }
    if (view === "latest") {
      const c = latest.current.whole ? m.getCenter() : at, next = passAt(c.lng, c.lat, day);
      if (next !== undefined) g.came("latest");
      setPass((p) => (p?.day === next?.day && p?.cloudPct === next?.cloudPct && p?.cloudy === next?.cloudy && (p === null) === (next === null) ? p : next));
    }
    const read = (): Reading => {
      if (isDrawn(view) && !inSouth(at.lng, at.lat)) return { is: "outside" };
      if (view === "latest" && m.getZoom() < LATEST_FROM) return { is: "far" };
      if (view === "latest") { const p = passAt(at.lng, at.lat, day); return { is: p === null ? "none" : p && g.on === "latest" ? "latest" : load.latest === "failed" ? "failed" : "wait" }; }
      if (view === "photo") return { is: "photo" };
      if (view === "roads") return g.on === "roads" ? { is: ROAD[g.lineAt(l.x, l.y, "road") ?? ""] ?? "noroad" } : { is: "wait" };
      const found = view === "crops" ? cropAt(at.lng, at.lat, day) : waterAt(at.lng, at.lat);
      if (found) g.came(view);
      else if (load[view] === "failed") return { is: "failed" };
      // the words never run ahead of the picture
      if (!found || g.on !== view) return { is: "wait" };
      const line = view === "water" ? g.lineAt(l.x, l.y, "canal") : undefined;
      return line ? { is: line === "river" ? "river" : line === "canal" ? "canal" : "waterway", ink: "#3aa8ff" } : found;
    };
    const next = read();
    setReading((r) => (r.is === next.is && r.ink === next.ink ? r : next));
    if ((view === "crops" || view === "water") && g.on === view && !latest.current.whole && inSouth(at.lng, at.lat)) {
      const ring: Point[] = Array.from({ length: 48 }, (_, i) => {
        const angle = 2 * Math.PI * i / 48;
        return m.unproject([l.x + l.seen * Math.cos(angle), l.y + l.seen * Math.sin(angle)]).toArray();
      });
      const parts = sharesIn(view, ring, day);
      ring.push(ring[0]!);
      const acres = landArea(ring) / 4046.8564224;
      setUnder(parts ? { acres, parts } : null);
    } else setUnder(null);
  }, [mapRef]);
  const due = useRef(0);
  const lookSoon = useCallback(() => { if (!due.current) due.current = window.setTimeout(() => { due.current = 0; look(); }, 90); }, [look]);
  useEffect(() => () => { clearTimeout(due.current); due.current = 0; }, []);
  useEffect(() => { lookSoon(); }, [view, load, day, move, lookSoon]);

  /* The lens and the map inside it. */
  useEffect(() => {
    if (!map || !ml || !day || glass.current) return;
    const g = new GlassMap(ml, map, live.current!, old.current!, {
      still,
      date: day,
      onLoad: (id, is) => setLoad((x) => ({ ...x, [id]: is })),
      onReady: () => { lens.current?.arrive(); setLensReady(true); },
    });
    glass.current = g;
    g.m.on("idle", lookSoon);
    map.on("move", lookSoon);
    applyDetail(map);
  }, [map, ml, day, still, lookSoon]);
  useEffect(() => { if (day) glass.current?.setDate(day); }, [day]);
  useEffect(() => { if (lensReady) glass.current?.choose(view); }, [view, lensReady]);
  useEffect(() => { glass.current?.sleep(bare); }, [bare, lensReady]);
  useEffect(() => () => { glass.current?.remove(); glass.current = null; forget(); }, [map]);

  useEffect(() => {
    const l = new Lens({ glass: glassBox.current!, view: viewBox.current!, rim: rim.current!, tag: tag.current! }, still, lookSoon);
    lens.current = l;
    const f = frame.current!;
    let first = true;
    const fit = () => {
      const w = f.clientWidth;
      const h = f.clientHeight;
      const small = w < 700;
      l.measure(w, h, Math.round(small ? Math.min(w * 0.58, h * 0.36) : Math.min(340, h * 0.44, w * 0.32)));
      // it arrives from a little to the left, which shows that it moves
      if (first) { first = false; l.place(w * (small ? 0.5 : 0.52), h * 0.42); }
    };
    fit();
    const eye = new ResizeObserver(fit);
    eye.observe(f);
    // the strip grows with its words; the buttons and the credit always stand clear of it
    const clear = new ResizeObserver(() => { const x = strip.current; if (!x) return; const px = f.clientHeight - x.offsetTop; f.style.setProperty("--over", `${px}px`); setOver(px); });
    clear.observe(f);
    if (strip.current) clear.observe(strip.current);
    return () => { eye.disconnect(); clear.disconnect(); l.stop(); lens.current = null; };
  }, [still, lookSoon]);
  // room for the strip, and for the card while it is open: the lens steps aside, and the buttons too if they would be covered
  useEffect(() => {
    const l = lens.current;
    const f = frame.current;
    if (!l || !f) return;
    const below = f.clientHeight - (strip.current?.offsetTop ?? f.clientHeight) + (phone ? 88 : 58);
    // the bar and the search lie there; on a phone lying on its side the lens stands beside them
    const low = f.clientHeight < 420, above = low ? 8 : phone ? 76 : 78;
    const c = field ? fieldCard.current : card.current;
    const beside = (!!spot || !!field) && !phone;
    const fit = () => {
      const hit = beside && !!c && c.offsetTop + c.offsetHeight + 12 > (rail.current?.offsetTop ?? Infinity);
      setClash(hit);
      l.setRoom({ top: above, left: low ? 370 : phone ? 12 : 318, right: beside ? (hit ? 452 : 392) : phone ? 12 : 84, bottom: phone && (spot || field) ? (c?.offsetHeight ?? 320) + 107 : below });
    };
    fit();
    if (!c) return;
    // the card grows while its answers arrive
    const eye = new ResizeObserver(fit);
    eye.observe(c);
    return () => eye.disconnect();
  }, [spot, field, phone, map, facts, over]);

  /* Views. Inside the lens the new one opens from the middle; over the whole map it opens from the strip. */
  // until its picture is here, or when it never came, the lens simply shows the photograph
  const wanted = far ? "photo" : isDrawn(view) && load[view] !== "ready" ? (load[view] === "failed" ? "photo" : null) : view;
  useEffect(() => {
    const l = lens.current;
    const g = glass.current;
    const f = frame.current;
    if (!lensReady || !l || !g || !f || !wanted) return;
    const at = latest.current.whole ? { x: f.clientWidth / 2, y: f.clientHeight - 60, reach: Math.hypot(f.clientWidth / 2, f.clientHeight) + 10 } : { x: l.x, y: l.y, reach: l.seen + 6 };
    void g.show(wanted, at).then(lookSoon);
  }, [wanted, lensReady, lookSoon]);
  const spread = (on: boolean) => { setWhole(on); lens.current?.spread(on); };

  const tilt = (on = !tilted) => {
    if (!map) return;
    map.stop();
    setTilted(on);
    applyTerrain(map, on, RELIEF);
    glass.current?.tilt(on);
    map.easeTo({ pitch: on ? 58 : 0, duration: still ? 0 : 850, essential: true });
  };

  /* Going places. The lens comes along and lies on the place when the camera arrives. */
  const bring = useCallback(() => { const f = frame.current; if (f) lens.current?.aim(f.clientWidth / 2, f.clientHeight / 2); }, []);
  const travel = useCallback((to: Goal) => {
    const m = mapRef.current;
    if (!m) return;
    setSpot(null);
    me.release();
    bring();
    const cam = to.box ? m.cameraForBounds(to.box, { padding: 60, maxZoom: 14.8 }) : null;
    m.flyTo({ center: to.at, zoom: to.zoom ?? Math.max(12.5, cam?.zoom ?? 14.6), duration: still ? 0 : 2400, essential: true });
  }, [mapRef, me, still, bring]);

  // a place tapped where the card will lie moves out from under it
  useEffect(() => {
    const m = mapRef.current;
    const f = frame.current;
    if (!spot || !m || !f) return;
    const p = m.project(spot);
    const free = phone ? { x: f.clientWidth / 2, y: (f.clientHeight - 340) / 2 } : { x: (f.clientWidth - 372) / 2, y: f.clientHeight / 2 };
    const hidden = phone ? p.y > f.clientHeight - 380 : p.x > f.clientWidth - 400;
    if (hidden) m.easeTo({ center: spot, offset: [free.x - f.clientWidth / 2, free.y - f.clientHeight / 2], duration: still ? 0 : 900, essential: true });
  }, [spot, phone, mapRef, still]);

  /* Marks, drawn once on the ground and once in the lens, so the glass enlarges them too. */
  useMark(map, glass, load, spot, s.pin!, ml);
  useWhereIAm({ map, ml, glass, me, label: t.you, still, ready: lensReady, say: (text) => setToast({ text }), words: t.place, onGo: bring });
  useEffect(() => { if (!toast) return; const x = setTimeout(() => setToast(null), 6000); return () => clearTimeout(x); }, [toast]);

  useOutlines(map, glass, lensReady, ring ?? NONE);
  const corner = useCallback((r: Point[]) => setRing(r), []);
  useCorners(map, ml, ring ?? NONE, corner, () => { if (ring) setPast([...past, ring]); });
  // two quick corners are two corners, not a step closer
  const marking = !!ring;
  useEffect(() => { if (!map || !marking) return; map.doubleClickZoom.disable(); return () => { map.doubleClickZoom.enable(); }; }, [map, marking]);
  /** The address asked for this once; it is not asked for again after a reload. */
  const settle = () => { setRing(null); setPast([]); setDrawing(null); if (location.search) history.replaceState(history.state, "", location.pathname); };
  /** The corners of a marked field, ready to be dragged. */
  const reshape = (id: string) => { const f = fields.find((x) => x.id === id); if (!f) return; me.release(); setSpot(null); setField(null); if (whole) spread(false); setDrawing({ id: f.id, name: f.name, again: true }); setPast([]); setRing(f.ring); const cam = mapRef.current?.cameraForBounds(boxOf(f.ring), { padding: { top: phone ? 84 : 110, left: 60, right: 60, bottom: phone ? Math.min(440, (frame.current?.clientHeight ?? 700) * 0.66) : 230 }, maxZoom: 18.2 }); if (cam) mapRef.current?.easeTo({ ...cam, duration: still ? 0 : 1000, essential: true }); };
  const mark = (at?: Point, first?: string) => {
    const f = first ? useDemo.getState().customFields.find((x) => x.id === first) : undefined;
    setDrawing(f ? { id: f.id, name: f.name.en, again: false, about: { crop: f.crop?.en ?? null, variety: f.variety?.en ?? "", planted: f.transplantDate ?? "", water: f.irrigation.en } } : null);
    setSpot(null); setField(null); setPast([]); setRing([]); if (whole) spread(false); const m = mapRef.current;
    if (me.mode !== "locating") me.release();
    // with the whole state in view there is no village to come closer to: where the farmer stands, or else they find it first
    const wide = !!m && m.getZoom() < 11, to = at ?? (wide && me.fix ? [me.fix.lon, me.fix.lat] as Point : undefined);
    if (m && (to || (!wide && m.getZoom() < 15.4))) m.easeTo({ ...(to ? { center: to, offset: [0, phone ? -m.getContainer().clientHeight * 0.18 : 0] } : {}), zoom: Math.max(16.6, m.getZoom()), duration: still ? 0 : 1200, essential: true }); };
  // a corner where the farmer stands: only from a good reading, never from a guess of half a kilometre
  const [asked, setAsked] = useState(false);
  useEffect(() => { if (!asked || !me.error) return; const x = setTimeout(() => setAsked(false), 0); return () => clearTimeout(x); }, [asked, me.error]);
  const stand = () => { setAsked(true); if (me.mode === "off") void me.locate(); };
  useEffect(() => {
    if (!asked || !me.fix || !ring) return;
    const { lon, lat, accuracyM } = me.fix;
    const x = setTimeout(() => { setAsked(false); if (accuracyM > 25) { say(fill(t.field.rough, { n: Math.round(accuracyM) })); return; }
      // pressed twice, or the phone still gives the last good place: that corner is there already
      if (ring.some((c) => measureDistanceMeters([c, [lon, lat]]) < 2)) { say(t.field.twice); return; }
      setPast((p) => [...p, ring]); setRing([...ring, [lon, lat]]); mapRef.current?.easeTo({ center: [lon, lat], zoom: 17.5, duration: still ? 0 : 900 }); }, 0);
    return () => clearTimeout(x);
  }, [asked, me.fix, ring, t, mapRef, still]);
  const go = (id: string) => { const f = fields.find((x) => x.id === id); if (!f) return; me.release(); setSpot(null); setField(id); const cam = mapRef.current?.cameraForBounds(boxOf(f.ring), { padding: phone ? 70 : 170, maxZoom: 17.5 }); if (cam) mapRef.current?.flyTo({ ...cam, offset: phone ? [0, -190] : [-120, 0], duration: still ? 0 : 1800, essential: true }); bring(); };
  const shown = fields.find((f) => f.id === field);

  /* What is asked in the chat or on a call happens on this map, and what cannot is said here too. */
  const obey = async (o: MapOrder) => {
    if (o.not.length) setToast({ text: fill(t.orders.not, { what: [...new Set(o.not)].join(", ") }) });
    if (o.view) setView(o.view);
    // the flight to a place would undo the tilt: lean once the camera has arrived
    if (o.tilt !== undefined && o.tilt !== tilted) setTimeout(() => tilt(o.tilt), (o.at || o.place || o.field) && !still ? 3200 : 0);
    if (o.at) travel({ at: [o.at[0], o.at[1]], zoom: o.at[2] });
    if (o.field) { const own = fieldMeant(fields, o.field); if (own) go(own.id); else setToast({ text: fields.length ? fill(t.orders.noField, { name: o.field }) : t.orders.noFields }); }
    if (o.me) void me.locate();
    if (o.mark) mark();
    if (!o.place) return;
    const r = await localJson<{ results: SearchPlaceResult[] }>(`/api/maps/search?q=${encodeURIComponent(o.place)}&suggest=1&lat=${move.center[1].toFixed(3)}&lon=${move.center[0].toFixed(3)}`).catch(() => null), hit = r?.data?.results?.[0];
    if (hit) travel({ at: hit.center, box: hit.bbox }); else setToast({ text: r?.ok ? fill(t.noMatch, { q: o.place }) : t.findFail });
  };
  const nameOfField = (id: string) => (fields.some((f) => f.id === id) ? id : catalog.FIELDS.find((f) => f.id === id)?.name.en);
  const begins = useRef({ mark, reshape, nameOfField });
  useEffect(() => { begins.current = { mark, reshape, nameOfField }; });
  const does = useRef(obey);
  useEffect(() => { does.current = obey; });
  const orders = useMapControl((x) => x.pendingCommands), took = useMapControl((x) => x.shiftCommand);
  useEffect(() => { const next = orders[0]; if (!map || !next) return; const x = setTimeout(() => { took(next.id); void does.current(orderOf(next)); }, 0); return () => clearTimeout(x); }, [map, orders, took]);
  const [wish, setWish] = useState<Record<string, unknown> | null>(null);
  usePageControl("maps", (p) => setWish(p));
  useEffect(() => { if (!map || !wish) return; const x = setTimeout(() => { setWish(null); void does.current(orderOfPage(wish, begins.current.nameOfField)); }, 0); return () => clearTimeout(x); }, [map, wish]);
  const address = useSearchParams().toString();
  useEffect(() => { if (!map || !address) return; const q = new URLSearchParams(address), again = q.get("reshape") && q.get("selected"), first = q.get("mark"), x = setTimeout(() => { if (again) begins.current.reshape(again); else if (first) begins.current.mark(undefined, first); else void does.current(orderOfPage(Object.fromEntries(q), begins.current.nameOfField)); }, 0); return () => clearTimeout(x); }, [map, address]);
  // "is there groundwater here" needs a here: the place to about a kilometre, and nothing of the farmer's own fields
  const tellPlace = useMapControl((x) => x.setTelemetry);
  useEffect(() => { tellPlace({ center: [Math.round(move.center[0] * 100) / 100, Math.round(move.center[1] * 100) / 100], zoom: Math.round(move.zoom), baseStyle: view === "roads" ? "standard" : "satellite", activeLayers: view === "latest" ? ["sat_true_colour"] : view === "crops" ? ["sat_ndvi"] : view === "water" ? ["surface_water"] : [], selectedField: null }); }, [move, view, tellPlace]);


  /* The hand on the lens: drag to move it, tap to read the ground under the finger, two fingers to come closer. */
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ apart: number; zoom: number; around: [number, number] } | null>(null);
  const grip = useRef<{ dx: number; dy: number; x: number; y: number; moved: boolean } | null>(null);
  const inFrame = (e: React.PointerEvent) => { const r = frame.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const hold = {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      const m = mapRef.current;
      if (e.button || !lens.current || !m || fingers.current.size > 1) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = inFrame(e);
      const [other] = fingers.current.values();
      fingers.current.set(e.pointerId, p);
      if (other) {
        if (grip.current?.moved) lens.current.drop();
        grip.current = null;
        const mid = m.unproject([(p.x + other.x) / 2, (p.y + other.y) / 2]);
        pinch.current = { apart: Math.max(20, Math.hypot(p.x - other.x, p.y - other.y)), zoom: m.getZoom(), around: [mid.lng, mid.lat] };
        return;
      }
      grip.current = { dx: p.x - lens.current.x, dy: p.y - lens.current.y, x: p.x, y: p.y, moved: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const g = grip.current;
      const l = lens.current;
      if (!fingers.current.has(e.pointerId)) return;
      const p = inFrame(e);
      fingers.current.set(e.pointerId, p);
      const two = pinch.current;
      if (two) {
        const [a, b] = [...fingers.current.values()];
        if (a && b) mapRef.current?.easeTo({ zoom: two.zoom + Math.log2(Math.hypot(a.x - b.x, a.y - b.y) / two.apart), around: two.around, duration: 0 });
        return;
      }
      if (!g || !l) return;
      if (!g.moved && Math.hypot(p.x - g.x, p.y - g.y) < 5) return;
      if (!g.moved) { g.moved = true; l.hold(); }
      l.aim(p.x - g.dx, p.y - g.dy, true);
    },
    onPointerUp: (e: React.PointerEvent) => {
      const g = grip.current;
      const l = lens.current;
      fingers.current.delete(e.pointerId);
      if (!fingers.current.size) pinch.current = null;
      grip.current = null;
      if (!g || !l) return;
      if (g.moved) { l.drop(); return; }
      const p = inFrame(e);
      const under = l.through(p.x, p.y);
      const at = mapRef.current?.unproject([under.x, under.y]);
      if (at) tap.current([at.lng, at.lat]);
    },
    onPointerCancel: () => { fingers.current.clear(); pinch.current = null; grip.current = null; lens.current?.drop(); },
    onKeyDown: (e: React.KeyboardEvent) => {
      const step = e.shiftKey ? 12 : 48;
      const go: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const d = go[e.key];
      if (d) { e.preventDefault(); lens.current?.nudge(...d); }
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); const at = lens.current && mapRef.current?.unproject([lens.current.x, lens.current.y]); if (at) tap.current([at.lng, at.lat]); }
    },
  };
  // the wheel over the lens belongs to the ground
  useEffect(() => {
    const el = rim.current;
    if (!el || !map) return;
    const pass = (e: WheelEvent) => { e.preventDefault(); map.getCanvas().dispatchEvent(new WheelEvent("wheel", e)); };
    el.addEventListener("wheel", pass, { passive: false });
    return () => el.removeEventListener("wheel", pass);
  }, [map]);

  const each = [0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100, 250, 500].find((u) => (under?.acres ?? 0) / u <= 34) ?? 1000;
  const broken = !canDraw || failed || blind || (slow && !map);
  const pale = view === "roads";
  return (
    <div className={s.page}>
      <h1 className="sr">{t.page}</h1>
      <section ref={frame} className={s.frame} data-here={!!map || undefined} data-pale={pale || undefined} data-bare={bare || undefined} data-clash={clash || undefined} data-sheet={((!!spot || !!shown) && phone) || undefined} data-marking={!!ring || undefined} aria-label={t.frame}>
        <div ref={base} className={s.ground} />
        <div className={s.shade} />

        <div ref={glassBox} className={s.glass}>
          <div ref={viewBox} className={s.view}><canvas ref={old} className={s.old} /><div ref={live} className={s.live} /></div>
        </div>
        <button ref={rim} type="button" className={s.rim} aria-label={t.lens} disabled={whole || broken || bare} {...hold}><i /></button>
        <p ref={tag} className={s.tag} role="status">{reading.ink && <i style={{ background: reading.ink }} />}{reading.is === "latest" && pass && !whole ? inFull(pass.day) : t.under[reading.is]}</p>

        {!broken && (
          <>
            <Find near={move.center} own={fields.map((f) => ({ id: f.id, name: f.name, note: area(f.acres) }))} onOwn={go} onGo={travel} onMe={me.locate} />
            {!ring && <div className={s.own}>{fields.slice(-3).map((f) => <button key={f.id} type="button" className={s.chip} aria-pressed={f.id === field} onClick={() => go(f.id)}><MapPinned size={17} aria-hidden="true" /><span><strong>{f.name}</strong><small>{area(f.acres)}</small></span></button>)}<Button look="main" icon={SquarePen} aria-label={t.field.mark} onClick={() => mark()}>{t.field.mark}</Button></div>}
            <div ref={rail} className={s.rail}>
              <Glass className={s.round} aria-label={t.me} aria-pressed={me.mode !== "off"} data-on={me.mode === "follow" || me.mode === "compass" || undefined} onClick={() => void me.cycle()}><Sign name="me" /></Glass>
              <Glass className={s.round} aria-label={tilted ? t.flatLabel : t.tiltLabel} aria-pressed={tilted} data-on={tilted || undefined} disabled={!map} onClick={() => tilt()}>{tilted ? "2D" : t.tilt}</Glass>
              <div className={s.zoom}>
                <button type="button" aria-label={t.zoomIn} onClick={() => map?.easeTo({ zoom: map.getZoom() + 1, duration: still ? 0 : 420 })}><Sign name="plus" /></button>
                <button type="button" aria-label={t.zoomOut} onClick={() => map?.easeTo({ zoom: map.getZoom() - 1, duration: still ? 0 : 420 })}><Sign name="minus" /></button>
              </div>
            </div>
            <p className={s.credit} data-world={world.here || undefined}>{world.here && <Whose names={fill(t.world.by, { names: world.credit })} />}{view === "roads" || bare ? null : <>{world.here && `${t.world.lens} `}© Esri, Vantor{(view === "latest" || view === "crops") && ", Copernicus"}{view === "water" && ", EC JRC"}</>}{(view === "roads" || view === "water") && <>{view === "water" && " "}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></>}</p>
            <div ref={strip} className={s.strip}>
              <div className={s.taken}><small className={s.position} role="status">
                {me.fix ? fill(t.positionAccuracy, { n: me.fix.accuracyM }) : me.error ? t.place[me.error] : t.locating}
              </small><strong>{bare ? t.world.name : when || "\u00a0"}</strong><span>{bare ? t.world.day : what}</span>{(world.coming || (note && !bare)) && <small className={s.why}>{world.coming ? t.world.coming : note}</small>}
                {(view === "crops" || view === "water") && load[view] === "ready" && !outside &&
                  <small className={s.legend} data-view={view}>
                    {view === "crops" ? t.lowGreen : t.rareWater}<i aria-hidden="true" />
                    {view === "crops" ? t.highGreen : t.frequentWater}
                  </small>}
              </div>
              <fieldset className={s.views}>
                <legend className="sr">{t.views}</legend>
                {VIEWS.map((v) => <label key={v} data-on={v === view || undefined}>{v === view && <motion.span layoutId="view" className={s.thumb} transition={{ type: "spring", stiffness: 420, damping: 34 }} />}<input type="radio" name="view" value={v} checked={v === view} onChange={() => setView(v)} /><span>{t.view[v]}</span></label>)}
              </fieldset>
              {!bare && <Glass className={s.whole} aria-pressed={whole} onClick={() => spread(!whole)}>{whole ? t.back : t.whole}</Glass>}
            </div>
          </>
        )}
        <AnimatePresence>{under && !whole && !broken && !ring && !shown && (view === "crops" || view === "water") && load[view] === "ready" && (
          <motion.aside key="under" className={s.under} aria-label={t.inLens} initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24, transition: { duration: 0.18 } }} transition={{ type: "spring", stiffness: 160, damping: 24 }}>
            <p>{t.inLens}</p>
            <h2 className="loud"><NumberFlow value={under.acres < 10 ? Math.round(under.acres * 10) / 10 : Math.round(under.acres)} /><small>{t.acres}</small></h2>
            <ul>{under.parts.filter((x) => x.part >= 0.015).sort((a, b) => b.part - a.part).slice(0, 5).map((x) => <li key={x.is}><p><span>{t.under[x.is]}</span><b><NumberFlow value={Math.round(x.part * 100)} suffix="%" /></b></p><Lined n={Math.max(4, under.acres / each)} fills={[{ from: 0, to: (under.acres * x.part) / each, tone: INKS[x.is] ?? "#8d9994" }]} /></li>)}</ul>
            <small>{fill(t.eachAcre, { n: each < 1 ? area(each) : fill(each === 1 ? t.field.acre : t.field.acres, { n: each }) })}</small>
          </motion.aside>
        )}</AnimatePresence>
        <AnimatePresence>{spot && !broken && <Spot key="spot" box={card} at={spot} facts={facts} phone={phone} onMark={() => mark(spot)} onClose={() => { setSpot(null); rim.current?.focus({ preventScroll: true }); }} />}</AnimatePresence>
        <AnimatePresence>{ring && !broken && <Marking key={drawing?.id ?? "mark"} old={drawing} ring={ring} far={!drawing?.again && move.zoom < MARK_FROM} undo={past.length ? () => { setRing(past.at(-1)!); setPast(past.slice(0, -1)); } : undefined} clear={() => redraw([])} stand={stand} close={settle} done={(l, undo) => { settle(); setField(l.id); const cam = mapRef.current?.cameraForBounds(boxOf(l.ring), { padding: phone ? 70 : 170, maxZoom: 17.5 }); if (cam) mapRef.current?.easeTo({ ...cam, offset: phone ? [0, -190] : [-120, 0], duration: still ? 0 : 1100 }); lens.current?.aim((frame.current?.clientWidth ?? 0) * (phone ? 0.5 : 0.46), (frame.current?.clientHeight ?? 0) * (phone ? 0.24 : 0.45)); say(undo ? fill(own.shapeSaved, { area: area(l.acres) }) : fill(t.field.saved, { name: l.name, area: area(l.acres) }), undo); }} />}{shown && !ring && !broken && <FieldCard key={shown.id} box={fieldCard} field={shown} shape={() => reshape(shown.id)} close={() => setField(null)} />}</AnimatePresence>
        <AnimatePresence>{toast && <motion.div key={toast.text} className={s.toast} role="status" initial={{ opacity: 0, y: -14, x: "-50%" }} animate={{ opacity: 1, y: 0, x: "-50%" }} exit={{ opacity: 0, y: -10, x: "-50%" }}>{toast.text}{toast.undo && <button type="button" onClick={toast.undo}>{t.undo}</button>}</motion.div>}</AnimatePresence>
        {broken && <div className={s.sorry} role="alert"><h2>{canDraw ? t.failed : t.noWebgl}</h2><p>{canDraw ? t.failedNote : t.noWebglNote}</p><Pill quiet onClick={onAgain}>{t.again}</Pill></div>}
        {!map && !broken && <p className="sr" role="status">{t.loading}</p>}
      </section>
    </div>
  );
}

/** Google and Cesium ask for their marks and the names of the picture's owners wherever the 3D world is seen. */
function Whose({ names }: { names: string }) {
  /* eslint-disable @next/next/no-img-element -- two tiny marks, shown as they were given */
  return <><img src="/maps/google.png" alt="Google Maps" width={98} height={18} /><img src="/maps/cesium-ion.png" alt="Cesium ion" width={138} height={28} /><span>{names}</span></>;
}

/** The ground is the background here: no names, no roads, colours held back so that white reads on it. */
function quiet(m: MLMap) {
  for (const l of m.getStyle().layers) if (l.id.startsWith("sat-road") || l.id.startsWith("label-")) m.removeLayer(l.id);
  for (const id of PHOTO_LAYERS) {
    m.setPaintProperty(id, "raster-saturation", -0.12);
    m.setPaintProperty(id, "raster-brightness-max", 0.94);
    m.setPaintProperty(id, "raster-brightness-min", 0.05);
  }
}

type Glassy = React.RefObject<GlassMap | null>;
function useMark(map: MLMap | null, glass: Glassy, ready: unknown, at: Point | null, look: string, ml: typeof import("maplibre-gl") | null) {
  const key = at?.join();
  useEffect(() => {
    if (!map || !ml || !at) return;
    const marks = [map, glass.current?.m].filter((m) => !!m).map((m) => {
      const el = document.createElement("div");
      el.className = look;
      el.append(document.createElement("i"));
      return new ml.Marker({ element: el }).setLngLat(at).addTo(m);
    });
    return () => marks.forEach((m) => m.remove());
    // the point is compared by value; `ready` draws the mark in the lens once the lens exists
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, ml, key, look, ready]);
}

/** The blue dot on both maps, following on request, and a plain sentence when the device will not tell. */
function useWhereIAm({ map, ml, glass, me, label, still, ready, say, words, onGo }: { map: MLMap | null; ml: typeof import("maplibre-gl") | null; glass: Glassy; me: ReturnType<typeof useLiveLocation>; label: string; still: boolean; ready: unknown; say: (text: string) => void; words: Record<LocateError | "rough", string>; onGo: () => void }) {
  const dots = useRef<LocationPuck[]>([]);
  const gone = useRef(false);
  const heading = me.compass ?? me.fix?.heading ?? null;
  useEffect(() => {
    if (!map || !ml) return;
    if (!me.fix) {
      dots.current.forEach((dot) => dot.update(null, null, { stale: false, animate: false }));
      dots.current = [];
      return;
    }
    if (!dots.current.length) dots.current.push(new LocationPuck(map, ml, label));
    if (dots.current.length < 2 && glass.current?.m.getLayer("crops")) dots.current.push(new LocationPuck(glass.current.m, ml, label));
    dots.current.forEach((d) => d.update(me.fix, heading, { stale: false, animate: !still }));
  }, [map, ml, glass, me.fix, heading, label, still, ready]);
  useEffect(() => () => { dots.current.forEach((d) => d.remove()); dots.current = []; }, [map]);

  const talk = useRef({ say, words, onGo });
  useEffect(() => { talk.current = { say, words, onGo }; });
  useEffect(() => { if (me.error) talk.current.say(talk.current.words[me.error]); }, [me.error]);
  useEffect(() => {
    if (me.mode === "off" || me.mode === "shown") gone.current = false;
    if (!map || !me.fix || (me.mode !== "follow" && me.mode !== "compass")) return;
    const { lon, lat, quality, accuracyM } = me.fix;
    const radiusPx = Math.max(32, Math.min(map.getContainer().clientWidth, map.getContainer().clientHeight) / 4);
    const zoom = Math.max(map.getMinZoom(), Math.min(16.4, Math.log2(78271.52 * Math.cos(lat * Math.PI / 180) * radiusPx / accuracyM)));
    if (gone.current) {
      map.easeTo({ center: [lon, lat], zoom, duration: still ? 0 : 650 });
      return;
    }
    gone.current = true;
    if (quality === "approximate") talk.current.say(fill(talk.current.words.rough, { km: Number((accuracyM / 1000).toFixed(1)) }));
    map.jumpTo({ center: [lon, lat], zoom });
    talk.current.onGo();
  }, [map, me.fix, me.mode, still]);
  useEffect(() => { if (map && me.mode === "compass" && me.compass !== null) map.easeTo({ bearing: me.compass, duration: 180, easing: (x) => x }); }, [map, me.mode, me.compass]);
}
