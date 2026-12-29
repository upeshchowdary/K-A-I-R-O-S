"use client";
/** Fields in living rows, large: press a field, or its name, to pick it. Also a still picture of one field for lists, where every field is on the same scale. */
import { useEffect, useRef, useState } from "react";
import { cutStamps, drawGround, drawPlants, paced, pictures, scrolling, type Farm, type Pictures, type Stamps } from "../desk/farm";
import { isStill } from "../help/Comfort";
import { Cut } from "../land/Small";
import { useLand } from "../maps/land";
import { lay, under, type Bed, type Box } from "./rows";
import s from "./land.module.css";

export interface Sign { id: string; name: string; fact: string; tone: "good" | "warn" | "info" | "plain" }
export function Land({ beds, signs = [], wind, picked = null, pick, room, className }: { beds: Bed[]; signs?: Sign[]; wind: number; picked?: string | null; pick?: (id: string | null) => void; room: (w: number, h: number, tall: boolean) => Box; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const ground = useRef<HTMLCanvasElement>(null);
  const [farm, setFarm] = useState<Farm | null>(null);
  const [near, setNear] = useState<string | null>(null);
  const hot = near ?? picked;
  const live = useRef<{ hot: string | null; touch: [number, number] | null; wind: number }>({ hot, touch: null, wind });
  const again = useRef<() => void>(() => {});
  const key = beds.map((b) => `${b.plot.id}${b.plot.crop}${b.plot.grown.toFixed(2)}${b.plot.wet}${b.acres}`).join();
  useEffect(() => { live.current.wind = wind; live.current.hot = hot; again.current(); }, [wind, hot]);
  useEffect(() => {
    const el = box.current!, cv = canvas.current!, gd = ground.current!, c = cv.getContext("2d")!, g = gd.getContext("2d")!;
    const calm = isStill(), slow = matchMedia("(pointer: coarse)").matches, pace = paced(slow); let rest = 15;
    let now: Farm | null = null, stamps: Stamps | null = null, pics: Pictures | null = null, dead = false, laid: string | null | undefined, w = 0, h = 0, raf = 0, last = 0, start = 0, seen = false;
    const paint = (t: number) => { if (!now || !stamps) return; if (laid !== live.current.hot) { laid = live.current.hot; drawGround(g, now, { w, h, hot: laid }, stamps.pics); } drawPlants(c, now, stamps, { w, h, t: calm ? 0 : t / 1000, grow: calm ? 1.6 : Math.min(1.6, (t - start) / 1100), ...live.current }); };
    const tick = (t: number) => { raf = requestAnimationFrame(tick); if (!stamps || t - last < rest || (start && t - start > 1900 && scrolling())) return; last = t; start ||= t; rest = pace(() => paint(t)); };
    const run = () => { cancelAnimationFrame(raf); if (!seen || document.hidden) return; if (calm) paint(5000); else raf = requestAnimationFrame(tick); };
    again.current = () => { if (calm && seen) paint(5000); };
    let turn = 0; const cut = async () => { if (!pics || !now) return; const mine = ++turn, got = await cutStamps(now, Math.min(2, devicePixelRatio), pics, () => !dead && mine === turn); if (!got) return; stamps = got; laid = undefined; if (calm) paint(5000); };
    const size = new ResizeObserver(([e]) => {
      w = e!.contentRect.width; h = e!.contentRect.height; if (!w || !beds.length) return;
      const d = Math.min(2, devicePixelRatio), tall = w < 620;
      for (const [k, x] of [[cv, c], [gd, g]] as const) { k.width = w * d; k.height = h * d; x.setTransform(d, 0, 0, d, 0, 0); }
      now = lay(beds, room(w, h, tall), tall); void cut();
      setFarm(now); if (calm) paint(5000);
    });
    pictures().then((p) => { if (dead) return; pics = p; void cut(); }, () => {});
    const eye = new IntersectionObserver(([e]) => { seen = e!.isIntersecting; run(); });
    size.observe(el); eye.observe(el); document.addEventListener("visibilitychange", run);
    return () => { dead = true; cancelAnimationFrame(raf); size.disconnect(); eye.disconnect(); document.removeEventListener("visibilitychange", run); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says everything about `beds` that the drawing uses
  }, [key]);
  const place = (e: React.PointerEvent | React.MouseEvent): [number, number] => { const r = box.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const onSign = (e: React.PointerEvent) => !!(e.target as HTMLElement).closest("button");
  return (
    <div ref={box} className={`${s.land} ${className ?? ""}`} data-pick={(pick && near) || undefined}
      onPointerMove={(e) => { live.current.touch = place(e); if (pick && farm && e.pointerType === "mouse" && !onSign(e)) setNear(under(farm, ...place(e))); }}
      onPointerDown={(e) => { live.current.touch = place(e); }}
      onPointerLeave={() => { live.current.touch = null; setNear(null); }} onPointerUp={(e) => { if (e.pointerType === "touch") live.current.touch = null; }} onPointerCancel={() => { live.current.touch = null; }}
      onClick={(e) => { if (!pick || !farm || (e.target as HTMLElement).closest("button")) return; const id = under(farm, ...place(e)); if (id || picked) pick(id); }}>
      <canvas ref={ground} aria-hidden="true" />
      <canvas ref={canvas} aria-hidden="true" />
      {farm && signs.map((n) => { const f = farm.fields.find((x) => x.id === n.id); return f && <button key={n.id} type="button" className={s.sign} data-tone={n.tone} aria-pressed={picked === n.id} data-under={f.id === "fld-palm" && farm.palms.length ? "" : undefined} style={{ left: f.centre[0], top: f.id === "fld-palm" && farm.palms.length ? f.centre[1] : f.centre[1] - f.top * 0.8 }} onPointerEnter={() => setNear(n.id)} onPointerLeave={() => setNear(null)} onFocus={() => setNear(n.id)} onBlur={() => setNear(null)} onClick={() => pick?.(n.id)}><span><strong><span>{n.name}</span></strong><small>{n.fact}</small></span></button>; })}
    </div>
  );
}

/** One field, standing still. `scale` is how many pixels a metre is, the same for every field in a list, so a bigger field looks bigger. A field marked on the map shows its own ground. */
export function Thumb(p: { bed: Bed; scale: number; w: number; h: number }) {
  const marked = useLand().find((l) => l.id === p.bed.plot.id);
  return marked ? <Cut land={marked} scale={p.scale} w={p.w} h={p.h} className={s.thumb} /> : <Drawn {...p} />;
}
function Drawn({ bed, scale, w, h }: { bed: Bed; scale: number; w: number; h: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const key = `${bed.plot.id}${bed.plot.crop}${bed.plot.grown.toFixed(2)}${bed.plot.wet}${bed.acres}${scale}${w}${h}`;
  useEffect(() => {
    const cv = canvas.current!, d = Math.min(2, devicePixelRatio), c = cv.getContext("2d")!, top = document.createElement("canvas"), t = top.getContext("2d")!;
    for (const [k, x] of [[cv, c], [top, t]] as const) { k.width = w * d; k.height = h * d; x.setTransform(d, 0, 0, d, 0, 0); }
    const free = lay([bed], { x: 0, y: 0, w: 900, h: 900 }, false), ring = free.fields[0]!.ring, side = (i: 0 | 1) => (Math.max(...ring.map((q) => q[i])) - Math.min(...ring.map((q) => q[i]))) / free.k;
    const k = Math.min(scale, (w - 8) / side(0), (h - 20) / side(1)), bw = side(0) * k, bh = side(1) * k;
    const farm = lay([bed], { x: (w - bw) / 2, y: h - 8 - bh, w: bw, h: bh }, false);
    let dead = false;
    pictures().then(async (pics) => { const got = dead ? null : await cutStamps(farm, d, pics, () => !dead, 3); if (!got) return;
    drawGround(c, { ...farm, others: [], canal: [[-999, -999], [-999, -998]] }, { w, h, hot: null }, pics);
    drawPlants(t, { ...farm, canal: [[-999, -999], [-999, -998]] }, got, { w, h, t: 2, grow: 1.6, wind: 2, hot: null, touch: null });
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(top, 0, 0); }, () => {});
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says everything about the field that the drawing uses
  }, [key]);
  return <canvas ref={canvas} aria-hidden="true" style={{ width: w, height: h }} className={s.thumb} />;
}
