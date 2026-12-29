"use client";
import { useEffect, useRef, useState } from "react";
import { blend } from "@/grain/lib/film";
import { Frames } from "@/grain/lib/frames";
import { filmRatio, clamp01, gsap, ramp, screens, settle, settled, useStage, useStill, useUpright, UPRIGHT } from "@/grain/lib/stage";
import { prepare } from "@/grain/lib/prepare";
import { CropIndex, Stops } from "@/grain/ui";
import type { Air } from "../winnow/engine";
import { AT, CHILLI, TOMATO, chilliFrame, each, tomatoFrame } from "./story";
import shipped from "./shipped.generated.json";
import s from "./crops.module.css";

type Film = "tomato" | "chilli"; const REST = "0.355 0.69 0.876";
const plan = (film: Film, set: "wide" | "tall") => { const k = [...shipped[film][set]]; const f = (i: number) => String(i).padStart(3, "0"); return { urls: k.map((c, i) => (c === "0" ? null : `/grain/crops/${film}/${set}/${f(i)}.avif`)), alt: k.map((c, i) => (c === "0" ? null : `/grain/crops/${film}/${set}/alt/${f(i)}.webp`)) }; };
const put = (e: HTMLElement | null, o: number, y = 0) => { if (!e) return; e.style.opacity = o.toFixed(3); e.style.transform = `translate3d(0,${y.toFixed(1)}px,0)`; e.style.visibility = o < 0.01 ? "hidden" : "visible"; };

/**
 * After the paddy: one tomato, then one green chilli, each on its own ground. The grain thrown at the end of the film falls away and
 * the tomato is behind it; the camera climbs over the fruit into its green star, and that green is already the chilli.
 */
