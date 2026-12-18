"use client";
/**
 * The workspace ground: a fixed layer of sky and land behind every page, visible from top to bottom.
 * - Sky: its tint follows the sun at the farm right now (night, blue hour, sunrise/sunset warmth, day), so the
 *   page quietly tells the time of day; the light sits where the sun is (east on the left, west on the right).
 * - Land: contour lines of the real Krishna delta terrain (Copernicus DEM GLO-30, public/story/v2/delta-height.png),
 *   each section showing its own window of the delta, index lines heavier, the way a survey sheet is drawn.
 *   Fades out before the content; drifts with scroll only in full motion.
 * - Light: the same terrain is lit by the sun where it stands at the farm right now. A soft hill-shade, and the
 *   contours drawn as Tanaka's illuminated contours (1950): lines on slopes that face the sun are light, lines on
 *   slopes turned away are dark, so the plain reads as relief. The light swings from east to west through the day
 *   and drops to a faint moonless relief at night. Nothing in it is invented: DEM heights and solar position only.
 * - Grain: a fine print texture so the white never reads as flat screen.
 * Purely decorative and aria-hidden; nothing here carries data the page does not already show.
 */
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { matchRoute } from "@/lib/route-map";
import { DEFAULT_POINT } from "@/lib/weather";

/** Solar altitude and azimuth (degrees; azimuth from south, positive west). Low-precision almanac formula. */
export function sunAt(date: Date, lat: number, lon: number): { alt: number; az: number } {
  const r = Math.PI / 180;
  const d = date.getTime() / 86400000 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * r;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r;
  const e = (23.439 - 0.00000036 * d) * r;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const gmst = (((18.697374558 + 24.06570982441908 * d) % 24) + 24) % 24;
  const H = (gmst * 15 + lon) * r - ra;
  const phi = lat * r;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { alt: alt / r, az: az / r };
}

type RGB = [number, number, number];
// sky tints by solar altitude: night, blue hour, horizon warmth, low morning blue, high day
const STOPS: [number, RGB][] = [
  [-14, [226, 231, 240]],
  [-5, [222, 230, 243]],
  [1, [248, 230, 210]],
  [10, [232, 239, 246]],
  [30, [225, 238, 249]],
];
function skyAt(alt: number): RGB {
  let prev = STOPS[0]!;
  if (alt <= prev[0]) return prev[1];
  for (const stop of STOPS.slice(1)) {
    const [a1, c1] = stop;
    const [a0, c0] = prev;
    if (alt <= a1) {
      const t = (alt - a0) / (a1 - a0);
      return [0, 1, 2].map((k) => Math.round(c0[k]! + (c1[k]! - c0[k]!) * t)) as RGB;
    }
    prev = stop;
  }
  return prev[1];
}

type Height = { w: number; h: number; v: Float32Array };
let demPromise: Promise<Height | null> | null = null;
/** The delta heightmap, lightly blurred so the plain's sensor noise does not scribble; loaded once. */
function loadDem(): Promise<Height | null> {
  demPromise ??= new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement("canvas");
      c.width = w; c.height = h;
      const g = c.getContext("2d", { willReadFrequently: true });
      if (!g) return resolve(null);
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, w, h).data;
      // square root spreads the flat delta's low heights so the plain gets contours, not only the hills
      const raw = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) raw[i] = Math.sqrt((px[i * 4] ?? 0) / 255);
      const v = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let sum = 0, n = 0;
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
          const xx = x + i, yy = y + j;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          sum += raw[yy * w + xx] ?? 0; n++;
        }
        v[y * w + x] = sum / n;
      }
      resolve({ w, h, v });
    };
    img.onerror = () => resolve(null);
    img.src = "/story/v2/delta-height.png";
  });
  return demPromise;
}

