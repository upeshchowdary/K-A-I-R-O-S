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
      const pixels = (b: ImageBitmap) => {
        const c = new OffscreenCanvas(W, H), ctx = c.getContext("2d")!;
        ctx.translate(0, H); ctx.scale(1, -1); // bitmaps arrive flipY'd for WebGL
        ctx.drawImage(b, 0, 0, W, H);
        return { w: W, h: H, data: ctx.getImageData(0, 0, W, H).data };
      };
      const up = (p: typeof bg, b: ImageBitmap) => ({ ...p, ...jointBilateralUpsample({ w: p.width, h: p.height, data: p.data }, pixels(b)), width: W, height: H });
      bg = up(bg, r.guide.bg);
      if (fg) fg = up(fg, r.guide.fg ?? r.guide.bg);
      r.guide.bg.close(); r.guide.fg?.close();
    }
    if (fg && (fg.width !== bg.width || fg.height !== bg.height)) throw new Error("fg/bg depth size mismatch");
    const input: AnalysisInput = {
      w: bg.width, h: bg.height, bg: bg.data, fg: fg?.data ?? null,
      nearM: r.nearM, farM: r.farM, fovYDeg: r.fovYDeg, aspect: r.aspect, gridW: r.gridW,
      fgRgba: r.fgRgba, masks: r.masks, bgRgba: r.bgRgba, splashCount: r.splashCount, seed: r.seed,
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
