"use client";
/** One large picture, fetched and decoded in a worker so the page never waits for it. */
export function decode(url: string, options?: ImageBitmapOptions): Promise<ImageBitmap> {
  return new Promise((ok, no) => { const w = new Worker(new URL("./frames.worker.ts", import.meta.url), { type: "module" }); w.onmessage = (e: MessageEvent<{ b: ImageBitmap | null }>) => { w.terminate(); if (e.data.b) ok(e.data.b); else no(new Error("could not decode " + url)); }; w.onerror = () => { w.terminate(); no(new Error("worker failed")); }; w.postMessage({ type: "one", url: new URL(url, location.href).href, options }); });
}

export interface FrameSource { urls: (string | null)[]; alt?: (string | null)[]; keep?: number; onProgress?: (done: number, total: number) => void; onFrame?: () => void }

/** The nearest decoded frame to any moment of a sequence, with a small moving window of bitmaps in memory. */
export class Frames {
  private w: Worker; private map = new Map<number, ImageBitmap>(); private keep: number; private at = -1; readonly n: number;
  constructor(src: FrameSource) {
    this.n = src.urls.length; this.keep = src.keep ?? 6;
    this.w = new Worker(new URL("./frames.worker.ts", import.meta.url), { type: "module" });
    this.w.onmessage = (e: MessageEvent<{ type: "frame"; i: number; b: ImageBitmap } | { type: "progress"; done: number; total: number }>) => {
      if (e.data.type === "progress") { src.onProgress?.(e.data.done, e.data.total); return; }
      this.map.get(e.data.i)?.close(); this.map.set(e.data.i, e.data.b); this.trim(); src.onFrame?.();
    };
    const abs = (u: string | null) => u && new URL(u, location.href).href;
    this.w.postMessage({ type: "init", urls: src.urls.map(abs), alt: (src.alt ?? []).map(abs), keep: this.keep });
  }
  private trim() {
    if (this.map.size <= this.keep * 2 + 2) return;
    const far = [...this.map.keys()].sort((a, b) => Math.abs(b - this.at) - Math.abs(a - this.at));
    while (this.map.size > this.keep * 2 + 2) { const i = far.shift()!; this.map.get(i)?.close(); this.map.delete(i); this.w.postMessage({ type: "drop", i }); }
  }
  seek(i: number) { const k = Math.max(0, Math.min(this.n - 1, Math.ceil(i - 1e-3))); if (k !== this.at) { this.at = k; this.w.postMessage({ type: "want", at: k }); } }
  /** The decoded frame at i or the next one after it; failing that (still loading), the closest. */
  ahead(i: number): { i: number; b: ImageBitmap } | null {
    let best = Infinity; for (const k of this.map.keys()) if (k >= i - 1e-3 && k < best) best = k;
    const n = this.near(i); if (best === Infinity || (n && best - i > 6 && Math.abs(n.i - i) < best - i)) return n;
    return { i: best, b: this.map.get(best)! };
  }
  /** The decoded frame closest to i. */
  near(i: number): { i: number; b: ImageBitmap } | null {
    let best = -1; let d = Infinity; for (const k of this.map.keys()) { const e = Math.abs(k - i); if (e < d) { d = e; best = k; } }
    return best < 0 ? null : { i: best, b: this.map.get(best)! };
  }
  dispose() { this.w.terminate(); this.map.forEach((b) => b.close()); this.map.clear(); }
}
