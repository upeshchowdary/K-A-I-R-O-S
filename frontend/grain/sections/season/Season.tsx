"use client";
import { useEffect, useRef, type CSSProperties } from "react";
import { Frames } from "../../lib/frames";
import { clamp01, ramp, usePhone, useStage, useStill, windowed } from "../../lib/stage";
import { DAYS, PHONE } from "./days.generated";
import { DECISIONS, HOLDS, LAST_DAY, OPEN, dayAt } from "./decisions";
import s from "./season.module.css";

const src = (set: "d" | "p", i: number) => `/grain/season/${set}/${String(i).padStart(3, "0")}.webp`;
const ALL = DAYS.map((_, i) => i);
/** Position in `list` of the frame whose day is closest. Frames are not evenly spaced: there are more where the plant moves fastest. */
function nearest(list: number[], day: number) { let lo = 0; let hi = list.length - 1; const at = (k: number) => DAYS[list[k] ?? 0] ?? 0; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at(m) <= day) lo = m; else hi = m; } return day - at(lo) < at(hi) - day ? lo : hi; }

const TICKS = Array.from({ length: LAST_DAY + 1 }, (_, d) => d);
const ALT = "One hill of paddy, seen at eye level in shallow water, growing from three thin seedlings to a ripe plant bent under its grain.";
const STILLS = [{ day: 0, name: "Seedling" }, { day: 38, name: "Tillering" }, { day: 77, name: "Flowering" }, { day: 105, name: "Ripe" }];

/** One hill of paddy grows as the page is scrolled; each decision sits on its true day. */
export function Season() { const still = useStill(); return still ? <SeasonStill /> : <SeasonFilm />; }

