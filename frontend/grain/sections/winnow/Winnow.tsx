"use client";
/** Advice, winnowed: hearsay goes with the wind, what has weight falls straight and stays. */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { rupee, SUPPORT_PRICE } from "../../lib/facts";
import { clamp01, frameTime, ramp, settled, usePhone, useStage, useStill } from "../../lib/stage";
import { prepare, resting } from "../../lib/prepare";
import { useLiveWeather } from "@/lib/data/live";
import { INVENTORY, PRODUCTS } from "@/lib/demo/inputs";
import { DEFAULT_POINT, type LiveWeather } from "@/lib/weather";
import { Stops } from "../../ui";
import type { Air } from "./engine";
import { blow, gather, type Letter } from "./letters";
import css from "./winnow.module.css";

const HEAD = "Throw it in the air. Keep what has weight.", WHY = "That is how paddy is cleaned. KAIROS does it with advice.";
const ROUND = (k: number) => 0.2 + k * 0.2;
const HOURS = 6, REST = "0.074 0.2175 0.32 0.463 0.565 0.709", FACTS = "0.2175 0.463 0.709"; // a quick thumb may skip a rumour, never what answers it
const clock = (t: string | number) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(new Date(t));
type Say = { hearsay: string; fact: string; note: string; kind?: "live" | "sample" | "none"; status: string };

/** The highest chance of rain in the hours ahead, exactly as the forecast gives it. */
function rain(d: LiveWeather | null, failed: boolean): Say {
  const base = { hearsay: "Spray today. It won’t rain." }; const next = d?.hourly.slice(0, HOURS).filter((h) => h.rainProb !== null) ?? [];
  if (!d || failed || !next.length) return { ...base, fact: "Rain chance: not available right now", note: "The forecast for Vijayawada could not be read.", kind: "none", status: "Not recorded" };
  const top = Math.max(...next.map((h) => h.rainProb ?? 0)), until = Date.parse(next.at(-1)!.time) + 3_600_000;
  // The rumour is whichever one the forecast contradicts, so the scene stays true in any weather.
  return { hearsay: top >= 35 ? base.hearsay : "Rain is coming. Don’t spray today.", fact: `${Math.round(top)}% chance of rain`, note: `Vijayawada, highest hour from now to ${clock(until)}`, kind: "live", status: `Live, read at ${clock(d.fetchedAt)}` };
}
const urea = PRODUCTS.find((p) => p.id === "prd-urea"), stock = INVENTORY.find((i) => i.productId === "prd-urea"); const bags = urea && stock ? Math.floor(stock.onHandG / urea.packG) : 0; const WORD = ["No", "One", "Two", "Three", "Four", "Five", "Six"];
const store: Say = { hearsay: "Two bags of urea, same as last year.", fact: `${WORD[bags] ?? bags} bag${bags === 1 ? " is" : "s are"} already in your store.`, note: "From the farm’s own stock record", kind: "sample", status: "Sample" };
const price: Say = { hearsay: "Prices will jump next week.", fact: `${rupee(SUPPORT_PRICE.value)} a quintal`, note: "Government support price for common paddy, 2026–27", status: "Official" };

/** Letters that can leave one by one. Readers who listen get the whole sentence from the plain copy in the section. */
function Hearsay({ children }: { children: string }): ReactNode {
  const words = children.split(" ");
  return <>{words.map((w, i) => <Fragment key={i}><span className={css.word}>{[...w].map((c, j) => <span key={j} data-l className={css.letter}><span>{c}</span><span className={css.soft}>{c}</span></span>)}</span>{i < words.length - 1 ? " " : ""}</Fragment>)}</>;
}

/** How far the heap stands below its place, 0..1 of its own height: up as the thrown grain comes down, away at the end. */
const under = (v: number) => 1 - ramp(v, 0.205, 0.255) + Math.pow(clamp01((v - 0.80) / 0.075), 2);
/** Height of the heap plate in half heights of the screen (tarp.py renders this band). */
const BAND = 0.7;

