"use client";
/** The canvas behind the farm in rows, and the names that stand over it. A name opens its field. */
import { useEffect, useRef, useState } from "react";
import { isStill } from "../help/Comfort";
import { cutStamps, drawGround, drawPlants, layFarm, paced, pictures, scrolling, type Farm, type Pictures, type Plot, type Stamps } from "./farm";
import s from "./stage.module.css";

export interface Name { id: string; name: string; fact: string; tone: "good" | "warn" | "info" | "plain" }
export function FarmView({ plots, names, wind, open }: { plots: Plot[]; names: Name[]; wind: number; open: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const ground = useRef<HTMLCanvasElement>(null);
  const live = useRef<{ hot: string | null; touch: [number, number] | null; wind: number }>({ hot: null, touch: null, wind });
  const [farm, setFarm] = useState<Farm | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const key = plots.map((p) => `${p.id}${p.crop}${p.grown}${p.wet}`).join();
  useEffect(() => { live.current.wind = wind; live.current.hot = hot; }, [wind, hot]);
  useEffect(() => {
    const el = box.current!, cv = canvas.current!, gd = ground.current!, c = cv.getContext("2d")!, g = gd.getContext("2d")!;
    const calm = isStill(), slow = matchMedia("(pointer: coarse)").matches, pace = paced(slow); let rest = 15;
    let lay: Farm | null = null, stamps: Stamps | null = null, pics: Pictures | null = null, dead = false, laid: string | null | undefined, w = 0, h = 0, raf = 0, last = 0, start = 0, seen = false;
    const paint = (now: number) => { if (!lay || !stamps) return; if (laid !== live.current.hot) { laid = live.current.hot; drawGround(g, lay, { w, h, hot: laid }, stamps.pics); } drawPlants(c, lay, stamps, { w, h, t: calm ? 0 : now / 1000, grow: calm ? 1 : Math.min(1.6, (now - start) / 1100), ...live.current }); };
    const tick = (now: number) => { raf = requestAnimationFrame(tick); if (!stamps || now - last < rest || (start && now - start > 1900 && scrolling())) return; last = now; start ||= now; rest = pace(() => paint(now)); };
    const run = () => { cancelAnimationFrame(raf); if (seen && !document.hidden) { if (calm) { start = 1; if (lay) paint(5000); } else raf = requestAnimationFrame(tick); } };
    // the last drawing stays until the new plants are cut
    let turn = 0; const cut = async () => { if (!pics || !lay) return; const mine = ++turn, on = lay, got = await cutStamps(on, Math.min(2, devicePixelRatio), pics, () => !dead && mine === turn); if (!got) return; stamps = got; laid = undefined; if (calm) paint(5000); };
    const size = new ResizeObserver(([e]) => {
      w = e!.contentRect.width; h = e!.contentRect.height; if (!w) return;
      const d = Math.min(2, devicePixelRatio); for (const [k, x] of [[cv, c], [gd, g]] as const) { k.width = w * d; k.height = h * d; x.setTransform(d, 0, 0, d, 0, 0); }
      const tall = w < 620;
      lay = layFarm(plots, tall ? { x: 14, y: 46, w: w - 28, h: h - 62 } : { x: w * 0.35, y: 66, w: w * 0.635, h: h - 96 }, tall);
      void cut();
      setFarm(lay); if (calm) paint(5000);
    });
    pictures().then((p) => { if (dead) return; pics = p; void cut(); }, () => {}); // without the pictures the names still stand where the fields are
    const eye = new IntersectionObserver(([e]) => { seen = e!.isIntersecting; run(); });
    size.observe(el); eye.observe(el); document.addEventListener("visibilitychange", run);
    return () => { dead = true; cancelAnimationFrame(raf); size.disconnect(); eye.disconnect(); document.removeEventListener("visibilitychange", run); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says everything about `plots` that the drawing uses
  }, [key]);
  const move = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); live.current.touch = [e.clientX - r.left, e.clientY - r.top]; };
  return (
    <div ref={box} className={s.farm} onPointerMove={move} onPointerDown={move} onPointerLeave={() => { live.current.touch = null; }} onPointerUp={(e) => { if (e.pointerType === "touch") live.current.touch = null; }} onPointerCancel={() => { live.current.touch = null; }}>
      <canvas ref={ground} aria-hidden="true" />
      <canvas ref={canvas} aria-hidden="true" />
      {farm && names.map((n) => { const f = farm.fields.find((x) => x.id === n.id); return f && <button key={n.id} type="button" className={s.sign} data-tone={n.tone} data-under={f.id === "fld-palm" && farm.palms.length ? "" : undefined} style={{ left: f.centre[0], top: f.id === "fld-palm" && farm.palms.length ? f.centre[1] : f.centre[1] - f.top * 0.8 }} onPointerEnter={() => setHot(n.id)} onPointerLeave={() => setHot(null)} onFocus={() => setHot(n.id)} onBlur={() => setHot(null)} onClick={() => open(n.id)}><span><strong>{n.name}</strong><small>{n.fact}</small></span></button>; })}
    </div>
  );
}
