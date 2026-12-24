/**
 * The lens as a thing with weight: where it is, how large, and how it gets there.
 *
 * The second map always fills the whole frame. The lens is only a round window onto it, so moving the window never
 * asks the map to draw again: two transforms change, and the graphics card does the rest. "Whole map" is the same
 * window grown until it covers the frame.
 */
import { animate } from "motion/react";

/** How much larger the ground looks through the glass. */
export const POWER = 1.16;
const LABEL_GAP = 14;

export interface LensParts { glass: HTMLElement; view: HTMLElement; rim: HTMLElement; tag: HTMLElement }
export interface Room { top: number; right: number; bottom: number; left: number }

export class Lens {
  x = 0;
  y = 0;
  /** 0 is a lens, 1 is the whole frame */
  open = 0;
  held = false;
  private to = { x: 0, y: 0 };
  private speed = { x: 0, y: 0 };
  private size = 0;
  private lift = 0;
  private w = 1;
  private h = 1;
  private d = 1;
  private room: Room = { top: 0, right: 0, bottom: 0, left: 0 };
  private raf = 0;
  private then = 0;
  private running: { open?: { stop: () => void }; size?: { stop: () => void }; lift?: { stop: () => void } } = {};

  constructor(private readonly parts: LensParts, private readonly still: boolean, private readonly onMove: () => void) {}

  get radius() { return this.d / 2; }
  /** Radius of ground seen through the lens, before the glass enlarges it. */
  get seen() { return this.open > 0.5 ? this.far : this.d / 2 / POWER; }
  private get far() { return Math.hypot(Math.max(this.x, this.w - this.x), Math.max(this.y, this.h - this.y)) + 6; }

  measure(w: number, h: number, d: number) {
    this.w = w;
    this.h = h;
    this.d = d;
    for (const el of [this.parts.glass, this.parts.rim]) { el.style.width = `${d}px`; el.style.height = `${d}px`; }
    this.parts.view.style.width = `${w}px`;
    this.parts.view.style.height = `${h}px`;
    this.aim(this.to.x, this.to.y);
    this.paint();
  }
  /** The part of the frame that other things need: the strip, and the card when it is open. */
  setRoom(room: Room) { this.room = room; this.aim(this.to.x, this.to.y); }

  place(x: number, y: number) { this.x = this.to.x = x; this.y = this.to.y = y; this.paint(); }
  private limit(x: number, y: number) {
    const r = this.d / 2;
    const { top, right, bottom, left } = this.room;
    return { x: Math.min(Math.max(x, left + r), Math.max(left + r, this.w - right - r)), y: Math.min(Math.max(y, top + r), Math.max(top + r, this.h - bottom - r)) };
  }
  /** Go there, softly. Held past the edge it gives a little, then comes back. */
  aim(x: number, y: number, give = false) {
    const at = this.limit(x, y);
    this.to = give ? { x: at.x + (x - at.x) * 0.22, y: at.y + (y - at.y) * 0.22 } : at;
    this.wake();
  }
  nudge(dx: number, dy: number) { this.aim(this.to.x + dx, this.to.y + dy); }
  hold() { this.held = true; this.ease("lift", 1); }
  /** Let go: it slides on a little in the direction of the hand. */
  drop() { this.held = false; this.ease("lift", 0); this.aim(this.x + this.speed.x * 0.13, this.y + this.speed.y * 0.13); }

  arrive() { this.ease("size", 1); }
  spread(on: boolean) {
    this.running.open?.stop();
    if (this.still) { this.open = on ? 1 : 0; this.paint(); return; }
    // the edge starts gently, so the eye sees the circle leave the lens, and slows as it reaches the frame
    this.running.open = animate(this.open, on ? 1 : 0, { duration: on ? 0.95 : 0.8, ease: [0.62, 0.02, 0.12, 1], onUpdate: (v) => { this.open = v; this.paint(); } });
  }
  private ease(key: "size" | "lift", to: number) {
    this.running[key]?.stop();
    if (this.still) { this[key] = to; this.paint(); return; }
    this.running[key] = animate(this[key], to, { type: "spring", stiffness: key === "size" ? 150 : 420, damping: key === "size" ? 17 : 26, onUpdate: (v) => { this[key] = v; this.paint(); } });
  }

  private wake() {
    if (this.still) { this.x = this.to.x; this.y = this.to.y; this.paint(); this.onMove(); return; }
    if (this.raf) return;
    this.then = performance.now();
    this.raf = requestAnimationFrame(this.step);
  }
  private step = (now: number) => {
    // in the hand it keeps up with the finger; let go, it settles with one small swing
    const [k, c] = this.held ? [1500, 74] : [170, 21];
    let left = Math.min(0.05, (now - this.then) / 1000);
    this.then = now;
    while (left > 0) {
      const dt = Math.min(left, 1 / 240);
      for (const a of ["x", "y"] as const) { this.speed[a] += (k * (this.to[a] - this[a]) - c * this.speed[a]) * dt; this[a] += this.speed[a] * dt; }
      left -= dt;
    }
    const rest = Math.abs(this.to.x - this.x) + Math.abs(this.to.y - this.y) < 0.08 && Math.abs(this.speed.x) + Math.abs(this.speed.y) < 2;
    if (rest) { this.x = this.to.x; this.y = this.to.y; }
    this.paint();
    this.onMove();
    this.raf = rest && !this.held ? 0 : requestAnimationFrame(this.step);
  };

  /** Where a point of the frame really lies on the map, once the glass has enlarged it. */
  through(x: number, y: number) { const k = this.power; return { x: this.x + (x - this.x) / k, y: this.y + (y - this.y) / k }; }
  private get power() { return POWER + (1 - POWER) * this.open; }

  paint() {
    const { glass, view, rim, tag } = this.parts;
    const half = this.d / 2;
    const small = half * this.size * (1 + 0.045 * this.lift);
    const r = small + (this.far - small) * this.open;
    const s = Math.max(0.001, r / half);
    const k = this.power / s;
    glass.style.transform = `translate3d(${this.x - half}px, ${this.y - half}px, 0) scale(${s})`;
    view.style.transform = `translate3d(${half - k * this.x}px, ${half - k * this.y}px, 0) scale(${k})`;
    rim.style.transform = glass.style.transform;
    rim.style.opacity = String(Math.max(0, 1 - this.open * 4));
    // grown to the whole frame, an unseen rim would still cost a blur of the whole frame
    rim.style.visibility = this.open > 0.25 ? "hidden" : "";
    tag.style.transform = `translate3d(${this.x}px, ${this.y + small + LABEL_GAP}px, 0) translateX(-50%)`;
    tag.style.opacity = String(Math.max(0, Math.min(1, this.size * 1.6 - 0.6) * (1 - this.open * 5)));
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; Object.values(this.running).forEach((a) => a?.stop()); }
}
