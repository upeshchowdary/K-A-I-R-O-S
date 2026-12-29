"use client";
import { Frames, type FrameSource } from "./frames";

/** How much of the next frame shows at `x` of the way to it: a short switch in the middle, or small bright things would be seen twice. */
export const blend = (x: number) => Math.min(1, Math.max(0, (x - 0.5) * 3.4 + 0.5));

/** A rendered film held by scroll: it eases to the asked frame, shows two frames while it moves and one sharp frame when it rests. */
export class Film {
  private frames: Frames; private f = 0; readonly last: number;
  constructor(src: FrameSource) { this.frames = new Frames(src); this.last = src.urls.length - 1; }
  /** Draws towards frame `to`; true while there is still movement to show. */
  draw(ctx: CanvasRenderingContext2D, to: number, o: { alpha?: number; ease?: number; dx?: number; dy?: number; zoom?: number } = {}) {
    const d = to - this.f, near = Math.abs(d) < 0.03; this.f = near ? to : this.f + d * (o.ease ?? 0.26); const f = this.f; this.frames.seek(f);
    const a = this.frames.near(near ? Math.round(f) : Math.floor(f)), b = near ? null : this.frames.near(Math.ceil(f)); if (!a) return !near;
    const { width: W, height: H } = ctx.canvas; const put = (g: ImageBitmap, alpha: number) => { const z = Math.max(W / g.width, H / g.height) * (o.zoom ?? 1), w = g.width * z, h = g.height * z; ctx.globalAlpha = alpha; ctx.drawImage(g, (W - w) / 2 + (o.dx ?? 0), (H - h) / 2 + (o.dy ?? 0), w, h); };
    // one picture wherever one is enough, and the finer smoothing only for a picture that rests: a new picture has to travel to the graphics chip each time
    const m = b && b.i !== a.i ? blend(f - a.i) : 0, all = o.alpha ?? 1; ctx.imageSmoothingQuality = near ? "high" : "low"; if (m < 1 || all < 1) put(a.b, all); if (m > 0) put(b!.b, all * m); ctx.globalAlpha = 1; return !near;
  }
  /** Jump without easing (for a film that plays by itself). */
  set(f: number) { this.f = f; }
  warm(f: number) { this.frames.seek(f); }
  ready(f: number) { return this.frames.near(f)?.i === Math.round(f); }
  get at() { return this.f; }
  sleep() { this.frames.sleep(); }
  dispose() { this.frames.dispose(); }
}
