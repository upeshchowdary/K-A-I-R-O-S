"use client";
import { useEffect, useRef, useState } from "react";
import { clamp01, frameTime, gsap, mix, ramp, settled, usePhone, useStage, useStill, windowed } from "../../lib/stage";
import { prepare } from "../../lib/prepare";
import { pick, project, shot, view, type View } from "./camera";
import { grid, heightAt, inside, read, type Data } from "./readings";
import { Stops } from "../../ui";
import type { Land, Veil, Weather } from "./scene";
import s from "./delta.module.css";

const DIR = "/grain/delta/", REST = "0.26 0.52 0.77";
type Spot = readonly [x: number, z: number];
/** Three even fields the page reads by itself, found in the index data: a dense crop, a cut field, one in between. Km from the centre. */
const STOPS: Record<"wide" | "tall", readonly [Spot, Spot, Spot]> = { wide: [[1.835, 6.054], [2.699, 4.979], [1.411, 4.226]], tall: [[1.704, 5.37], [2.861, 5.171], [1.446, 4.192]] };
/** The still picture: the swath edge half way, photograph on one side and crop health on the other. */
const STILL = { p: 0.497, wide: [1600, 1000], tall: [760, 1645], spot: { wide: [1.582, 1.624], tall: [1.346, 2.125] } } as const;
/** When each text is up. */
const TEXT = [[0.15, 0.37], [0.435, 0.6], [0.655, 0.875]] as const;
const NONE: Veil = { x: 0, y: 0, rx: 1, ry: 1, k: 0 };

const opens = (p: number, a: number, b: number) => Math.pow(1 - clamp01((p - a) / (b - a)), 2.1);
const shuts = (p: number, a: number, b: number) => Math.pow(clamp01((p - a) / (b - a)), 2.1);
function weather(p: number, veils: readonly Veil[]): Weather {
  return {
    solid: Math.max(1 - ramp(p, 0.004, 0.034), ramp(p, 0.968, 0.996)),
    tau: [7 * (opens(p, 0, 0.1) + shuts(p, 0.89, 0.99)), 7 * (opens(p, 0.01, 0.135) + shuts(p, 0.88, 0.985)), 6 * (opens(p, 0.02, 0.18) + shuts(p, 0.865, 0.98))],
    ground: mix(1, 0.52, ramp(p, 0.06, 0.24)) * mix(1, 0.12, ramp(p, 0.3, 0.54)),
    front: p < 0.4 ? -99 : mix(-6, 11.6, clamp01((p - 0.405) / 0.205)), veils,
  };
}
function visit(p: number, stops: readonly [Spot, Spot, Spot]): Spot { const t = clamp01((p - 0.655) / 0.205) * 3, i = Math.min(2, Math.floor(t)), a = stops[Math.max(0, i - 1)]!, b = stops[i]!, k = i ? ramp(t - i, 0, 0.36) : 1; return [mix(a[0], b[0], k), mix(a[1], b[1], k)]; }
const HEALTH = (v: number) => (v < 0.25 ? "bare or cut" : v < 0.45 ? "thin" : v < 0.62 ? "fair" : "growing well");
const LEAF = (v: number) => (v < 0 ? "dry" : v < 0.2 ? "low" : v < 0.4 ? "fair" : "good");
const set = (n: HTMLElement | null, t: string) => { if (n && n.textContent !== t) n.textContent = t; };

