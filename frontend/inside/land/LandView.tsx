"use client";
/**
 * The farmer's marked fields as pieces of real ground on the page. Each field is cut from the satellite photograph along its own outline;
 * neighbours lie as they lie, far fields stand beside each other with their own place name, weather and scale bar.
 * Point at a field and it comes forward; press it and it is picked; `focus` lets one field fill the room.
 */
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { near, useWeather } from "@/grain/app/data";
import { useNow, useToday } from "@/grain/app/now";
import { localJson } from "@/lib/api/client";
import type { ImageryInfo } from "@/app/api/maps/imagery/route";
import { useI18n } from "@/lib/i18n";
import { wetness } from "../desk/wet";
import { isStill } from "../help/Comfort";
import { Tabs } from "../desk/parts";
import type { Land } from "../maps/land";
import { dayTag, fill, istMs, shortDay } from "../words";
import { alone, boxOf, pack, piecesOf, placeSigns, scaleBar, type Box, type Piece, type SignAt } from "./cut";
import { Cuts, type Where } from "./engine";
import { usePlaces } from "./own";
import type { Layer } from "./photo";
import { clearOnes, useLooks } from "./seen";
import s from "./land.module.css";

export interface Sign { id: string; name: string; fact: string; tone: "good" | "warn" | "info" | "plain" }
interface Props {
  lands: Land[];
  signs?: Sign[];
  picked?: string | null;
  focus?: string | null;
  pick?: (id: string | null) => void;
  room: (w: number, h: number, tall: boolean) => Box;
  tags?: boolean;
  note?: string;
  children?: React.ReactNode;
}
interface Laid { w: number; tall: boolean; signs: SignAt[]; tags: { id: string; x: number; y: number; w: number; m: number; px: number; land: string }[] }
const still = () => typeof matchMedia !== "undefined" && isStill();
const month = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const never = () => () => {};

export function LandView({ lands, signs = [], picked = null, focus = null, pick, room, tags = true, note, children }: Props) {
  const t = useI18n().d.inside.land;
  const looks = useLooks(lands);
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), cuts = useRef<Cuts | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [near2, setNear] = useState<string | null>(null);
  const [layer, setLayer] = useState<Layer>("photo");
  const [state, setState] = useState<{ failed: boolean; waiting: boolean }>({ failed: false, waiting: true });
  const calm = useSyncExternalStore(never, still, () => false);
  const outlines = lands.map((l) => `${l.id}:${l.ring.join()}`).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- names and notes of a field do not change how it is cut
  const pieces = useMemo(() => piecesOf(lands), [outlines]);
  const days = useMemo(() => Object.fromEntries(lands.map((l) => [l.id, clearOnes(looks[l.id]?.passes ?? []).at(-1)?.date ?? null])), [lands, looks]);
  const hot = near2 ?? (focus ? null : picked);

  useEffect(() => {
    const c = new Cuts(canvas.current!, still(), (failed, waiting) => setState((x) => (x.failed === !!failed.length && x.waiting === waiting ? x : { failed: !!failed.length, waiting })));
    cuts.current = c;
    const eye = new ResizeObserver(([e]) => { const { width: w, height: h } = e!.contentRect; if (w && h) setSize((o) => (o && Math.abs(o.w - w) < 1 && Math.abs(o.h - h) < 1 ? o : { w, h })); });
    eye.observe(box.current!);
    return () => { eye.disconnect(); c.stop(); cuts.current = null; };
  }, []);

  const words = signs.map((x) => `${x.id}${x.name}${x.fact}`).join();
  const plan = useMemo(() => (size ? lay(pieces, size, room(size.w, size.h, size.w < 620), signs, focus, tags) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `room` is a rule of the page and never changes; the words stand for the signs
    [pieces, size, focus, words, tags]);
  const before = useRef<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    if (!plan || !size || !cuts.current) return;
    const resized = before.current !== size;
    if (resized) cuts.current.size(size.w, size.h);
    cuts.current.place(pieces, plan.at, resized, focus ? (n) => fill(t.metres, { n: Math.round(n) }) : null);
    before.current = size;
  }, [plan, pieces, size, focus, t]);
  useEffect(() => { cuts.current?.show({ hot, layer, day: days }); }, [hot, layer, days, plan]);

  const at = (e: React.PointerEvent | React.MouseEvent) => { const r = box.current!.getBoundingClientRect(); return cuts.current?.under(e.clientX - r.left, e.clientY - r.top) ?? null; };
  const onButton = (e: React.SyntheticEvent) => !!(e.target as HTMLElement).closest("button, a");
  const rows = Math.max(1, Math.ceil(pieces.length / 2));
  return (
    <>
      <div ref={box} className={s.view} data-pick={(pick && near2) || undefined} data-calm={calm || undefined} style={{ "--rows": focus && !pick ? 1 : rows } as CSSProperties}
        onPointerMove={(e) => { if (e.pointerType === "mouse" && !onButton(e)) setNear(pick || focus ? at(e) : null); }} onPointerLeave={() => setNear(null)}
        onClick={(e) => { if (!pick || onButton(e)) return; const id = at(e); if (id || picked) pick(id); }}>
        <canvas ref={canvas} aria-hidden="true" />
        {plan && !focus && plan.signs.map((q) => { const n = signs.find((x) => x.id === q.id); return n && (
          <button key={n.id} type="button" className={s.sign} data-tone={n.tone} data-on={q.on || undefined} data-shut={(q.shut && hot !== n.id) || undefined} aria-pressed={picked === n.id} aria-label={`${n.name}. ${n.fact}`} style={{ left: q.x, top: q.y, "--stem": `${q.stem}px` } as CSSProperties}
            onPointerEnter={(e) => { if (e.pointerType === "mouse") setNear(n.id); }} onPointerLeave={() => setNear(null)} onFocus={() => setNear(n.id)} onBlur={() => setNear(null)} onClick={() => pick?.(n.id)}><span><strong><span>{n.name}</span></strong><small>{n.fact}</small></span></button>); })}
        {plan && plan.tags.map((q) => <Tag key={q.id} at={q} land={q.land} full={tags && !focus} />)}
        <AnimatePresence>{state.waiting && <motion.p key="wait" className={s.wait} role="status" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.6 } }} exit={{ opacity: 0 }}>{t.waiting}</motion.p>}</AnimatePresence>
      </div>
      <Foot lands={lands} days={days} layer={layer} set={setLayer} failed={state.failed} again={() => cuts.current?.again()} wait={lands.some((l) => looks[l.id]?.status === "wait")} note={note}>{children}</Foot>
    </>
  );
}