export function Winnow() {
  const root = useRef<HTMLElement>(null), pin = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null), sky = useRef<HTMLDivElement>(null), flatSky = useRef<HTMLDivElement>(null), title = useRef<HTMLDivElement>(null), rounds = useRef<HTMLOListElement>(null), heap = useRef<HTMLImageElement>(null);
  const air = useRef<Air | null>(null), p = useRef(0), on = useRef(false), ready = useRef(false), rolled = useRef(-1e9), wake = useRef<() => void>(() => {}); const letters = useRef<Letter[][]>([]), size = useRef({ w: 1, h: 1, left: 0, tops: [0, 0, 0] });
  const hand = useRef({ x: -9999, y: -9999, vx: 0, vy: 0 });
  const still = useStill(), phone = usePhone(); const [flat, setFlat] = useState(false), [tries, setTry] = useState(0); /* the phone took the graphics away: ask again */ const calm = still;
  const w = useLiveWeather(DEFAULT_POINT.lat, DEFAULT_POINT.lon); const says = useMemo(() => [price, rain(w.data, w.status === "error"), store], [w.data, w.status]);

  const paint = (v: number, t: number) => {
    const { w: W, h: H, left, tops } = size.current;
    if (sky.current) sky.current.style.opacity = v > 0 ? "1" : "0"; if (flatSky.current) flatSky.current.style.opacity = ramp(v, 0.80, 0.885).toFixed(3);
    if (title.current) { const o = ramp(v, 0.205, 0.235) * (1 - ramp(v, 0.80, 0.835)); const early = v === 0 && ready.current; title.current.style.opacity = early ? ".01" : o.toFixed(3); title.current.style.visibility = o < 0.004 && !early ? "hidden" : "visible"; }
    // before its turn the heap already lies in place, all but invisible: painted while the scene before it rests, not in the middle of the glide
    if (heap.current) { const y = v > 0 ? under(v) : 0; heap.current.style.transform = `translate3d(-50%,${(y * 100).toFixed(2)}%,0)`; heap.current.style.opacity = v > 0 ? "1" : ".01"; }
    [...(rounds.current?.children ?? [])].forEach((li, k) => {
      const q = (v - ROUND(k)) / 0.2, talk = li.children[0] as HTMLElement, fact = li.children[1] as HTMLElement; const inn = 1 - clamp01((q + 0.04) / 0.27), out = clamp01((q - 0.36) / 0.36); const seen = v > 0 && q > -0.04 && q < 0.8;
      const early = !k && v === 0 && ready.current; talk.style.visibility = seen || early ? "visible" : "hidden"; talk.style.opacity = early ? ".01" : "1"; if (seen) blow(letters.current[k] ?? [], out, inn, t, ramp(q, 0.24, 0.36), W, H, left, hand.current, tops[k]!);
      // the fact has weight: it falls straight, lands once and does not move again
      const f = clamp01((q - 0.63) / 0.14), land = clamp01((q - 0.77) / 0.06), go = clamp01((q - (k === 2 ? 0.985 : 0.94)) / 0.10); const y = -H * 0.27 * (1 - f * f) - Math.sin(land * Math.PI) * 5 + H * 0.62 * go * go, o = ramp(q, 0.635, 0.70) * (1 - ramp(go, 0.55, 1));
      fact.style.transform = `translate3d(0,${y.toFixed(1)}px,0)`; fact.style.opacity = o.toFixed(3); fact.style.visibility = o < 0.004 ? "hidden" : "visible";
    });
  };
  // The clock starts where the thrown grain used to end (0.2); before the scene is reached its pin is clear, over the haze that ends the last one.
  useStage(root, (q, seen) => { const v = q <= 0 ? 0 : 0.2 + 0.70 * Math.min(1, q / 0.86); if (v !== p.current) rolled.current = performance.now(); p.current = v; if (pin.current && !calm) { const o = 1 - ramp(q, 0.77, 0.90); pin.current.style.opacity = o.toFixed(3); pin.current.style.visibility = q >= 0.9 ? "hidden" : "visible"; } on.current = seen; wake.current(); }, true);

  useEffect(() => {
    const box = pin.current, h = host.current; if (!box || !h || !settled({ phone, still: calm })) return; let dead = false, raf = 0, clean = () => {}; let gl: Air | null = null;
    const measure = () => { const r = box.getBoundingClientRect(), lis = [...(rounds.current?.children ?? [])]; size.current = { w: r.width, h: r.height, left: lis[0] ? lis[0].getBoundingClientRect().left - r.left : 0, tops: lis.map((li) => li.children[0]!.getBoundingClientRect().top - r.top) }; letters.current = calm ? [] : lis.map((li) => gather(li.children[0] as HTMLElement)); };
    // words and grain are drawn together, in the frame that scrolled. When the page rests, sixty pictures a second are plenty for the wind
    let last = 0; const draw = () => {
      cancelAnimationFrame(raf); raf = 0; const v = p.current, now = frameTime(), fade = Math.exp(-Math.min(100, Math.max(0, now - last)) / 110); last = now; hand.current.vx *= fade; hand.current.vy *= fade; if (!calm) paint(v, now / 1000); if (!on.current && !calm) return;
      const busy = gl?.frame(v, now, calm ? 0 : under(v) * BAND, calm) ?? false; if (calm ? false : busy || (v >= 0.2 && v < 0.86)) raf = requestAnimationFrame(loop);
    }, loop = () => { raf = 0; if (performance.now() - rolled.current > 160 && frameTime() - last < 15) raf = requestAnimationFrame(loop); else draw(); };
    wake.current = draw; draw();
    const move = (e: PointerEvent) => { if (e.pointerType !== "mouse") return; const r = box.getBoundingClientRect(), a = hand.current, x = e.clientX - r.left, y = e.clientY - r.top; const g = Math.min(1, Math.max(-1, a.vx + (a.x < -9000 ? 0 : (x - a.x) / 60))), k = Math.min(1, Math.max(-1, a.vy - (a.x < -9000 ? 0 : (y - a.y) / 60))); a.vx = g; a.vy = k; a.x = x; a.y = y; if (gl) gl.hand = { x: (x / r.width) * 2 - 1, y: 1 - (y / r.height) * 2, vx: g, vy: k }; };
    window.addEventListener("pointermove", move, { passive: true });
    const start = async () => {
      await document.fonts.ready; if (dead) return; measure(); wake.current();
      const kit = await Promise.all([import("../../lib/grains"), import("./engine")]).catch(() => null); if (dead) return; if (!kit) { setFlat(true); return; } const [{ Lens }, { Air }] = kit; const lens = await Lens.open(h, undefined, () => { if (!dead) setTry((n) => (n < 3 ? n + 1 : n)); }); if (dead) { lens?.dispose(); return; } if (!lens) { setFlat(true); return; }
      const a = new Air(lens, phone); clean = () => a.dispose(); try { await a.load(); } catch { if (!dead) setFlat(true); return; } if (dead) return; gl = a; air.current = a; a.fit(box.clientWidth, box.clientHeight); if (!on.current && !calm) a.rehearse(0.5); wake.current();
    };
    // the letters are drawn once, all but invisible, while the scene before them rests: the first sight of them must not hold up the glide
    let early = 0; const show = () => { if (dead || calm || ready.current || p.current > 0) return; if (on.current && letters.current.length && resting(180)) { ready.current = true; for (const l of letters.current[0]!) l.soft.style.opacity = ".5"; paint(0, 0); } else early = window.setTimeout(show, 90); }; show(); const unready = calm ? (void start(), () => {}) : prepare(root.current!, start);
    let bw = box.clientWidth, bh = box.clientHeight; const ro = new ResizeObserver(() => { if (Math.abs(box.clientWidth - bw) < 1 && Math.abs(box.clientHeight - bh) < (phone ? 90 : 1)) return; bw = box.clientWidth; bh = box.clientHeight; measure(); gl?.fit(bw, bh); wake.current(); }); ro.observe(box);
    return () => { dead = true; clearTimeout(early); ready.current = false; unready(); wake.current = () => {}; cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener("pointermove", move); clean(); air.current = null; };
  }, [calm, phone, flat, tries]);

  return (
    <section id="winnow" data-rest={REST} ref={root} className={`g-stage ${css.stage} ${calm ? css.calm : ""}`} aria-labelledby="winnow-title">
      <div key={calm ? "calm" : "moving"} ref={pin} className={calm ? css.plain : `g-pin ${css.pin}`}>
        <div ref={sky} className={css.sky} /><div ref={flatSky} className={css.flat} />
        {calm ? null : (
          <div className="g-sr">
            <h2 id="winnow-title">{HEAD}</h2><p>{WHY}</p>
            <ol>{says.map((s) => <li key={s.hearsay}>Hearsay: “{s.hearsay}” What has weight: {s.fact}. {s.note}. {s.status}.</li>)}</ol>
          </div>
        )}
        <div className={`g-wrap ${css.words}`} aria-hidden={!calm}>
          <div ref={title} className={css.title}>
            {calm ? <h2 id="winnow-title">{HEAD}</h2> : <p className={css.head}>{HEAD}</p>}
            <p>{WHY}</p>
          </div>
          <ol ref={rounds} className={css.rounds}>
            {says.map((s) => (
              <li key={s.hearsay}>
                <p className={`g-display ${css.talk}`}><Hearsay>{s.hearsay}</Hearsay></p>
                <div className={css.fact}>
                  <p className={`g-display ${css.figure}`}>{s.fact}</p>
                  <p className={`g-lead ${css.note}`}>{s.note}</p>
                  <span className="g-status" data-kind={s.kind}>{s.status}</span>
                </div>
              </li>
            ))}
          </ol>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- a fixed plate the canvas is registered to */}
        <img ref={heap} className={css.heap} src="/grain/winnow/heap.webp" alt="" loading="lazy" decoding="async" />
        <div ref={host} className={css.host} />
      </div>
      {calm ? null : <Stops at={REST} hold={FACTS} />}
    </section>
  );
}
