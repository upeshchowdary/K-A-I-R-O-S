"use client";
function once<T>(url: string, ask: object): Promise<T> {
  return new Promise((ok, no) => { const w = new Worker(new URL("./frames.worker.ts", import.meta.url), { type: "module" }); w.onmessage = (e: MessageEvent<{ b: T | null }>) => { w.terminate(); if (e.data.b) ok(e.data.b); else no(new Error("could not decode " + url)); }; w.onerror = () => { w.terminate(); no(new Error("worker failed")); }; w.postMessage({ ...ask, url: new URL(url, location.href).href }); });
}
/** One large picture, fetched and decoded in a worker so the page never waits for it. */
export const decode = (url: string, options?: ImageBitmapOptions) => once<ImageBitmap>(url, { type: "one", options });
/** A very large picture in pieces: only the pieces in sight have to travel to the graphics chip. */
export interface Pieces { width: number; height: number; cols: number; rows: number; tw: number; th: number; b: ImageBitmap[] }
export const decodePieces = (url: string, side = 1200) => once<Pieces>(url, { type: "cut", side });
/** The values of a picture, read in a worker: reading them on the page holds up a phone for a tenth of a second. Rejects where a worker cannot draw. */
export const pixels = (url: string) => once<Pick<ImageData, "data" | "width" | "height">>(url, { type: "pixels" });
export const grey = (url: string) => once<{ data: Uint8Array; width: number; height: number }>(url, { type: "grey" });
/** A picture upside down, ready for a texture. */
export const flipped = (url: string) => once<ImageBitmap>(url, { type: "flip" });
/** Lays the part of the picture that begins at (sx, sy) over the whole canvas, `q` of its pixels to one of the canvas. Pieces meet on whole pixels. */
export function lay(x: CanvasRenderingContext2D, p: Pieces, sx: number, sy: number, q: number) {
  const { width: W, height: H } = x.canvas, edge = (i: number, n: number, t: number, all: number, from: number, end: number) => Math.max(0, Math.min(end, i === 0 ? Math.ceil(-from / q) : i === n ? Math.floor((all - from) / q) : Math.round((i * t - from) / q)));
  for (let r = 0; r < p.rows; r++) { const y0 = edge(r, p.rows, p.th, p.height, sy, H), y1 = edge(r + 1, p.rows, p.th, p.height, sy, H); if (y1 <= y0) continue;
    for (let c = 0; c < p.cols; c++) { const x0 = edge(c, p.cols, p.tw, p.width, sx, W), x1 = edge(c + 1, p.cols, p.tw, p.width, sx, W); if (x1 <= x0) continue; x.drawImage(p.b[r * p.cols + c]!, sx + x0 * q - Math.max(0, c * p.tw - 2), sy + y0 * q - Math.max(0, r * p.th - 2), (x1 - x0) * q, (y1 - y0) * q, x0, y0, x1 - x0, y1 - y0); } }
}

export interface FrameSource { urls: (string | null)[]; alt?: (string | null)[]; keep?: number; onProgress?: (done: number, total: number) => void; onFrame?: () => void }

/** Films are fetched one after another, in the order of the story: three at once and the first, the one being watched, came late on a phone line. */
const START = Promise.resolve(); let line: Promise<void> = START;

/** The nearest decoded frame to any moment of a sequence, with a small moving window of bitmaps in memory. */
export class Frames {
  private w: Worker; private map = new Map<number, ImageBitmap>(); private keep: number; private at = -1; private leave: () => void = () => {}; private seen = false; readonly n: number;
  constructor(src: FrameSource) {
    this.n = src.urls.length; this.keep = src.keep ?? 6;
    this.w = new Worker(new URL("./frames.worker.ts", import.meta.url), { type: "module" });
    this.w.onmessage = (e: MessageEvent<{ type: "frame"; i: number; b: ImageBitmap } | { type: "progress"; done: number; total: number }>) => {
      if (e.data.type === "progress") { if (e.data.done >= e.data.total) this.leave(); src.onProgress?.(e.data.done, e.data.total); return; }
      this.map.get(e.data.i)?.close(); this.map.set(e.data.i, e.data.b); this.trim(); src.onFrame?.();
    };
    const abs = (u: string | null) => u && new URL(u, location.href).href;
    this.w.postMessage({ type: "init", urls: src.urls.map(abs), alt: (src.alt ?? []).map(abs), keep: this.keep, first: line === START });
    const before = line; line = new Promise((r) => { this.leave = r; }); this.w.onerror = () => this.leave(); void before.then(() => this.w.postMessage({ type: "go" }));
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
  /** Somebody looks at it: it waits for no other film. */
  watch() { if (!this.seen) { this.seen = true; this.w.postMessage({ type: "go" }); } }
  /** Out of sight: only the picture last shown stays decoded. A phone has little memory, and closes a page that takes too much. */
  sleep() { for (const [i, b] of this.map) if (i !== this.at) { b.close(); this.map.delete(i); this.w.postMessage({ type: "drop", i }); } }
  dispose() { this.leave(); this.w.terminate(); this.map.forEach((b) => b.close()); this.map.clear(); }
}
