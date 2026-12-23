"use client";
import { useEffect, useRef, useState } from "react";
import { Film } from "@/grain/lib/film";
import { clamp01, gsap, useStage, useStill, useUpright, UPRIGHT } from "@/grain/lib/stage";
import { Arrow } from "@/grain/ui";
import s from "./close.module.css";

const LINKS: [string, string][] = [["Features", "/features"], ["About", "/about"], ["Open the demo", "/app/today"], ["Where the data comes from", "/app/system"]];
const N = 24; const f3 = (i: number) => String(i).padStart(3, "0");
const plan = (set: "wide" | "tall") => ({ urls: Array.from({ length: N }, (_, i) => `/grain/dawn/${set}/${f3(i)}.avif`), alt: Array.from({ length: N }, (_, i) => `/grain/dawn/${set}/alt/${f3(i)}.webp`) });

/** First light on ripe paddy, the morning it is ready to cut: the right moment, which is what the name means. */
export function Close() {
  const root = useRef<HTMLElement>(null), pin = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null); const st = useRef({ p: 0, on: false, dirty: true }); const still = useStill(), upright = useUpright(); const [ready, setReady] = useState(false);
  useStage(root, (p, on) => { st.current.p = p; st.current.on = on; st.current.dirty = true; });
  useEffect(() => {
    const cv = canvas.current, box = pin.current; if (still || !cv || !box) return; const k = st.current, ctx = cv.getContext("2d", { alpha: false })!; let film: Film | null = null, shown = false;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting && !film) { io.disconnect(); film = new Film({ ...plan(upright ? "tall" : "wide"), keep: upright ? 3 : 5, onFrame: () => { k.dirty = true; } }); } }, { rootMargin: "150% 0px" }); io.observe(root.current!);
    const size = () => { const d = Math.min(devicePixelRatio, 1.5); cv.width = Math.round(box.clientWidth * d); cv.height = Math.round(box.clientHeight * d); k.dirty = true; }; const ro = new ResizeObserver(size); ro.observe(box); size();
    // it is already moving while it comes up from below, and settles as the page ends
    const tick = () => { if (!k.on || !film || !k.dirty) return; const r = root.current!.getBoundingClientRect(), H = innerHeight; const t = clamp01((H - r.top) / (H + r.height - H)); k.dirty = film.draw(ctx, t * (N - 1), { ease: 0.14 }); if (!shown && film.ready(film.at)) { shown = true; setReady(true); } };
    const wake = () => { k.dirty = true; }; addEventListener("scroll", wake, { passive: true }); gsap.ticker.add(tick);
    return () => { gsap.ticker.remove(tick); removeEventListener("scroll", wake); io.disconnect(); ro.disconnect(); film?.dispose(); };
  }, [still, upright]);
  return (
    <>
      <section ref={root} id="close" className={`g-stage ${s.close}`} data-still={still || undefined} aria-labelledby="close-h">
        <div ref={pin} className={`g-pin ${s.pin}`}>
          <picture><source media={UPRIGHT} srcSet="/grain/dawn/tall.webp" /><img src="/grain/dawn/wide.webp" alt="Ears of ripe paddy bending in the first sunlight, the field behind them soft and golden." loading="lazy" /></picture>
          <canvas ref={canvas} aria-hidden="true" data-ready={ready || undefined} />
          <div className={s.words}>
            <h2 id="close-h" className="g-display">So, what is your crop worth?</h2>
            <p className="g-lead">Kairos is Greek for the right moment. Try a few decisions on a sample farm, no sign‑up needed.</p>
            <a className="g-btn is-light" href="/app/today">Open the demo <Arrow /></a>
          </div>
        </div>
      </section>
      <footer className={s.foot}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/kairos-logo-480.webp" alt="KAIROS" width={480} height={188} loading="lazy" />
        <nav aria-label="Footer">{LINKS.map(([l, h]) => <a key={l} href={h}><span className="g-line">{l}</span></a>)}</nav>
        <p>KAIROS is a demo. Figures marked Sample belong to an invented farm. Weather: Open-Meteo (CC BY 4.0). Satellite: contains modified Copernicus Sentinel data 2026. Elevation: Copernicus DEM. Support price: Cabinet decision of 13 May 2026. Tomato prices: ETV Bharat, 27 July 2023, and Telangana Today, 8 September 2023.</p>
      </footer>
    </>
  );
}
