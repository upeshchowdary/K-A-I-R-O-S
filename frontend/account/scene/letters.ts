/**
 * Where grains must lie to write a letter. One unit is the length of a grain. Grains lie along the stroke, neatly at its edge and more
 * loosely inside, as they do when somebody pushes them into a line with a finger.
 */
import { random } from "@/grain/lib/grains";

export interface Spot { x: number; y: number; z: number; yaw: number }
/** A letter with its own name: while the name stays, its grains stay where they are. */
export interface Glyph { key: string; x: number; y: number; spots: Spot[] }
const Q = 9; // mask cells to one grain
const FONT = (px: number) => `700 ${px}px "Archivo Variable", "Archivo Stand-in", sans-serif`;
const pen = () => { const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!; return c; };

const kept = new Map<string, Spot[]>();
/** Spots of one character, from the left end of its baseline; `em` is its size in grains. */
export function draw(ch: string, em: number, gap = 0.34): Spot[] {
  const key = `${ch} ${em.toFixed(2)} ${gap.toFixed(3)}`, old = kept.get(key); if (old) return old;
  const c = pen(), px = em * Q, pad = 6; c.font = FONT(px); const w = Math.ceil(c.measureText(ch).width) + pad * 2, h = Math.ceil(px * 1.25), base = Math.round(px * 0.92); c.canvas.width = w; c.canvas.height = h; c.font = FONT(px); c.fillText(ch, pad, base);
  const px4 = c.getImageData(0, 0, w, h).data, ink = new Uint8Array(w * h); let area = 0; for (let i = 0; i < ink.length; i++) if (px4[i * 4 + 3]! > 127) { ink[i] = 1; area++; }
  // how deep inside the stroke every cell lies (two passes, close enough)
  const deep = new Float32Array(w * h).fill(1e3); for (let i = 0; i < ink.length; i++) if (!ink[i]) deep[i] = 0;
  const near = (i: number, j: number, d: number) => { if (deep[j]! + d < deep[i]!) deep[i] = deep[j]! + d; };
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; near(i, i - 1, 1); near(i, i - w, 1); near(i, i - w - 1, 1.41); near(i, i - w + 1, 1.41); }
  for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; near(i, i + 1, 1); near(i, i + w, 1); near(i, i + w + 1, 1.41); near(i, i + w - 1, 1.41); }
  // the stroke runs across the way the depth changes: gather that way over a small neighbourhood
  const along = (x: number, y: number) => { let xx = 0, yy = 0, xy = 0; const R = Math.max(4, Math.round(Q * 0.8)); for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) { const X = Math.min(w - 2, Math.max(1, x + dx)), Y = Math.min(h - 2, Math.max(1, y + dy)), i = Y * w + X; if (!ink[i]) continue; const gx = deep[i + 1]! - deep[i - 1]!, gy = deep[i + w]! - deep[i - w]!; xx += gx * gx; yy += gy * gy; xy += gx * gy; } return 0.5 * Math.atan2(2 * xy, xx - yy) + Math.PI / 2; };
  const rnd = random(ch.charCodeAt(0) * 131 + Math.round(em * 10)), out: Spot[] = [], cell = new Map<number, Spot[]>(), at = (x: number, y: number) => Math.floor(x / 0.5) * 4096 + Math.floor(y / 0.5);
  const inset = Math.min(1.5, em * Q * 0.012);
  for (let k = 0, tries = area * 1.6; k < tries; k++) {
    const mx = 1 + Math.floor(rnd() * (w - 2)), my = 1 + Math.floor(rnd() * (h - 2)), i = my * w + mx; if (!ink[i] || deep[i]! < inset) continue;
    const x = (mx + rnd() - pad) / Q, y = (base - my - rnd()) / Q; let clash = false, under = 0;
    for (let a = -1; a <= 1 && !clash; a++) for (let b = -1; b <= 1; b++) for (const s of cell.get(at(x + a * 0.5, y + b * 0.5)) ?? []) { const d = Math.hypot(s.x - x, s.y - y); if (d < gap) { clash = true; break; } if (d < 0.46) under++; }
    if (clash) continue; const edge = deep[i]! / Q; const s: Spot = { x, y: y, z: 0.13 + 0.11 * Math.min(2, under * 0.5), yaw: -along(mx, my) + (rnd() - 0.5) * (edge < 0.42 ? 0.55 : 2) }; out.push(s); const c0 = at(x, y); (cell.get(c0) ?? cell.set(c0, []).get(c0)!).push(s);
  }
  kept.set(key, out); return out;
}

export interface Box { x: number; y: number; w: number; h: number }
/** Lines of words laid out in a box (units, y up), as large as fits. `even` gives every character the same room, for figures. */
export function compose(lines: string[], box: Box, room: number, even = false): Glyph[] {
  const c = pen(); c.font = FONT(100); const TRACK = -0.022, lead = 0.9;
  const wide = (l: string) => (even ? l.length * 0.68 : c.measureText(l).width / 100 + TRACK * (l.length - 1)); const em = Math.min(box.w / Math.max(...lines.map(wide)), box.h / (lines.length * lead)), top = box.y - (box.h - em * lead * lines.length) / 2;
  const make = (gap: number) => lines.flatMap((l, r) => { const y = top - em * (0.8 + r * lead); return [...l].map((ch, i) => { const own = c.measureText(ch).width / 100, x = box.x + em * (even ? i * 0.68 + (0.68 - own) / 2 : c.measureText(l.slice(0, i)).width / 100 + TRACK * i); return { key: `${ch} ${r} ${i} ${em.toFixed(1)}`, x, y, spots: ch === " " ? [] : draw(ch, em, gap) }; }); });
  let gap = 0.3, g = make(gap); for (let k = 0; k < 5 && g.reduce((n, q) => n + q.spots.length, 0) > room; k++) { gap *= 1.1; g = make(gap); } return g;
}