export function Delta() {
  const root = useRef<HTMLElement>(null), pin = useRef<HTMLDivElement>(null), sky = useRef<HTMLDivElement>(null), out = useRef<HTMLDivElement>(null), ring = useRef<HTMLButtonElement>(null), line = useRef<HTMLDivElement>(null), credit = useRef<HTMLParagraphElement>(null), said = useRef<HTMLParagraphElement>(null);
  const a = useRef<HTMLDivElement>(null), b = useRef<HTMLDivElement>(null), c = useRef<HTMLDivElement>(null), health = useRef<HTMLElement>(null), leaf = useRef<HTMLElement>(null), healthIs = useRef<HTMLElement>(null), leafIs = useRef<HTMLElement>(null), place = useRef<HTMLParagraphElement>(null), at = useRef<HTMLParagraphElement>(null);
  const still = useStill(), tall = usePhone(); const [noGL, setNoGL] = useState(false), [tries, setTry] = useState(0); /* the phone took the graphics away: ask again before the still picture, which is shorter and would move the page */ const calm = still || noGL, kind = tall ? "tall" : "wide";
  const live = useRef({ p: 0, on: false, wake: () => {} });
  useStage(root, (p, on) => { live.current.p = p; live.current.on = on; live.current.wake(); }, !calm);

  useEffect(() => {
    const el = root.current, box = pin.current, host = sky.current; if (!el || !box || !host || !settled({ phone: tall, still })) return;
    const L = live.current, texts = [a.current, b.current, c.current] as const, [Pw, Ph] = STILL[kind];
    let dead = false, land: Land | null = null, data: Data | null = null, v: View | null = null, running = false, last = 0, time = 40, drawn = 0, slow = 0;
    let p = calm ? STILL.p : L.p, shown = calm ? 1 : 0, W = 1, H = 1, fw = 1, fh = 1, level = Math.min(devicePixelRatio || 1, 1.25);
    /** Who holds the marker: the mouse (a place on screen), a tap or the keys (a place on the ground), or nobody, and then the scroll does. */
    let mouse: { x: number; y: number; p: number } | null = null, held: { spot: Spot; p: number } | null = null, spot: Spot | null = null;
    const canvas = noGL ? null : document.createElement("canvas"); if (canvas) { canvas.className = s.canvas!; host.prepend(canvas); }

    /** Where the words stand, asked once: asking in the middle of a flight makes the browser lay out the page again for every frame. */
    const spots = new Map<HTMLElement, { x0: number; x1: number; y0: number; y1: number }>(), shift = [0, 0, 0]; let tag = { x: 0, y: 0, w: 0 }, note = { x: 0, w: 0 };
    const measure = () => {
      W = host.clientWidth || 1; H = host.clientHeight || 1; const k = Math.max(W / Pw, H / Ph); fw = noGL ? Pw * k : W; fh = noGL ? Ph * k : H; const r = box.getBoundingClientRect(), o = out.current, f = credit.current; if (o) tag = { x: o.offsetLeft, y: o.offsetTop, w: o.offsetWidth }; if (f) note = { x: f.offsetLeft, w: f.offsetWidth };
      [...texts, o].forEach((n, i) => { if (!n) return; const q = [...n.querySelectorAll<HTMLElement>("h2,h3,p,dl,.g-status")].map((e) => e.getBoundingClientRect()), up = r.top + (shift[i] ?? 0); spots.set(n, { x0: Math.min(...q.map((e) => e.left)) - r.left, x1: Math.max(...q.map((e) => e.right)) - r.left, y0: Math.min(...q.map((e) => e.top)) - up, y1: Math.max(...q.map((e) => e.bottom)) - up }); });
      land?.size(W, H, level);
    };
    const ground = (x: number, y: number): Spot | null => { const g = v && pick(v, ((x - W / 2) * 2) / fw, ((H / 2 - y) * 2) / fh, (i, j) => heightAt(data, i, j)); return g && inside(g[0], g[2]) ? [g[0], g[2]] : null; };
    const behind = (n: HTMLElement | null, k: number, fx: number, fy: number): Veil => {
      const at = n && spots.get(n); if (!n || !at || k < 0.002) return NONE; const { x0, x1, y0, y1 } = at, up = shift[texts.indexOf(n as HTMLDivElement)] ?? 0; return { x: x0 + (x1 - x0) * 0.4, y: (y0 + y1) / 2 + up, rx: (x1 - x0) * fx + 40, ry: (y1 - y0) / 2 + H * fy, k };
    };
    const veils = (): Veil[] => {
      if (calm) return [behind(texts[0], 0.95, tall ? 0.8 : 0.72, tall ? 0.07 : 0.12), NONE, { x: W / 2, y: H + H * 0.02, rx: W * 5, ry: H * 0.13, k: 16 }];
      const w = TEXT.map(([x, y], i) => windowed(p, x, y, i ? 0.025 : 0.03)), i = w.indexOf(Math.max(...w)), f = credit.current;
      return [behind(texts[i] ?? null, w[i]! * 0.88, tall ? 0.8 : 0.72, tall ? 0.07 : 0.12), behind(out.current, w[2]! * (tall ? 1.15 : 0.95), tall ? 0.9 : 0.72, tall ? 0.05 : 0.1), f ? { x: note.x + note.w * 0.55, y: H - 6, rx: note.w * 0.72, ry: 58, k: windowed(p, 0.13, 0.9, 0.03) * 0.7 } : NONE];
    };

    /** The ring lies on the field; a rule runs from the figures to it; the figures are that pixel's. */
    const mark = (dt = 1e4) => {
      const r = ring.current, l = line.current, o = out.current; if (!v || !data || !r || !l || !o) return; const show = calm ? 1 : windowed(p, 0.655, 0.875, 0.015) * shown, off = show < 0.004;
      for (const n of [r, l, o]) { n.style.opacity = show.toFixed(3); n.style.visibility = off ? "hidden" : "visible"; } if (off) { spot = null; return; }
      if (mouse && Math.abs(p - mouse.p) > 0.03) mouse = null; if (held && Math.abs(p - held.p) > 0.03) held = null;
      const want: Spot = (mouse && ground(mouse.x, mouse.y)) ?? held?.spot ?? (calm ? STILL.spot[kind] : visit(p, STOPS[kind])), k = spot ? 1 - Math.exp(-dt / (mouse ? 28 : 110)) : 1; spot = spot ? [mix(spot[0], want[0], k), mix(spot[1], want[1], k)] : want;
      const y = heightAt(data, ...spot), [nx, ny] = project(v, [spot[0], y, spot[1]]), sx = W / 2 + (nx * fw) / 2, sy = H / 2 - (ny * fh) / 2, up = v.pos[1] - y, tilt = up / Math.hypot(v.pos[0] - spot[0], up, v.pos[2] - spot[1]);
      r.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) scale(1,${tilt.toFixed(3)})`;
      const x0 = tag.x, y0 = tag.y, x1 = x0 + tag.w, fx = sy < y0 - 20 ? Math.min(x1, Math.max(x0, sx)) : x1, len = Math.max(0, Math.hypot(sx - fx, sy - y0) - 14);
      l.style.transform = `translate(${fx.toFixed(1)}px,${y0}px) rotate(${Math.atan2(sy - y0, sx - fx).toFixed(4)}rad) scaleX(${len.toFixed(1)})`;
      const g = read(data, spot[0], spot[1]); set(health.current, g.field ? g.health.toFixed(2) : "None"); set(leaf.current, g.field ? g.water.toFixed(2).replace("-", "−") : "None"); set(healthIs.current, g.field ? HEALTH(g.health) : "not a field"); set(leafIs.current, g.field ? `, ${LEAF(g.water)}` : ""); set(place.current, g.place); set(at.current, g.at);
    };
    const paint = (dt?: number) => {
      v = view(shot(p, tall), noGL ? Pw / Ph : W / H); const w = weather(p, veils()); if (calm) { w.solid = 0; w.tau = [0, 0, 0]; w.ground = 0.16; } else w.solid = Math.max(w.solid, 1 - shown);
      land?.draw(v, w, time);
      if (!calm) { texts.forEach((t, i) => { if (!t) return; const [x, y] = TEXT[i]!, q = windowed(p, x, y, 0.021), up = (shift[i] = (1 - q) * (p < (x + y) / 2 ? 28 : -28)); t.style.opacity = q.toFixed(3); t.style.transform = `translateY(${up.toFixed(1)}px)`; t.style.visibility = q < 0.004 ? "hidden" : "visible"; }); if (credit.current) credit.current.style.opacity = (windowed(p, 0.13, 0.9, 0.03) * shown).toFixed(3); }
      mark(dt);
    };
    const tick = () => {
      if (land && !land.free()) return; const now = frameTime(), dt = Math.min(80, now - last), gap = L.p - p; last = now; p = Math.abs(gap) < 1e-5 ? L.p : p + gap * (1 - Math.exp(-dt / 45)); if (land && shown < 1) shown = Math.min(1, shown + dt / 900);
      const busy = p !== L.p || (land !== null && shown < 1); time += dt / 1000;
      if (!busy && !mouse && now - drawn < 30) return; // at rest only the water and the cloud shadows move, slowly: thirty pictures a second are enough, on any screen
      if (!busy && (p < 0.0005 || p > 0.9995)) return; paint(Math.min(80, now - drawn)); drawn = now;
      // a slow graphics chip gets fewer pixels, not fewer frames; the change waits for a rest, because a new canvas holds up the page for a tenth of a second
      if (land && level > 0.85) { if (busy) slow = dt > 23 ? slow + 1 : Math.max(0, slow - 0.5); else if (slow > 24) { slow = 0; level = Math.max(0.85, level - 0.2); measure(); } }
    };
    const run = () => { const want = L.on && !calm && !document.hidden; if (want === running) return; running = want; if (want) { last = frameTime(); if (Math.abs(L.p - p) > 0.2) p = L.p; gsap.ticker.add(tick); } else gsap.ticker.remove(tick); };

    const load = async () => {
      const kit = tall ? "phone" : "2048", files = ["health-" + kit, "mask-" + kit, "leafwater", "height"], got = []; const code = canvas ? import("./scene") : null;
      for (const f of files) { got.push(await grid(`${DIR}${f}.webp`)); if (dead) return; } const [h, m, l, y] = got; data = { health: h!, mask: m!, leaf: l!, height: y! };
      if (canvas && code) try { const made = await (await code).createLand(canvas, data, { colour: `${DIR}colour-${kit}.webp`, weather: `${DIR}weather.webp` }, tall); if (dead) return made.dispose(); land = made; level = made.ratio(level); } catch { if (!dead) setNoGL(true); return; }
      measure(); paint();
    };
    const unready = prepare(el, load);
    const fit = new ResizeObserver(() => { measure(); paint(); }); fit.observe(host); void document.fonts.ready.then(() => { if (!dead) { measure(); paint(); } });

    const open = () => data !== null && (calm || (p > 0.645 && p < 0.885));
    const aim = (e: PointerEvent) => {
      const r = host.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; if (!open() || y > H || (x < tag.x + tag.w + 16 && y > tag.y - 16)) return;
      if (e.pointerType === "mouse") { mouse = { x, y, p }; held = null; } else { const g = ground(x, y); if (g) held = { spot: g, p }; } if (calm) mark();
    };
    const move = (e: PointerEvent) => { box.toggleAttribute("data-aim", open()); if (e.pointerType === "mouse" || e.buttons) aim(e); }, leave = () => { mouse = null; if (calm) mark(); };
    const keys = (e: KeyboardEvent) => {
      const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, readonly [number, number]>)[e.key]; if (e.key === "Escape") { held = null; if (calm) mark(); } if (!d || !v || !spot) return; e.preventDefault();
      const f = Math.hypot(v.fwd[0], v.fwd[2]), fx = v.fwd[0] / f, fz = v.fwd[2] / f, step = e.shiftKey ? 0.5 : 0.1, to: Spot = [spot[0] + (d[0] * -fz + d[1] * fx) * step, spot[1] + (d[0] * fx + d[1] * fz) * step]; if (!inside(...to) || !data) return;
      mouse = null; held = { spot: to, p }; if (calm) mark(); const g = read(data, ...to); set(said.current, g.field ? `${g.place}. Crop health ${g.health.toFixed(2)}, ${HEALTH(g.health)}. Water in the leaf ${LEAF(g.water)}.` : `${g.place}. Not a field.`);
    };
    const knob = ring.current, styled = [...texts, knob, line.current, out.current, credit.current], lost = () => { if (!dead) { if (tries < 3) setTry(tries + 1); else setNoGL(true); } };
    box.addEventListener("pointermove", move); box.addEventListener("pointerdown", aim); box.addEventListener("pointerleave", leave); knob?.addEventListener("keydown", keys); canvas?.addEventListener("webglcontextlost", lost); document.addEventListener("visibilitychange", run);
    L.wake = run; run();
    return () => {
      dead = true; unready(); fit.disconnect(); gsap.ticker.remove(tick); L.wake = () => {}; box.removeEventListener("pointermove", move); box.removeEventListener("pointerdown", aim); box.removeEventListener("pointerleave", leave); knob?.removeEventListener("keydown", keys); document.removeEventListener("visibilitychange", run);
      land?.dispose(); canvas?.remove(); for (const n of styled) n?.removeAttribute("style");
    };
  }, [calm, noGL, tall, kind, still, tries]);

  return (
    <section ref={root} id="delta" data-rest={REST} className={`g-stage ${s.stage}`} data-calm={calm || undefined}>
      <div ref={pin} className={`g-pin ${s.pin}`}>
        <div ref={sky} className={s.sky}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {noGL && <img className={s.canvas} src={`${DIR}still-${kind}.webp`} alt="" width={STILL[kind][0]} height={STILL[kind][1]} />}
        </div>
        <div ref={line} className={s.line} aria-hidden="true" />
        <button ref={ring} type="button" className={s.ring} aria-label="Reading point. The arrow keys move it 100 metres at a time." />
        <div ref={a} className={`${s.copy} ${s.a}`}><h2 className="g-title">This is the Krishna delta on 10 December 2026.</h2><p className="g-lead">Taken by the Sentinel-2 satellite, 786 km up. It comes back every five days.</p></div>
        <div ref={b} className={`${s.copy} ${s.b}`}><h3 className="g-title">Green is a crop still growing. Straw is thin, bare or already cut.</h3></div>
        <div ref={c} className={`${s.copy} ${s.c}`}><h3 className="g-title">Point at any field.</h3><p className="g-lead">Every one of them has a reading, 10 metres to a pixel.</p></div>
        <div ref={out} className={s.out}>
          <dl className="g-num"><div><dt>Crop health, <i ref={healthIs}>waiting</i></dt><dd ref={health}>0.00</dd></div><div><dt>Water in the leaf<i ref={leafIs} /></dt><dd ref={leaf}>0.00</dd></div></dl>
          <p ref={place} className={s.place}>Krishna delta</p><p ref={at} className={`g-num ${s.at}`}>16.480° N, 80.620° E</p><span className="g-status" data-kind="live">Satellite, 10 Dec 2026</span>
        </div>
        <p ref={credit} className={s.credit}>Contains modified Copernicus Sentinel data 2026. Elevation: Copernicus DEM.</p>
        <p ref={said} className="g-sr" aria-live="polite" />
      </div>
      {calm ? null : <Stops at={REST} />}
    </section>
  );
}