export function Crops() {
  const root = useRef<HTMLElement>(null), pin = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), grain = useRef<HTMLDivElement>(null), haze = useRef<HTMLDivElement>(null);
  const tomato = useRef<HTMLDivElement>(null), chilli = useRef<HTMLDivElement>(null), t2 = useRef<HTMLSpanElement>(null), c1 = useRef<HTMLSpanElement>(null), c2 = useRef<HTMLSpanElement>(null), tag = useRef<HTMLDivElement>(null);
  const st = useRef({ x: 0, on: false, dirty: true, f: { tomato: 0, chilli: 0 } as Record<Film, number> }); const still = useStill(), phone = useUpright();
  const [state, setState] = useState(0);                                           // which of the four price tags is showing
  useStage(root, (p, on) => { const h = screens(root.current!) - 1; const k = st.current; k.x = p * h * 100; k.on = on; k.dirty = true; });

  useEffect(() => {
    const cv = canvas.current, box = pin.current; if (still || !cv || !box || !settled({ upright: phone, still })) return; const k = st.current; const ctx = cv.getContext("2d", { alpha: false }); if (!ctx) return; const set = phone ? "tall" : "wide"; let films: Record<Film, Frames> | null = null; let air: Air | null = null; let dead = false, drawn = false; let was = -1;
    const load = () => { if (films || dead) return; const make = (f: Film) => new Frames({ ...plan(f, set), keep: phone ? 3 : 5, onFrame: () => { k.dirty = true; } }); films = { tomato: make("tomato"), chilli: make("chilli") };
    };
    const unready = prepare(root.current!, async () => { const [{ Lens }, { Air }] = await Promise.all([import("../../lib/grains"), import("../winnow/engine")]); if (dead || !grain.current) return; const lens = await Lens.open(grain.current, undefined, () => { air = null; k.dirty = true; }); if (dead) { lens?.dispose(); return; } if (!lens) return; const a = new Air(lens, phone, "curtain"); try { await a.load(); } catch { return; } if (dead) { a.dispose(); return; } air = a; a.fit(box.clientWidth, box.clientHeight); if (k.x <= 0) a.rehearse(0.1); k.dirty = true; }, "150% 0px", "0px");
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { io.disconnect(); load(); } }, { rootMargin: "250% 0px" }); io.observe(root.current!);
    const size = () => { const d = phone ? filmRatio(box.clientWidth, box.clientHeight, 864, 1536) : filmRatio(box.clientWidth, box.clientHeight, 1920, 1080); cv.width = Math.round(box.clientWidth * d); cv.height = Math.round(box.clientHeight * d); air?.fit(box.clientWidth, box.clientHeight); k.dirty = true; }; const ro = new ResizeObserver(size); ro.observe(box); size();
    let ease = 1, seen = false, asleep = true; const paint = (film: Film, to: number, alpha: number) => {
      const F = films![film]; const d = to - k.f[film]; const near = Math.abs(d) < 0.03; k.f[film] = near ? to : k.f[film] + d * ease; const f = k.f[film]; F.seek(f);
      // between two frames while moving, both; at rest, the nearest alone, so a paused picture is always sharp
      const a = F.near(near ? Math.round(f) : Math.floor(f)), b = near ? null : F.near(Math.ceil(f)); if (!a) return !near;
      const draw = (g: { b: ImageBitmap }, o: number) => { const z = Math.max(cv.width / g.b.width, cv.height / g.b.height), w = g.b.width * z, h = g.b.height * z; ctx.globalAlpha = o; ctx.drawImage(g.b, (cv.width - w) / 2, (cv.height - h) / 2, w, h); };
      ctx.imageSmoothingQuality = near ? "high" : "low"; const m = b && b.i !== a.i ? blend(f - a.i) : 0; if (m < 1 || alpha < 1) draw(a, alpha); if (m > 0) draw(b!, alpha * m); ctx.globalAlpha = 1; drawn = true; return !near;
    };
    const tick = (_: number, ms: number) => {
      if (!k.on || !films) { if (films && !asleep) { asleep = true; films.tomato.sleep(); films.chilli.sleep(); } return; } asleep = false; ease = settle(ms, 14); const x = k.x; const v = x / 360; const curtain = x > 0 && x < AT.curtain + 2; const throwing = air ? (curtain ? air.frame(v, performance.now(), 0) : (air.frame(0, performance.now(), 0), false)) : false;
      if (!k.dirty && !throwing) return; k.dirty = false; let busy = false;
      const shown = x >= (air ? AT.covered : 20); if (shown !== seen) { seen = shown; box.toggleAttribute("data-shown", shown); } cv.style.opacity = !drawn ? "0" : shown ? "1" : air ? "0" : ramp(x, 4, 20).toFixed(3); box.style.pointerEvents = shown ? "auto" : "none";
      const mixing = clamp01((x - (AT.cut - 5)) / 10); if (mixing < 1) busy = paint("tomato", tomatoFrame(x), 1) || busy; else films.tomato.seek(63); if (mixing > 0) busy = paint("chilli", chilliFrame(x), mixing) || busy; else films.chilli.seek(0);
      const T = AT.tomato, C = AT.chilli, show = (a: number, b: number) => ramp(x, a - 9, a + 5) * (1 - ramp(x, b - 6, b + 6)), slide = (a: number, b: number) => 30 * (1 - ramp(x, a - 9, a + 9)) - 34 * ramp(x, b - 6, b + 10);
      put(tomato.current, show(T.seen, T.leave), slide(T.seen, T.leave)); put(t2.current, ramp(x, T.second - 7, T.second + 5), 22 * (1 - ramp(x, T.second - 7, T.second + 7)));
      put(chilli.current, show(C.seen, C.leave), slide(C.seen, C.leave)); put(c2.current, ramp(x, C.second - 8, C.second + 6), 22 * (1 - ramp(x, C.second - 8, C.second + 8))); if (c1.current) c1.current.style.opacity = String(1 - 0.5 * ramp(x, C.second, C.second + 30));
      put(tag.current, (shown ? 1 : 0) * (1 - ramp(x, AT.haze + 4, AT.haze + 16))); if (haze.current) { const m = ramp(x, AT.haze, AT.end - 1); haze.current.style.transform = `translate3d(${(-100 + 100 * m).toFixed(2)}%,0,0)`; haze.current.style.visibility = m > 0 ? "visible" : "hidden"; }
      const now = x < T.second ? 0 : x < AT.cut ? 1 : x < C.second + 26 ? 2 : 3; if (now !== was) { was = now; setState(now); }
      if (x > 0) films.tomato.watch(); if (mixing > 0) films.chilli.watch(); if (busy) k.dirty = true;
    };
    gsap.ticker.add(tick);
    return () => { dead = true; unready(); gsap.ticker.remove(tick); io.disconnect(); ro.disconnect(); films?.tomato.dispose(); films?.chilli.dispose(); air?.dispose(); };
  }, [still, phone]);

  const TAGS = [
    { what: "1 tomato", worth: each(TOMATO.high.perKg), note: `₹${TOMATO.high.perKg} a kg, ${TOMATO.high.where}, ${TOMATO.high.when}` },
    { what: "1 tomato", worth: each(TOMATO.low.perKg), note: `₹${TOMATO.low.perKg} a kg, ${TOMATO.low.where}, ${TOMATO.low.when}` },
    { what: "1 green chilli", worth: `Day ${CHILLI.firstPicking}`, note: "First picking, counted from transplanting" },
    { what: "1 red chilli", worth: "Later pickings", note: "Left on the plant to ripen, then dried" },
  ] as const;
  const tomatoWords = <><h2 id="tomato-h" className="g-display"><span>{each(TOMATO.high.perKg)} in July.</span> <span ref={t2}>{each(TOMATO.low.perKg)} in September.</span></h2><p className="g-lead">The same tomato, six weeks apart. Andhra Pradesh, 2023.</p></>;
  const chilliWords = <><h2 id="chilli-h" className="g-display"><span ref={c1}>Pick it green,</span> <span ref={c2}>or wait for red?</span></h2><p className="g-lead">The first two pickings are green. After that, the fruit is left to redden.</p></>;

  if (still) return (
    <section ref={root} id="crops" className={s.calm}>
      <div id="tomato" className={s.plate} aria-labelledby="tomato-h"><picture><source media={UPRIGHT} srcSet="/grain/crops/tomato-tall.webp" /><img src="/grain/crops/tomato-wide.webp" alt="A ripe tomato resting on a heap of tomatoes in deep red shadow." /></picture><div className={s.words}>{tomatoWords}</div></div>
      <div id="chilli" className={s.plate} aria-labelledby="chilli-h"><picture><source media={UPRIGHT} srcSet="/grain/crops/chilli-tall.webp" /><img src="/grain/crops/chilli-wide.webp" alt="A chilli turning from green to red on a banana leaf." /></picture><div className={s.words}>{chilliWords}</div></div>
    </section>);
  const at = state < 2 ? 1 : 2, now = TAGS[state]!;
  return (
    <section ref={root} id="crops" data-rest={REST} className={`g-stage ${s.crops}`} aria-label="A tomato and a chilli">
      <span id="tomato" className={s.mark} style={{ top: `${AT.tomato.second}svh` }} /><span id="chilli" className={s.mark} style={{ top: `${AT.chilli.second - 14}svh` }} />
      <div ref={pin} className={`g-pin ${s.pin}`}>
        <canvas ref={canvas} className={s.film} role="img" aria-label="A ripe tomato resting on a heap of tomatoes in deep red shadow, then a green chilli on a banana leaf that slowly turns red." />
        <div ref={tomato} className={s.words}>{tomatoWords}</div>
        <div ref={chilli} className={s.words}>{chilliWords}</div>
        <div ref={tag} className={s.foot} data-crop={state === 0 || state === 1 || state === 3 ? "red" : "green"}><p className="g-tag" key={state}><span className="g-num">{now.what}</span><span className="g-num">{now.worth}</span><small>{now.note}</small></p><CropIndex at={at} /></div>
        <div ref={haze} className={s.haze} aria-hidden="true" />
        <div ref={grain} className={s.grain} aria-hidden="true" />
      </div>
      <Stops at={REST} />
    </section>
  );
}