/** Which part of the delta each section shows: left and top edge and width, as fractions of the heightmap. */
const WINDOWS: Record<string, [number, number, number]> = {
  today: [0.05, 0.08, 0.55], farm: [0.3, 0.3, 0.45], maps: [0.1, 0.1, 0.5], markets: [0.42, 0.12, 0.52],
  money: [0.18, 0.4, 0.5], inputs: [0.45, 0.42, 0.5], ask: [0.25, 0.05, 0.5], more: [0.0, 0.35, 0.6], public: [0.2, 0.2, 0.5],
};

/** Marching squares over the height field; every fifth level is an index contour. Lit by the sun (see above). */
function drawContours(cv: HTMLCanvasElement, dem: Height, win: [number, number, number], sun: { alt: number; az: number }, lit?: HTMLCanvasElement): string | null {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return null;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const ctx = cv.getContext("2d");
  if (!ctx) return null;
  // the sun-facing lines alone, in opaque white at half resolution: the mask the glint runs through
  const lc = lit?.getContext("2d") ?? null;
  if (lit && lc) { lit.width = Math.round(w / 2); lit.height = Math.round(h / 2); lc.setTransform(0.5, 0, 0, 0.5, 0, 0); lc.clearRect(0, 0, w, h); lc.lineCap = "round"; lc.strokeStyle = "#fff"; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const cell = 8, cols = Math.ceil(w / cell) + 1, rows = Math.ceil(h / cell) + 1;
  // map the band onto its window of the heightmap, keeping the terrain's aspect, and sample bilinearly
  const wx = win[0] * dem.w, wy = win[1] * dem.h, ww = win[2] * dem.w, k = ww / w;
  const f = (x: number, y: number) => {
    const fx = Math.min(dem.w - 1.001, wx + x * k), fy = Math.min(dem.h - 1.001, wy + y * k);
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, i = y0 * dem.w + x0;
    const a = dem.v[i] ?? 0, b = dem.v[i + 1] ?? 0, c = dem.v[i + dem.w] ?? 0, d = dem.v[i + dem.w + 1] ?? 0;
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
  const v = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) v[j * cols + i] = f(i * cell, j * cell);
  const at = (i: number, j: number) => v[j * cols + i] ?? 0;

  // ── light: the sun's side on screen matches the sky's light (west to the right); the light falls from above
  const r = Math.PI / 180;
  const night = sun.alt < -4;
  const alt = Math.max(14, Math.min(55, sun.alt)) * r; // a low sun rakes, a high one flattens; clamp to keep relief legible
  const lx = Math.sin(sun.az * r) * 0.9, ly = -0.62, ln = Math.hypot(lx, ly) || 1;
  const L = [(lx / ln) * Math.cos(alt), (ly / ln) * Math.cos(alt), Math.sin(alt)] as const;
  const strength = night ? 0.35 : sun.alt < 8 ? 1.15 : 1;
  const gx = new Float32Array(cols * rows), gy = new Float32Array(cols * rows), mags: number[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = (at(Math.min(cols - 1, i + 1), j) - at(Math.max(0, i - 1), j)) / 2;
    const y = (at(i, Math.min(rows - 1, j + 1)) - at(i, Math.max(0, j - 1))) / 2;
    gx[j * cols + i] = x; gy[j * cols + i] = y; mags.push(Math.hypot(x, y));
  }
  mags.sort((a, b) => a - b);
  const p90 = mags[Math.floor(mags.length * 0.9)] || 1e-6, p50 = mags[Math.floor(mags.length * 0.5)] || 1e-6;
  const exag = Math.tan(32 * r) / p90; // the steepest tenth of this window tilts about 32 degrees
  // hill-shade on a cell-sized image, scaled up smoothly
  const shade = document.createElement("canvas");
  shade.width = cols; shade.height = rows;
  const sg = shade.getContext("2d");
  if (sg) {
    const img = sg.createImageData(cols, rows);
    for (let n = 0; n < cols * rows; n++) {
      const nx = -gx[n]! * exag, ny = -gy[n]! * exag, nl = Math.hypot(nx, ny, 1);
      const diff = ((nx * L[0] + ny * L[1] + L[2]) / nl - L[2]) * strength;
      const o = n * 4;
      // soft-clipped so a steep valley wall cannot turn into a smudge; shadow stays a whisper, light a little brighter
      const amt = Math.tanh(Math.abs(diff) * 2.2);
      if (diff < 0) { img.data[o] = 20; img.data[o + 1] = 40; img.data[o + 2] = 31; img.data[o + 3] = amt * 0.075 * 255; }
      else { img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; img.data[o + 3] = amt * 0.55 * 255; }
    }
    sg.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(shade, 0, 0, cols * cell, rows * cell);
  }
  /** how squarely a slope faces the light, -1 to 1, damped on near-flat ground where the direction is noise */
  const facing = (i: number, j: number) => {
    const n = j * cols + i, x = gx[n]!, y = gy[n]!, m = Math.hypot(x, y);
    if (m < 1e-9) return 0;
    return ((-x / m) * (lx / ln) + (-y / m) * (ly / ln)) * Math.min(1, m / p50);
  };
  const BINS = 7;
  // levels at even quantiles of this window, so a flat stretch and a hilly one both get an even sheet of lines
  const sorted = Float32Array.from(v).sort();
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
  const levels = 18;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let l = 1; l < levels; l++) {
    const th = q(0.02 + (l / levels) * 0.96);
    const index = l % 5 === 0;
    const paths = Array.from({ length: BINS }, () => new Path2D());
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
        const k = (a > th ? 8 : 0) | (b > th ? 4 : 0) | (c > th ? 2 : 0) | (d > th ? 1 : 0);
        if (k === 0 || k === 15) continue;
        const x = i * cell, y = j * cell;
        const top: [number, number] = [x + cell * ((th - a) / (b - a)), y];
        const right: [number, number] = [x + cell, y + cell * ((th - b) / (c - b))];
        const bottom: [number, number] = [x + cell * ((th - d) / (c - d)), y + cell];
        const left: [number, number] = [x, y + cell * ((th - a) / (d - a))];
        const path = paths[Math.round(((facing(i, j) + 1) / 2) * (BINS - 1))]!;
        const seg = (p: [number, number], q: [number, number]) => { path.moveTo(p[0], p[1]); path.lineTo(q[0], q[1]); };
        switch (k) {
          case 1: case 14: seg(left, bottom); break;
          case 2: case 13: seg(bottom, right); break;
          case 3: case 12: seg(left, right); break;
          case 4: case 11: seg(top, right); break;
          case 6: case 9: seg(top, bottom); break;
          case 7: case 8: seg(left, top); break;
          case 5: seg(left, top); seg(bottom, right); break;
          case 10: seg(top, right); seg(left, bottom); break;
        }
      }
    }
    // Tanaka: away from the sun in ink, toward it in white; index lines a step heavier
    paths.forEach((path, b) => {
      const t = (b / (BINS - 1)) * 2 - 1; // -1 away … 1 facing
      const k = Math.abs(t) * strength;
      ctx.strokeStyle = t < 0
        ? `rgba(28, 46, 36, ${((index ? 0.15 : 0.08) + k * (index ? 0.13 : 0.09)).toFixed(3)})`
        : `rgba(255, 255, 255, ${Math.min(1, (index ? 0.55 : 0.38) + k * 0.5).toFixed(3)})`;
      ctx.lineWidth = (index ? 1.25 : 0.95) + (t > 0 ? 0.3 : 0);
      ctx.stroke(path);
      if (lc && t > 0.2) { lc.lineWidth = index ? 3 : 2.2; lc.stroke(path); }
    });
  }
  return lit && lc ? lit.toDataURL("image/png") : null;
}

