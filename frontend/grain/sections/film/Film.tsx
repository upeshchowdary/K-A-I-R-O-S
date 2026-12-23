"use client";
import { useEffect, useRef, useState } from "react";
import { Frames } from "@/grain/lib/frames";
import { SUPPORT_PRICE, count, rupee, rupeesForGrains } from "@/grain/lib/facts";
import { clamp01, gsap, mix, ramp, useIso, usePhone, useStage, useStill, windowed } from "@/grain/lib/stage";
import { Arrow, CropIndex } from "@/grain/ui";
import { GRAINS_IN_VIEW, GRAINS_IN_VIEW_TALL } from "./count.generated";
import shipped from "./shipped.generated.json";
import s from "./film.module.css";

const N = 120; const LAST = N - 1;
const id = (i: number) => String(i).padStart(3, "0");
const url = (dir: string, i: number, ext = "webp") => `/grain/film/${dir}/${id(i)}.${ext}`;
/** 0 not shipped, 1 WebP, 2 AVIF with a small WebP in alt/. See asset-pipeline/grain/pack-film.mjs. */
const plan = (dir: "wide" | "tall") => { const k = [...shipped[dir]]; return { urls: k.map((c, i) => (c === "0" ? null : url(dir, i, c === "2" ? "avif" : "webp"))), alt: k.map((c, i) => (c === "2" ? `/grain/film/${dir}/alt/${id(i)}.webp` : null)) }; };
/** Scroll to frame: a moment on the one grain, then the climb, then a rest over the whole heap while the next scene arrives. */
const frameAt = (p: number) => clamp01((p - 0.035) / 0.70) * LAST;
const ZOOM = Math.exp(Math.log(880 / 7.4) / LAST);                 // how much wider each frame is than the one before
const ease = (x: number) => x * x * (3 - 2 * x);

function worth(n: number) { const r = rupeesForGrains(n); return r < 0.995 ? `${(r * 100).toFixed(r < 0.01 ? 2 : r < 0.1 ? 1 : 0)} paise` : rupee(r); }
function grains(n: number) { return n === 1 ? "1 grain" : `${count(n < 1e4 ? n : n < 1e5 ? Math.round(n / 10) * 10 : n < 1e6 ? Math.round(n / 100) * 100 : Math.round(n / 1e4) * 1e4)} grains`; }

