/**
 * Droplets on the lens front element (T1). Small deterministic particle simulation: drops land, grow by
 * merging, slide in stick-slip steps once heavy enough, leave a trail of tiny beads and a clear wet path,
 * and are wiped by the pointer. The GPU side (clear-field ping-pong + refraction) lives in the pipeline.
 * Coordinates: x ∈ [0, aspect], y ∈ [0, 1] downwards, radii in frame heights.
 */
import { mulberry32 } from "./math";

export interface Drop { x: number; y: number; r: number; vy: number; moving: boolean; stuck: number; trail: number; seed: number }

export const SLIDE_R = 0.0062;
const MAX_SEGMENTS = 48;

export class LensSim {
  drops: Drop[] = [];
  /** clear-field stamps produced this step: ax, ay, bx, by, radius (frame-height units) */
  segments = new Float32Array(MAX_SEGMENTS * 5);
  segmentCount = 0;
  private rnd: () => number;
  private spawnAcc = 0;

  constructor(public aspect: number, public maxDrops: number, public trails: boolean, seed = 11) {
    this.rnd = mulberry32(seed);
  }

  private pushSegment(ax: number, ay: number, bx: number, by: number, r: number) {
    if (this.segmentCount >= MAX_SEGMENTS) return;
    const o = this.segmentCount++ * 5;
    this.segments.set([ax, ay, bx, by, r], o);
  }

  private spawn(x: number, y: number, r: number): Drop {
    const d: Drop = { x, y, r, vy: 0, moving: false, stuck: 0, trail: 0, seed: this.rnd() };
    this.drops.push(d);
    return d;
  }

  /** @param wipe stroke points in viewport uv (y down) since the last step */
  step(dt: number, intensity: number, wipe: ReadonlyArray<readonly [number, number]>, wipeRadius = 0.045): void {
    this.segmentCount = 0;
    dt = Math.min(dt, 1 / 20);
    const rnd = this.rnd;

    // 1. new drops land (rate ∝ intensity²: the lens only collects rain when it is really heavy)
    if (intensity > 0.02) {
      this.spawnAcc += dt * 14 * intensity * intensity;
      while (this.spawnAcc >= 1) {
        this.spawnAcc -= 1;
        if (this.drops.length >= this.maxDrops * 2) break;
        const u = rnd();
        const r = u < 0.06 ? 0.0075 + rnd() * 0.0035 : 0.0026 + 0.005 * Math.pow(rnd(), 1.6);
        this.spawn(rnd() * this.aspect, rnd() * 1.02 - 0.01, r);
      }
    } else this.spawnAcc = 0;

    // 2. motion
    for (const d of this.drops) {
      if (intensity < 0.02) d.r -= dt * 0.0011; // the storm passes: drops evaporate / run off
      if (d.r > SLIDE_R) {
        if (d.stuck > 0) d.stuck -= dt;
        else if (d.r < SLIDE_R * 1.5 && rnd() < dt * 1.2) d.stuck = 0.08 + rnd() * 0.35; // stick-slip
        const target = d.stuck > 0 ? 0 : Math.min(0.45, 0.03 + 7 * (d.r - SLIDE_R));
        d.vy += (target - d.vy) * Math.min(1, dt * 9);
        d.moving = d.vy > 0.004;
      } else { d.vy *= Math.max(0, 1 - dt * 12); d.moving = d.vy > 0.004; }
      if (d.moving) {
        const px = d.x, py = d.y;
        d.y += d.vy * dt;
        d.x += Math.sin(d.seed * 40 + d.y * 37) * d.vy * dt * 0.12; // meander along the glass
        this.pushSegment(px, py, d.x, d.y, d.r * 0.85);
        d.trail += d.vy * dt;
        if (this.trails && d.trail > d.r * 1.6 && d.r > SLIDE_R * 0.9) {
          d.trail = 0;
          const rt = d.r * (0.16 + rnd() * 0.14);
          if (d.r ** 3 - rt ** 3 > 0) {
            d.r = Math.cbrt(d.r ** 3 - rt ** 3); // volume conserved
            this.spawn(d.x + (rnd() - 0.5) * d.r * 0.5, d.y - d.r * 1.1, rt);
          }
        }
      }
    }

    // 3. wipe: the pointer clears drops along its stroke
    for (let i = 0; i + 1 < wipe.length || (wipe.length === 1 && i === 0); i++) {
      const a = wipe[i]!, b = wipe[Math.min(i + 1, wipe.length - 1)]!;
      const ax = a[0] * this.aspect, ay = a[1], bx = b[0] * this.aspect, by = b[1];
      this.pushSegment(ax, ay, bx, by, wipeRadius);
      this.drops = this.drops.filter((d) => segDist(d.x, d.y, ax, ay, bx, by) > wipeRadius + d.r * 0.3);
    }

    // 4. merge overlapping drops (spatial hash, cell = 0.03)
    this.merge();

    // 5. cull
    this.drops = this.drops.filter((d) => d.r > 0.0007 && d.y - d.r < 1.03 && d.x > -0.05 && d.x < this.aspect + 0.05);
    if (this.drops.length > this.maxDrops * 2) this.drops.splice(0, this.drops.length - this.maxDrops * 2);
  }

  private merge(): void {
    const cell = 0.03, grid = new Map<number, number[]>();
    const key = (i: number, j: number) => i * 4096 + j;
    this.drops.forEach((d, idx) => {
      const k = key(Math.floor(d.x / cell), Math.floor(d.y / cell));
      const l = grid.get(k); if (l) l.push(idx); else grid.set(k, [idx]);
    });
    const dead = new Uint8Array(this.drops.length);
    for (let idx = 0; idx < this.drops.length; idx++) {
      if (dead[idx]) continue;
      const d = this.drops[idx]!;
      const ci = Math.floor(d.x / cell), cj = Math.floor(d.y / cell);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const l = grid.get(key(ci + di, cj + dj)); if (!l) continue;
        for (const o of l) {
          if (o === idx || dead[o]) continue;
          const e = this.drops[o]!;
          if (Math.hypot(e.x - d.x, e.y - d.y) < (d.r + e.r) * 0.8) {
            // the bigger (or moving) drop absorbs the other; volume adds, centre is volume-weighted
            const [big, small, si] = (d.moving && !e.moving) || d.r >= e.r ? [d, e, o] : [e, d, idx];
            const vb = big.r ** 3, vs = small.r ** 3;
            big.x = (big.x * vb + small.x * vs) / (vb + vs);
            if (!big.moving) big.y = (big.y * vb + small.y * vs) / (vb + vs);
            big.r = Math.cbrt(vb + vs);
            dead[si] = 1;
            if (si === idx) break;
          }
        }
        if (dead[idx]) break;
      }
    }
    this.drops = this.drops.filter((_, i) => !dead[i]);
  }

  /** Instance data for the GPU: x, y (frame-height units, y down), r, elongation. */
  instances(out: Float32Array): number {
    const n = Math.min(this.drops.length, out.length / 4);
    for (let i = 0; i < n; i++) {
      const d = this.drops[i]!;
      out[i * 4] = d.x; out[i * 4 + 1] = d.y; out[i * 4 + 2] = d.r; out[i * 4 + 3] = d.moving ? Math.min(0.9, d.vy * 4) : 0;
    }
    return n;
  }

  clear(): void { this.drops = []; this.segmentCount = 0; }
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