/** Where every field, name and tag goes. */
function lay(pieces: Piece[], size: { w: number; h: number }, room: Box, signs: Sign[], focus: string | null, tags: boolean): Laid & { at: Map<string, Where> } {
  const tall = size.w < 620, at = new Map<string, Where>(), bar = (id: string, land: string, x: number, y: number, w: number, k: number) => { const b = scaleBar(k); return { id, land, x, y, w, m: b.m, px: b.px }; };
  const one = focus ? pieces.flatMap((p) => p.fields).find((f) => f.id === focus) : null;
  if (one) {
    const q = alone(one.box, { x: room.x + 26, y: room.y + 26, w: room.w - 52, h: room.h - 76 }, 7);
    at.set(one.id, { tx: q.x - one.box.x * q.k, ty: q.y - one.box.y * q.k, k: q.k });
    return { w: size.w, tall, at, signs: [], tags: [bar(one.id, one.id, q.x + q.w / 2, q.y + q.h + 30, q.w, q.k)] };
  }
  const spots = pack(pieces.map((p) => p.box), room, { gap: tall ? 16 : 30, head: signs.length ? (tall ? 44 : 66) : 12, foot: tags ? (tall ? 68 : 62) : 34, least: tall ? 128 : 176, most: 9 });
  pieces.forEach((p, i) => { const q = spots[i]!; for (const f of p.fields) at.set(f.id, { tx: q.x - p.box.x * q.k, ty: q.y - p.box.y * q.k, k: q.k }); });
  const wide = (n: Sign) => Math.min(size.w - 12, 240 /* .sign's widest */, tall ? n.name.length * 7.3 + 36 : Math.max(n.name.length * 7.9 + 44, n.fact.length * 6.5 + 28));
  const boxes = pieces.flatMap((p, i) => p.fields.map((f) => { const q = spots[i]!; return { id: f.id, x: q.x + (f.box.x - p.box.x) * q.k, y: q.y + (f.box.y - p.box.y) * q.k, w: f.box.w * q.k, h: f.box.h * q.k }; }));
  const stood = pieces.flatMap((p, i) => p.fields.flatMap((f) => { const n = signs.find((x) => x.id === f.id), q = spots[i]!; if (!n) return []; const b = boxOf(f.ring); return [{ id: f.id, x: q.x + (b.x + b.w / 2 - p.box.x) * q.k, y: q.y + (b.y - p.box.y) * q.k + Math.min(16, b.h * q.k * 0.3), w: wide(n), h: tall ? 28 : 46, own: boxes.find((o) => o.id === f.id), others: boxes.filter((o) => o.id !== f.id) }]; }));
  return { w: size.w, tall, at, signs: placeSigns(stood, size), tags: pieces.map((p, i) => { const q = spots[i]!; return bar(p.id, p.fields[0]!.id, q.x + q.w / 2, q.y + q.h + 10, Math.max(tall ? 128 : 176, q.w), q.k); }) };
}