export function Film() {
  const root = useRef<HTMLElement>(null); const canvas = useRef<HTMLCanvasElement>(null); const pin = useRef<HTMLDivElement>(null);
  const num = useRef<HTMLSpanElement>(null); const val = useRef<HTMLSpanElement>(null);
  const hero = useRef<HTMLDivElement>(null); const a = useRef<HTMLParagraphElement>(null); const b = useRef<HTMLParagraphElement>(null); const cue = useRef<HTMLSpanElement>(null);
  const st = useRef({ p: 0, f: 0, on: true, dirty: true, mx: 0, my: 0, tx: 0, ty: 0, lastN: 0 });
  const still = useStill(); const phone = usePhone(); const [ready, setReady] = useState(false);

  // The last screen of the section is a rest: the heap stays pinned under the grain that the next scene throws at the lens.
  useStage(root, (p, on) => { const x = st.current; const h = root.current!.offsetHeight / innerHeight; x.p = Math.min(1, (p * (h - 1)) / (h - 2)); x.on = on; x.dirty = true; });

  useEffect(() => {
    const cv = canvas.current; const el = pin.current; if (!cv || !el || still) return;
    const x = st.current; const dir = phone ? "tall" : "wide"; const inView = phone ? GRAINS_IN_VIEW_TALL : GRAINS_IN_VIEW; const ctx = cv.getContext("2d", { alpha: false })!; let seen = false;
    const frames = new Frames({ ...plan(dir), keep: phone ? 4 : 6, onFrame: () => { x.dirty = true; } });
    const size = () => { const d = Math.min(devicePixelRatio, 1.5); cv.width = Math.round(el.clientWidth * d); cv.height = Math.round(el.clientHeight * d); x.dirty = true; };
    const ro = new ResizeObserver(size); ro.observe(el); size();
    const move = (e: PointerEvent) => { if (e.pointerType === "mouse") { x.tx = e.clientX / innerWidth - 0.5; x.ty = e.clientY / innerHeight - 0.5; } };
    addEventListener("pointermove", move, { passive: true });
    const draw = () => {
      if (!x.on) return;
      const to = frameAt(x.p); const df = to - x.f; x.f = Math.abs(df) < 0.004 ? to : x.f + df * 0.24;
      x.mx += (x.tx - x.mx) * 0.06; x.my += (x.ty - x.my) * 0.06;
      const drift = Math.abs(x.tx - x.mx) + Math.abs(x.ty - x.my) > 0.002;
      if (!x.dirty && !drift && x.f === to) return; x.dirty = false;
      frames.seek(x.f); const got = frames.ahead(x.f); if (!got) return;
      // Between two frames, the wider one is magnified about the point the camera looks at, so the pull-back never steps.
      const t = x.f / LAST; const k = 1 - ease(Math.min(1, t / 0.5)); const iw = got.b.width, ih = got.b.height;
      const z = Math.max(1, Math.pow(ZOOM, got.i - x.f)); const cover = Math.max(cv.width / iw, cv.height / ih); const near = mix(1.035, 1.0, ramp(t, 0, 0.5)); const sc = cover * z * near;
      const fx = phone ? 0.5 : 0.5 + 0.17 * k; const fy = phone ? 0.5 + 0.26 * k : 0.5 + 0.1333 * k;
      const ox = (cv.width - iw * cover) / 2, oy = (cv.height - ih * cover) / 2; const px = ox + iw * cover * fx, py = oy + ih * cover * fy;
      const par = 0.022 * (1 - ramp(t, 0.1, 0.6)); const dx = -x.mx * cv.width * par, dy = -x.my * cv.height * par;
      const w = iw * sc, h = ih * sc; const X = Math.min(0, Math.max(cv.width - w, px - w * fx + dx)), Y = Math.min(0, Math.max(cv.height - h, py - h * fy + dy));
      ctx.imageSmoothingQuality = "high"; ctx.drawImage(got.b, X, Y, w, h);
      if (!seen) { seen = true; setReady(true); }
      const n = inView[Math.floor(x.f)]!, m = inView[Math.min(LAST, Math.ceil(x.f))]!; const v = Math.round(Math.exp(mix(Math.log(n), Math.log(m), x.f % 1)));
      if (v !== x.lastN && num.current && val.current) { x.lastN = v; num.current.textContent = grains(v); val.current.textContent = worth(v); }
      const show = (e: HTMLElement | null, o: number, y = 0) => { if (!e) return; e.style.opacity = o.toFixed(3); e.style.transform = `translate3d(0,${y.toFixed(1)}px,0)`; e.style.visibility = o < 0.01 ? "hidden" : "visible"; };
      const p = x.p; show(hero.current, 1 - ramp(p, 0.07, 0.15), -ramp(p, 0.05, 0.16) * 90);
      show(a.current, windowed(p, 0.175, 0.255, 0.02), mix(22, -22, clamp01((p - 0.15) / 0.13)));
      show(b.current, ramp(p, 0.72, 0.77), mix(26, 0, ramp(p, 0.72, 0.78)));
      if (cue.current) cue.current.style.opacity = String(1 - ramp(p, 0.004, 0.03));
    };
    gsap.ticker.add(draw);
    return () => { gsap.ticker.remove(draw); removeEventListener("pointermove", move); ro.disconnect(); frames.dispose(); };
  }, [still, phone]);

  // On arrival the lens finds focus once; the headline is already there to read.
  useIso(() => {
    if (still || scrollY > 40) return;
    const c = gsap.context(() => { gsap.fromTo(`.${s.picture}`, { filter: "blur(16px)", scale: 1.05 }, { filter: "blur(0px)", scale: 1, duration: 1.5, ease: "power3.out", clearProps: "filter,transform" }); gsap.from(`.${s.line} > span`, { yPercent: 108, duration: 1.05, ease: "expo.out", stagger: 0.085, delay: 0.1 }); }, root);
    return () => c.revert();
  }, [still]);

  const total = GRAINS_IN_VIEW[LAST]!;
  return (
    <section ref={root} id="film" className={`g-stage ${s.film}`} data-still={still || undefined} aria-label="From one grain to the whole heap">
      <div ref={pin} className={`g-pin ${s.pin}`}>
        <div className={s.picture}>
          <picture><source media="(max-width: 760px)" srcSet={url("tall", 0)} /><img src={url("wide", 0)} alt="A single grain of paddy in its golden husk, lying on a blue woven tarpaulin in morning sun." fetchPriority="high" /></picture>
          <canvas ref={canvas} aria-hidden="true" data-ready={ready || undefined} />
        </div>
        <div ref={hero} className={s.hero}>
          <h1 className="g-display"><span className={s.line}><span>What is one</span></span> <span className={s.line}><span>grain of paddy</span></span> <span className={s.line}><span>worth?</span></span></h1>
          <p className="g-lead">KAIROS works it out with farmers in Andhra Pradesh, from live weather, satellite maps, mandi prices and their own records.</p>
          <div className={s.actions}><a className="g-btn is-light" href="/app/today">Open the demo <Arrow /></a></div>
        </div>
        <p ref={a} className={`${s.say} ${s.sayA} g-title`}>Not even a tenth of a paisa.</p>
        <p ref={b} className={`${s.say} ${s.sayB}`}>₹100 less a quintal takes ₹265 off this heap.</p>
        <div className={`g-tag ${s.scale}`} aria-hidden="true">
          <span ref={num} className="g-num">1 grain</span><span ref={val} className="g-num">{worth(1)}</span>
          <small>At the 2026–27 support price, {rupee(SUPPORT_PRICE.value)} a quintal</small>
        </div>
        <div className={s.index}><CropIndex at={0} /></div><span ref={cue} className={s.cue} aria-hidden="true">Scroll</span>
      </div>
      <p className="g-sr">One grain is worth about 0.06 paise at the support price of ₹2,441 a quintal. The whole heap, about {count(Math.round(total / 1e5) * 1e5)} grains or 265 kilograms, is worth {rupee(rupeesForGrains(total))}.</p>
    </section>
  );
}
