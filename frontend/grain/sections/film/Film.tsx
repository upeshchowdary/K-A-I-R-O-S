"use client";
import { useEffect, useRef, useState } from "react";
import { Film as Reel } from "@/grain/lib/film";
import { HEAP_KG, SUPPORT_PRICE, count, rupee, rupeesForGrains } from "@/grain/lib/facts";
import { filmRatio, clamp01, gsap, mix, ramp, settle, useIso, useStage, useStill, useUpright, UPRIGHT } from "@/grain/lib/stage";
import { Arrow, CropIndex } from "@/grain/ui";
import { GRAINS_IN_VIEW, GRAINS_IN_VIEW_TALL } from "./count.generated";
import s from "./film.module.css";

/** Seventeen frames of the grain landing, then the 64 that scroll holds. */
const IN = 17, N = 64;
const url = (dir: string, i: number, ext = "avif") => `/grain/pour/${dir}/${String(i).padStart(3, "0")}.${ext}`;
const plan = (dir: string) => ({ urls: Array.from({ length: IN + N }, (_, i) => url(dir, i)), alt: Array.from({ length: IN + N }, (_, i) => `/grain/pour/${dir}/alt/${String(i).padStart(3, "0")}.webp`) });
const worth = (n: number) => { const r = rupeesForGrains(n); return r < 0.995 ? `${(r * 100).toFixed(r < 0.01 ? 2 : r < 0.1 ? 1 : 0)} paise` : rupee(r); };
const grains = (n: number) => (n === 1 ? "1 grain" : `${count(n < 1e4 ? n : n < 1e5 ? Math.round(n / 10) * 10 : n < 1e6 ? Math.round(n / 100) * 100 : Math.round(n / 1e4) * 1e4)} grains`);

