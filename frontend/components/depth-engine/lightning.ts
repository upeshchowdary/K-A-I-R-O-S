/**
 * Lightning: rare strikes of 1–3 return strokes (a real flash flickers), with two hard limits that are
 * independent of the random schedule — strikes ≥ 6 s apart and never more than 3 flashes in any 1 s
 * window (WCAG 2.3.1 general flash threshold).
 */
import { mulberry32 } from "./math";

export const MIN_STRIKE_GAP_S = 6;
export const MAX_FLASHES_PER_S = 3;

export class FlashLimiter {
  private lastStrike = -Infinity;
  private flashes: number[] = [];
  constructor(readonly minGapS = MIN_STRIKE_GAP_S, readonly maxPerS = MAX_FLASHES_PER_S) {}
  canStrike(t: number): boolean { return t - this.lastStrike >= this.minGapS; }
  beginStrike(t: number): boolean { if (!this.canStrike(t)) return false; this.lastStrike = t; return true; }
  /** Ask to fire one flash at time t; returns false if it would exceed maxPerS within (t−1, t]. */
  allowFlash(t: number): boolean {
    this.flashes = this.flashes.filter((x) => t - x < 1);
    if (this.flashes.length >= this.maxPerS) return false;
    this.flashes.push(t);
    return true;
  }
  reset(): void { this.lastStrike = -Infinity; this.flashes = []; }
}

interface Stroke { t: number; peak: number; fired?: boolean }

/** Envelope of one return stroke: ~15 ms rise, ~90 ms exponential decay (eye/sensor persistence). */
export function strokeEnvelope(dt: number): number {
  if (dt < 0) return 0;
  if (dt < 0.015) return dt / 0.015;
  return Math.exp(-(dt - 0.015) / 0.09);
}

export class Lightning {
  private rnd: () => number;
  private limiter = new FlashLimiter();
  private strokes: Stroke[] = [];
  private nextStrike: number;
  /** sky position of the current strike (viewport uv, y down) */
  pos = { u: 0.3, v: 0.15 };
  constructor(seed = 7, startAt = 2.5) {
    this.rnd = mulberry32(seed);
    this.nextStrike = startAt;
  }
  /** Advance to time t (seconds, monotonic) and return the flash intensity (0..~1.3). */
  update(t: number, enabled: boolean): number {
    if (enabled && t >= this.nextStrike && this.limiter.beginStrike(t)) {
      const n = 1 + Math.floor(this.rnd() * 3); // 1–3 return strokes
      let at = t;
      this.pos = { u: 0.15 + this.rnd() * 0.7, v: 0.05 + this.rnd() * 0.2 };
      for (let i = 0; i < n; i++) {
        this.strokes.push({ t: at, peak: i === 0 ? 0.75 + this.rnd() * 0.45 : 0.35 + this.rnd() * 0.5 });
        at += 0.07 + this.rnd() * 0.16;
      }
      this.nextStrike = t + MIN_STRIKE_GAP_S + this.rnd() * 9;
    } else if (!enabled && t >= this.nextStrike) {
      this.nextStrike = t + 1.5 + this.rnd() * 2; // first strike comes a moment after rain gets heavy
    }
    let f = 0;
    const keep: Stroke[] = [];
    for (const s of this.strokes) {
      if (t < s.t) { keep.push(s); continue; }
      s.fired ??= this.limiter.allowFlash(s.t);
      if (!s.fired) continue;
      const e = strokeEnvelope(t - s.t);
      f = Math.max(f, s.peak * e);
      if (t - s.t < 1) keep.push(s);
    }
    this.strokes = keep;
    return f;
  }
  reset(t: number): void { this.limiter.reset(); this.strokes = []; this.nextStrike = t + 2.5; }
}