export function WsGround() {
  const pathname = usePathname();
  const group = matchRoute(pathname)?.def.group ?? "today";
  const ref = useRef<HTMLDivElement>(null);
  const land = useRef<HTMLCanvasElement>(null);
  const glint = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState(false);

  // sky: follow the sun at the farm, re-checked every five minutes
  useEffect(() => {
    const set = () => {
      const el = ref.current;
      if (!el) return;
      const { alt, az } = sunAt(new Date(), DEFAULT_POINT.lat, DEFAULT_POINT.lon);
      const [r, g, b] = skyAt(alt);
      el.style.setProperty("--sky", `rgb(${r} ${g} ${b})`);
      el.style.setProperty("--sun-x", `${Math.max(6, Math.min(94, 50 + (az / 230) * 100)).toFixed(1)}%`);
      // the light is strongest a little after sunrise and before sunset, gone at night
      el.style.setProperty("--sun-a", alt <= -4 ? "0" : (Math.min(1, (alt + 4) / 14) * (alt > 40 ? 0.55 : 0.8)).toFixed(2));
      el.dataset.phase = alt < -4 ? "night" : alt < 8 ? "low" : "day";
    };
    set();
    const id = window.setInterval(set, 300000);
    return () => window.clearInterval(id);
  }, []);

  // land: redraw for each section and on resize
  useEffect(() => {
    const cv = land.current;
    if (!cv) return;
    let t = 0;
    let alive = true;
    const win = WINDOWS[group] ?? WINDOWS.today!;
    let dem: Height | null = null;
    const lit = document.createElement("canvas");
    const draw = () => {
      if (!dem) return;
      const sun = sunAt(new Date(), DEFAULT_POINT.lat, DEFAULT_POINT.lon);
      const mask = drawContours(cv, dem, win, sun, lit);
      const g = glint.current;
      if (g && mask) {
        g.style.setProperty("--lines", `url(${mask})`);
        // the glint runs away from the sun: from the left in the morning, from the right in the afternoon
        g.dataset.from = sun.az > 0 ? "right" : "left";
      }
      setDrawn(true);
    };
    void loadDem().then((h) => { if (alive) { dem = h; draw(); } });
    const onResize = () => { window.clearTimeout(t); t = window.setTimeout(draw, 160); };
    window.addEventListener("resize", onResize);
    // the light moves with the sun: relight every five minutes, as the sky does
    const relight = window.setInterval(() => { if (!document.hidden) draw(); }, 300000);
    return () => { alive = false; window.removeEventListener("resize", onResize); window.clearTimeout(t); window.clearInterval(relight); };
  }, [group]);

  // scroll: the ground is fixed behind the page; the land rises a little as you scroll, like a far layer (full motion only)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (document.documentElement.dataset.motion !== "full") { el.style.removeProperty("--drift"); return; }
        el.style.setProperty("--drift", `${(-Math.min(window.scrollY, 1600) * 0.04).toFixed(1)}px`);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); };
  }, []);

  // depth: the relief shifts a few pixels against the pointer, as a layer under the page would (mouse, full motion)
  useEffect(() => {
    const el = ref.current;
    if (!el || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let raf = 0, x = 0, y = 0;
    const onMove = (e: PointerEvent) => {
      x = e.clientX / window.innerWidth - 0.5; y = e.clientY / window.innerHeight - 0.5;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (document.documentElement.dataset.motion !== "full") { el.style.removeProperty("--px"); el.style.removeProperty("--py"); return; }
        el.style.setProperty("--px", x.toFixed(3)); el.style.setProperty("--py", y.toFixed(3));
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(raf); };
  }, []);

  return (
    <div ref={ref} className="ws-ground" data-group={group} data-drawn={drawn || undefined} aria-hidden>
      <div className="wg-sky" />
      <div className="wg-depth">
        <div className="wg-drift">
          <canvas ref={land} className="wg-land" />
          <div ref={glint} className="wg-glint"><i /></div>
        </div>
      </div>
      <div className="wg-grain" />
    </div>
  );
}