/** One grain lands. Scroll, and more rain around it until the lens stands before the whole heap, still being poured. */
export function Film() {
  const root = useRef<HTMLElement>(null), pin = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), num = useRef<HTMLSpanElement>(null), val = useRef<HTMLSpanElement>(null), hero = useRef<HTMLDivElement>(null), say = useRef<HTMLParagraphElement>(null), cue = useRef<HTMLSpanElement>(null);
  const st = useRef({ p: 0, on: true, dirty: true, mx: 0, my: 0, tx: 0, ty: 0, n: 0, start: 0, landed: false }); const still = useStill(), phone = useUpright(); const [ready, setReady] = useState(false);
  // The last screen of the section is a rest: the heap stays pinned under the grain that the next scene throws at the lens.
  useStage(root, (p, on) => { const h = root.current!.offsetHeight / innerHeight; const k = st.current; k.p = Math.min(1, (p * (h - 1)) / (h - 2)); k.on = on; k.dirty = true; });

  useEffect(() => {
    const cv = canvas.current, box = pin.current; if (!cv || !box || still) return; const k = st.current, ctx = cv.getContext("2d", { alpha: false })!, dir = phone ? "tall" : "wide", inView = phone ? GRAINS_IN_VIEW_TALL : GRAINS_IN_VIEW; let shown = false;
    const reel = new Reel({ ...plan(dir), keep: phone ? 5 : 8, onFrame: () => { k.dirty = true; } }); k.landed = scrollY > innerHeight * 0.05; k.start = 0;
    const size = () => { const d = phone ? filmRatio(box.clientWidth, box.clientHeight, 864, 1536) : filmRatio(box.clientWidth, box.clientHeight, 1920, 1080); cv.width = Math.round(box.clientWidth * d); cv.height = Math.round(box.clientHeight * d); k.dirty = true; }; const ro = new ResizeObserver(size); ro.observe(box); size();
    const move = (e: PointerEvent) => { if (e.pointerType === "mouse") { k.tx = e.clientX / innerWidth - 0.5; k.ty = e.clientY / innerHeight - 0.5; } }; addEventListener("pointermove", move, { passive: true });
    const put = (e: HTMLElement | null, o: number, y = 0) => { if (!e) return; e.style.opacity = o.toFixed(3); e.style.transform = `translate3d(0,${y.toFixed(1)}px,0)`; e.style.visibility = o < 0.01 ? "hidden" : "visible"; };
    const tick = (_: number, ms: number) => {
      if (!k.on) return; const p = k.p, follow = settle(ms, 150); k.mx += (k.tx - k.mx) * follow; k.my += (k.ty - k.my) * follow; const drift = Math.abs(k.tx - k.mx) + Math.abs(k.ty - k.my) > 0.002; let to = IN + clamp01((p - 0.04) / 0.90) * (N - 1), playing = false;
      if (!k.landed) { // plays once, at the film's own speed, as soon as its frames are here; scrolling ends it
        if (p > 0.03) k.landed = true; else if (!k.start) { reel.warm(4); if (reel.ready(0) && reel.ready(5)) k.start = performance.now() + 250; to = 0; } else { const f = clamp01((performance.now() - k.start) / 900) * IN; to = f; playing = true; if (f >= IN) k.landed = true; }
      }
      if (!k.dirty && !drift && !playing && k.landed) return; k.dirty = false; if (!k.landed) reel.set(Math.max(0, to));
      const a = 1 - ramp(p, 0.1, 0.6); const busy = reel.draw(ctx, to, { zoom: 1 + 0.03 * a, dx: -k.mx * cv.width * 0.02 * a, dy: -k.my * cv.height * 0.02 * a, ease: settle(ms, 14) }); if (!shown && reel.ready(k.landed ? IN : 0)) { shown = true; setReady(true); }
      const f = Math.max(0, reel.at - IN), i = Math.floor(f), lo = inView[i]!, hi = inView[Math.min(N - 1, i + 1)]!, v = Math.round(Math.exp(mix(Math.log(lo), Math.log(hi), f - i))); if (v !== k.n && num.current && val.current) { k.n = v; num.current.textContent = grains(v); val.current.textContent = worth(v); }
      put(hero.current, 1 - ramp(p, 0.07, 0.17), -ramp(p, 0.05, 0.18) * 90); put(say.current, ramp(p, 0.72, 0.84), 28 * (1 - ramp(p, 0.72, 0.86))); if (cue.current) cue.current.style.opacity = String(1 - ramp(p, 0.01, 0.06)); if (busy) k.dirty = true;
    };
    gsap.ticker.add(tick); return () => { gsap.ticker.remove(tick); removeEventListener("pointermove", move); ro.disconnect(); reel.dispose(); };
  }, [still, phone]);

  useIso(() => { if (still || scrollY > 40) return; const c = gsap.context(() => { gsap.from(`.${s.line} > span`, { yPercent: 108, duration: 1.05, ease: "expo.out", stagger: 0.085, delay: 0.1 }); }, root); return () => c.revert(); }, [still]);

  const total = GRAINS_IN_VIEW[N - 1]!; const first = still ? IN : 0;
  return (
    <section ref={root} id="film" data-rest="0 0.514" className={`g-stage ${s.film}`} data-still={still || undefined} aria-label="From one grain to the whole heap">
      <div ref={pin} className={`g-pin ${s.pin}`}>
        <div className={s.picture}>
          <picture><source media={UPRIGHT} srcSet={url("tall", first)} /><img src={url("wide", first)} alt="A single grain of paddy in its golden husk on a dark blue woven sheet, in low evening light." fetchPriority="high" /></picture>
          <canvas ref={canvas} aria-hidden="true" data-ready={ready || undefined} />
        </div>
        <div ref={hero} className={s.hero}>
          <h1 className="g-display"><span className={s.line}><span>What is one</span></span> <span className={s.line}><span>grain of paddy</span></span> <span className={s.line}><span>worth?</span></span></h1>
          <p className="g-lead">KAIROS works it out for farmers in Andhra Pradesh, from live weather, satellite maps, mandi prices and their own records.</p>
          <div className={s.actions}><a className="g-btn is-light" href="/sign-in">Sign in <Arrow /></a></div>
        </div>
        <p ref={say} className={`${s.say} g-title`}>₹100 less a quintal takes ₹{HEAP_KG} off this heap.</p>
        <div className={`g-tag ${s.scale}`} aria-hidden="true"><span ref={num} className="g-num">1 grain</span><span ref={val} className="g-num">{worth(1)}</span><small>At the 2026–27 support price, {rupee(SUPPORT_PRICE.value)} a quintal</small></div>
        <div className={s.index}><CropIndex at={0} /></div><span ref={cue} className={s.cue} aria-hidden="true">Scroll</span>
      </div>
      <p className="g-sr">One grain is worth about 0.06 paise at the support price of ₹2,441 a quintal. The whole heap, about {count(Math.round(total / 1e5) * 1e5)} grains or {HEAP_KG} kilograms, is worth {rupee(rupeesForGrains(total))}.</p>
    </section>
  );
}