/** Under each piece: where it is, the weather there, and how long a stretch of ground is. */
function Tag({ at, land, full }: { at: Laid["tags"][number]; land: string; full: boolean }) {
  const t = useI18n().d.inside.land;
  const place = usePlaces().find((p) => p.lands.some((l) => l.id === land));
  return <div className={s.tag} style={{ left: at.x, top: at.y, "--wide": `${at.w}px` } as CSSProperties}>{full && place && <p><strong>{place.name ?? t.place.unnamed}</strong><Sky at={place.at} /></p>}<span className={s.bar} style={{ width: at.px }}><i />{at.m < 1000 ? fill(t.metres, { n: at.m }) : fill(t.km, { n: at.m / 1000 })}</span></div>;
}
function Sky({ at }: { at: [number, number] }) {
  const { d } = useI18n();
  const t = d.inside.land.place, rains = d.inside.stage.brief.rains;
  const p = near(at), w = useWeather(p.lat, p.lon), today = useToday(), now = useNow().getTime();
  if (!w.data) return w.status === "error" ? null : <small>{t.wait}</small>;
  const ahead = w.data.days.filter((x) => x.date >= today).slice(0, 10), wet = ahead.findIndex((x) => wetness(x.rainMm ?? 0)), rain = wet < 0 ? "" : rains[wetness(ahead[wet]!.rainMm ?? 0)!]!;
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1), say = !ahead.length ? "" : wet < 0 ? fill(t.dry, { n: ahead.length }) : wet === 0 ? fill(t.wetNow, { rain }) : fill(t.soon, { rain, day: dayTag(istMs(ahead[wet]!.date, 8), now).replace(/^To/, "to") });
  const temp = w.data.current.tempC;
  return <small>{[temp === null ? "" : fill(t.now, { t: Math.round(temp) }), temp === null ? cap(say) : say].filter(Boolean).join(", ")}</small>;
}

function Foot({ lands, days, layer, set, failed, again, wait, note, children }: { lands: Land[]; days: Record<string, string | null>; layer: Layer; set: (l: Layer) => void; failed: boolean; again: () => void; wait: boolean; note?: string; children?: React.ReactNode }) {
  const t = useI18n().d.inside.land;
  const first = lands[0]?.ring[0], where = first ? `lat=${first[1].toFixed(2)}&lon=${first[0].toFixed(2)}&z=18` : null;
  const [taken, setTaken] = useState<string | null>(null);
  useEffect(() => { if (!where) return; let on = true; void localJson<ImageryInfo>(`/api/maps/imagery?${where}`).catch(() => null).then((r) => { if (on) setTaken(r?.data?.date ?? null); }); return () => { on = false; }; }, [where]);
  const seen = lands.flatMap((l) => (days[l.id] ? [days[l.id]!] : [])).sort(), a = seen[0], b = seen.at(-1);
  // photographs of places far apart were taken on different days, so then no month is said
  const near1 = first && lands.every((l) => Math.abs(l.ring[0]![0] - first[0]) < 0.03 && Math.abs(l.ring[0]![1] - first[1]) < 0.03);
  const words = failed ? null : layer === "photo" ? note ?? (taken && near1 ? fill(t.photoDay, { month: month.format(Date.parse(taken)) }) : t.photo) : a && b ? (a === b ? fill(t.green, { day: shortDay(a) }) : fill(t.greenMany, { a: shortDay(a), b: shortDay(b) })) : wait ? t.greenWait : t.greenNone;
  return (
    <div className={s.foot}>
      <div>{children}<Tabs name={t.layer} on={layer} set={set} items={(["photo", "green"] as const).map((id) => ({ id, label: t.layers[id] }))} /></div>
      <p role="status">{failed ? <>{t.failed} <button type="button" onClick={again}>{t.again}</button></> : words}{layer === "green" && !failed && a && <span className={s.ramp}><b>{t.bare}</b><i /><b>{t.full}</b></span>} <span>{layer === "photo" ? t.credit : t.creditGreen}</span></p>
    </div>
  );
}
