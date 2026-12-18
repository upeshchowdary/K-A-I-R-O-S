"use client";
/**
 * The workspace ground: the band of sky behind the top of every page.
 * - Sky: its tint follows the sun at the farm right now (night, blue hour, sunrise/sunset warmth, day), so the
 *   page quietly tells the time of day; the light sits where the sun is (east on the left, west on the right).
 * - Land: contour lines of the real Krishna delta terrain (Copernicus DEM GLO-30, public/story/v2/delta-height.png),
 *   each section showing its own window of the delta, index lines heavier, the way a survey sheet is drawn.
 *   Fades out before the content; drifts with scroll only in full motion.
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
  [10, [236, 241, 246]],
  [30, [232, 242, 250]],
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

/** Marching squares over the height field; every fifth level is an index contour. */
function drawContours(cv: HTMLCanvasElement, dem: Height, win: [number, number, number]) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const ctx = cv.getContext("2d");
  if (!ctx) return;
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
  // levels at even quantiles of this window, so a flat stretch and a hilly one both get an even sheet of lines
  const sorted = Float32Array.from(v).sort();
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
  const levels = 18;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let l = 1; l < levels; l++) {
    const th = q(0.02 + (l / levels) * 0.96);
    const index = l % 5 === 0;
    ctx.beginPath();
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
        const seg = (p: [number, number], q: [number, number]) => { ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); };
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
    ctx.strokeStyle = index ? "rgba(28, 46, 36, 0.11)" : "rgba(28, 46, 36, 0.05)";
    ctx.lineWidth = index ? 1 : 0.8;
    ctx.stroke();
  }
}

export function WsGround() {
  const pathname = usePathname();
  const group = matchRoute(pathname)?.def.group ?? "today";
  const ref = useRef<HTMLDivElement>(null);
  const land = useRef<HTMLCanvasElement>(null);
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
    const draw = () => { if (dem) { drawContours(cv, dem, win); setDrawn(true); } };
    void loadDem().then((h) => { if (alive) { dem = h; draw(); } });
    const onResize = () => { window.clearTimeout(t); t = window.setTimeout(draw, 160); };
    window.addEventListener("resize", onResize);
    return () => { alive = false; window.removeEventListener("resize", onResize); window.clearTimeout(t); };
  }, [group]);

  // scroll: the land drifts at a third of the scroll speed (full motion only)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (document.documentElement.dataset.motion !== "full") { el.style.removeProperty("--drift"); return; }
        el.style.setProperty("--drift", `${Math.min(window.scrollY, 700) * 0.33}px`);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); };
  }, []);

  return (
    <div ref={ref} className="ws-ground" data-group={group} data-drawn={drawn || undefined} aria-hidden>
      <div className="wg-sky" />
      <canvas ref={land} className="wg-land" />
      <div className="wg-grain" />
    </div>
  );
}
