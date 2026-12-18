/// <reference lib="webworker" />
/**
 * Scene worker: decodes the 16-bit depth PNGs and runs the CPU analysis off the main thread, so scene
 * loading never produces a long task while the user scrolls.
 */
import { decodePng16, inflateNative } from "./png16";
import { analyzeScene, type AnalysisInput } from "./analysis";
import { jointBilateralUpsample } from "./upsample";
import type { WorkerRequest, WorkerResponse } from "./workerProtocol";

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const r = e.data;
  try {
    let bg = await decodePng16(r.bgPng, inflateNative);
    let fg = r.fgPng ? await decodePng16(r.fgPng, inflateNative) : null;
    if (r.guide) {
      const s = r.guide.upsampleLong / Math.max(bg.width, bg.height);
      const W = Math.round(bg.width * s), H = Math.round(bg.height * s);
      // the guide is decoded here, from the file's bytes, straight to the size needed: a software decode into a
      // CPU canvas. Bitmaps handed over from the page could be GPU-held, and reading them back went through the
      // browser's GPU thread, which held compositing (scrolling included) for seconds on a laptop GPU.
      const pixels = async (buf: ArrayBuffer) => {
        const b = await createImageBitmap(new Blob([buf]), { resizeWidth: W, resizeHeight: H, resizeQuality: "high", premultiplyAlpha: "none", colorSpaceConversion: "none" });
        const c = new OffscreenCanvas(W, H), ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(b, 0, 0); b.close();
        return { w: W, h: H, data: ctx.getImageData(0, 0, W, H).data };
      };
      const up = async (p: typeof bg, buf: ArrayBuffer) => ({ ...p, ...jointBilateralUpsample({ w: p.width, h: p.height, data: p.data }, await pixels(buf)), width: W, height: H });
      bg = await up(bg, r.guide.bg);
      if (fg) fg = await up(fg, r.guide.fg ?? r.guide.bg);
    }
    if (fg && (fg.width !== bg.width || fg.height !== bg.height)) throw new Error("fg/bg depth size mismatch");
    // analysis grids (GRID_W wide, top-left origin), decoded here on the CPU from the files' bytes
    let { fgRgba, masks, bgRgba } = r;
    if (r.gridSrc) {
      const grid = async (buf: ArrayBuffer) => {
        const w = r.gridW, h = Math.max(1, Math.round(w / r.aspect)); // every plate of a scene shares its frame
        const b = await createImageBitmap(new Blob([buf]), { resizeWidth: w, resizeHeight: h, resizeQuality: "high", premultiplyAlpha: "none", colorSpaceConversion: "none" });
        const c = new OffscreenCanvas(w, h), ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(b, 0, 0); b.close();
        return { w, h, data: ctx.getImageData(0, 0, w, h).data };
      };
      [bgRgba, fgRgba, masks] = await Promise.all([grid(r.gridSrc.bg), r.gridSrc.fg ? grid(r.gridSrc.fg) : Promise.resolve(null), grid(r.gridSrc.masks)]);
    }
    const input: AnalysisInput = {
      w: bg.width, h: bg.height, bg: bg.data, fg: fg?.data ?? null,
      nearM: r.nearM, farM: r.farM, fovYDeg: r.fovYDeg, aspect: r.aspect, gridW: r.gridW,
      fgRgba, masks, bgRgba, splashCount: r.splashCount, seed: r.seed,
    };
    const analysis = analyzeScene(input);
    const res: WorkerResponse = { id: r.id, ok: true, bg: { w: bg.width, h: bg.height, data: bg.data }, fg: fg ? { w: fg.width, h: fg.height, data: fg.data } : null, analysis };
    const transfer: Transferable[] = [bg.data.buffer, analysis.grid.depth.buffer, analysis.splash.pos.buffer, analysis.splash.nrm.buffer, analysis.splash.scale.buffer];
    if (fg) transfer.push(fg.data.buffer);
    self.postMessage(res, transfer);
  } catch (err) {
    const res: WorkerResponse = { id: r.id, ok: false, error: err instanceof Error ? err.message : String(err) };
    self.postMessage(res);
  }
};