function SeasonFilm() {
  const phone = usePhone(); const root = useRef<HTMLElement>(null); const plant = useRef<HTMLDivElement>(null); const canvas = useRef<HTMLCanvasElement>(null); const frames = useRef<Frames | null>(null);
  const open = useRef<HTMLDivElement>(null); const block = useRef<HTMLDivElement>(null); const num = useRef<HTMLSpanElement>(null); const hand = useRef<HTMLSpanElement>(null); const now = useRef<HTMLSpanElement>(null); const marks = useRef<(HTMLElement | null)[]>([]); const items = useRef<(HTMLLIElement | null)[]>([]); const last = useRef({ i: 0, on: false });

  /** Draws the frame nearest to today, and only when it is a different one from the last. */
  const draw = useRef(() => {});
  useEffect(() => {
    const el = root.current; const cv = canvas.current; const box = plant.current; const ctx = cv?.getContext("2d"); if (!el || !cv || !box || !ctx) return;
    let drawn = -1; let raf = 0; const ground = getComputedStyle(box).getPropertyValue("--ground").trim();
    const paint = () => {
      raf = 0; const f = frames.current?.near(last.current.i); if (!f || f.i === drawn || !last.current.on) return;
      const { width: w, height: h } = cv; ctx.clearRect(0, 0, w, h);
      // The frames are clear only behind the scale (plant_web.mjs, STRIP and SOIL). Laying the ground just past that corner first keeps its seam from rounding a shade lighter.
      ctx.fillStyle = ground; ctx.fillRect(Math.floor(w * 0.24) - 3, 0, w, h); ctx.fillRect(0, Math.floor(h * 0.877) - 3, w, h);
      // Enlarging with "high" overshoots at the same seam, so it is kept for reducing.
      ctx.imageSmoothingQuality = f.b.width > w ? "high" : "medium"; ctx.drawImage(f.b, 0, 0, w, h); drawn = f.i; box.dataset.live = "";
    };
    draw.current = () => { raf ||= requestAnimationFrame(paint); };
    const ro = new ResizeObserver(() => { const k = Math.min(devicePixelRatio || 1, 1.5); const w = Math.round(box.clientWidth * k); const h = Math.round(box.clientHeight * k); if (cv.width === w && cv.height === h) return; cv.width = w; cv.height = h; drawn = -1; draw.current(); });
    ro.observe(box);
    const near = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return; near.disconnect();
      frames.current = new Frames({ urls: (phone ? PHONE : ALL).map((i) => src(phone ? "p" : "d", i)), onFrame: () => draw.current() }); frames.current.seek(last.current.i);
    }, { rootMargin: "200% 0px" });
    near.observe(el);
    return () => { ro.disconnect(); near.disconnect(); cancelAnimationFrame(raf); draw.current = () => {}; frames.current?.dispose(); frames.current = null; delete box.dataset.live; };
  }, [phone]);

  useStage(root, (p, on) => {
    const day = dayAt(p); last.current = { i: nearest(phone ? PHONE : ALL, day), on }; if (!on) return; frames.current?.seek(last.current.i); draw.current();
    const up = day / LAST_DAY; const first = HOLDS[0]?.[0] ?? 0;
    if (open.current) { const gone = ramp(p, OPEN - 0.03, OPEN + 0.012); open.current.style.opacity = String(1 - gone); open.current.style.transform = `translate3d(0, ${-28 * gone}px, 0)`; }
    if (block.current) { block.current.style.opacity = String(ramp(p, first - 0.035, first - 0.005)); block.current.style.setProperty("--up", up.toFixed(4)); }
    if (hand.current) hand.current.style.transform = `scaleY(${up.toFixed(4)})`; if (now.current) now.current.style.transform = `translate3d(0, ${(-100 * up).toFixed(3)}%, 0)`;
    DECISIONS.forEach((d, i) => { const m = marks.current[i]; if (m) m.toggleAttribute("data-past", day >= d.day - 0.5); });
    if (num.current) { const t = String(Math.round(day)); if (num.current.textContent !== t) num.current.textContent = t; }
    HOLDS.forEach(([a, b], i) => {
      const li = items.current[i]; if (!li) return; const final = i === HOLDS.length - 1; const o = final ? ramp(p, a - 0.018, a + 0.006) : windowed(p, a - 0.006, b + 0.006, 0.012);
      li.style.opacity = o.toFixed(3); li.style.transform = `translate3d(0, ${((p < (a + b) / 2 ? 18 : -14) * (1 - clamp01(o))).toFixed(1)}px, 0)`;
    });
  });

  return (
    <section id="season" ref={root} className={`g-stage ${s.season}`} aria-labelledby="season-title">
      <div className={`g-pin ${s.pin}`}>
        <div className={s.scale} aria-hidden="true">
          {TICKS.map((d) => <i key={d} data-five={d % 5 === 0 || undefined} style={{ "--d": d / LAST_DAY } as CSSProperties} />)}
          {DECISIONS.map(({ day }, i) => <b key={day} ref={(el) => { marks.current[i] = el; }} className="g-num" style={{ "--d": day / LAST_DAY } as CSSProperties}>{day}</b>)}
          <span ref={hand} className={s.hand} /><span ref={now} className={s.now} />
        </div>
        <div ref={plant} className={s.plant}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src("p", 0)} alt={ALT} width={800} height={1090} loading="lazy" decoding="async" /><canvas ref={canvas} aria-hidden="true" />
        </div>
        <div ref={open} className={s.open}>
          <h2 id="season-title" className="g-title">Every job in a paddy season has its right day.</h2>
          <p className={s.say}>Kairos is an old Greek word for exactly that: the right moment.</p>
        </div>
        <div ref={block} className={s.block}>
          <p className={`g-num ${s.day}`} aria-hidden="true">Day <span ref={num}>0</span></p>
          <ol className={s.list}>
            {DECISIONS.map((d, i) => <li key={d.day} ref={(el) => { items.current[i] = el; }}><h3><span className="g-sr">Day {d.day}: </span>{d.name}</h3><p className={s.say}>{d.line}</p></li>)}
          </ol>
        </div>
      </div>
    </section>
  );
}

function SeasonStill() {
  return (
    <section id="season" className={`g-wrap ${s.still}`} aria-labelledby="season-title">
      <h2 id="season-title" className="g-title">Every job in a paddy season has its right day.</h2>
      <p className={s.say}>Kairos is an old Greek word for exactly that: the right moment.</p>
      <ul className={s.row}>
        {STILLS.map((x) => (
          // eslint-disable-next-line @next/next/no-img-element
          <li key={x.day}><img src={src("d", nearest(ALL, x.day))} alt={`The paddy hill on day ${x.day}, ${x.name.toLowerCase()}`} width={1100} height={1500} loading="lazy" decoding="async" /><p className="g-num">Day {x.day}, {x.name.toLowerCase()}</p></li>
        ))}
      </ul>
      <ol className={s.six}>{DECISIONS.map((d) => <li key={d.day}><p className="g-num">Day {d.day}</p><h3>{d.name}</h3><p>{d.line}</p></li>)}</ol>
    </section>
  );
}
