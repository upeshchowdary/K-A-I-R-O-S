/**
 * Loads one scene folder into GPU-ready textures + the CPU analysis. Colour/normals/masks decode through
 * createImageBitmap (off-thread, premultiplication disabled so packed mask channels survive); the 16-bit
 * depth PNGs are decoded and analysed in a worker.
 */
import * as THREE from "three";
import { parseScene, pickColorTier, sceneBaseUrl, type SceneJson } from "./contract";
import type { Grid8, SceneAnalysis } from "./analysis";
import { analyzeScene } from "./analysis";
import { decodePng16, inflateNative } from "./png16";
import { srgbToLinear } from "./math";
import type { DepthPlane, WorkerRequest, WorkerResponse } from "./workerProtocol";

export interface SceneAssets {
  id: string;
  json: SceneJson;
  base: string;
  color: { bg: THREE.Texture; fg: THREE.Texture | null };
  normals: { bg: THREE.Texture; fg: THREE.Texture | null };
  depth: { bg: THREE.DataTexture; fg: THREE.DataTexture | null };
  masks: THREE.Texture;
  sky: { calm: THREE.Texture | null; storm: THREE.Texture | null; calmXf: THREE.Vector4; stormXf: THREE.Vector4; stormFog: [number, number, number] | null };
  analysis: SceneAnalysis;
  dispose(): void;
}

const GRID_W = 384;
const SKY_W = 1600;

function bitmapLoader(resizeWidth?: number): THREE.ImageBitmapLoader {
  const l = new THREE.ImageBitmapLoader();
  l.setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none", ...(resizeWidth ? { resizeWidth, resizeQuality: "high" as const } : {}) });
  return l;
}

function loadBitmap(url: string, resizeWidth?: number): Promise<ImageBitmap> {
  return new Promise((res, rej) => bitmapLoader(resizeWidth).load(url, res, undefined, (e) => rej(e instanceof Error ? e : new Error(`failed to load ${url}`))));
}
function loadBuffer(url: string): Promise<ArrayBuffer> {
  const l = new THREE.FileLoader(); l.setResponseType("arraybuffer");
  return new Promise((res, rej) => l.load(url, (d) => res(d as ArrayBuffer), undefined, (e) => rej(e instanceof Error ? e : new Error(`failed to load ${url}`))));
}
function loadJson(url: string): Promise<unknown> {
  const l = new THREE.FileLoader(); l.setResponseType("json");
  return new Promise((res, rej) => l.load(url, (d) => res(d), undefined, (e) => rej(e instanceof Error ? e : new Error(`failed to load ${url}`))));
}

function colorTexture(bmp: ImageBitmap, srgb: boolean, mips: boolean, aniso: number): THREE.Texture {
  const t = new THREE.Texture(bmp as unknown as HTMLImageElement);
  t.flipY = false; // already flipped by createImageBitmap
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

function depthTexture(p: DepthPlane): THREE.DataTexture {
  const t = new THREE.DataTexture(p.data, p.w, p.h, THREE.RedIntegerFormat, THREE.UnsignedShortType);
  t.internalFormat = "R16UI";
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.flipY = false;
  t.unpackAlignment = 2;
  t.needsUpdate = true;
  return t;
}

/** Downsample a (flipY'd) bitmap into a top-left-origin RGBA grid on the CPU. */
async function grid(bmp: ImageBitmap, w: number): Promise<Grid8> {
  const h = Math.max(1, Math.round((w * bmp.height) / bmp.width));
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(0, h); ctx.scale(1, -1); // undo flipY
  ctx.drawImage(bmp, 0, 0, w, h);
  return { w, h, data: ctx.getImageData(0, 0, w, h).data };
}

/**
 * Cover-fit of a sky plate onto the scene frame (uv y-up → plate uv): x centred, a small zoom leaves room
 * for drift. Vertically the plate is translated (never scaled, so clouds keep their shape) so that its own
 * horizon (`horizonV`, top origin) meets the scene's sky horizon; without one it is top-anchored.
 */
export function plateXf(plateAspect: number, sceneAspect: number, zoom: number, plateHorizonV?: number, sceneHorizonV?: number): THREE.Vector4 {
  let sx0 = 1, sy0 = 1;
  if (plateAspect > sceneAspect) sx0 = sceneAspect / plateAspect; else sy0 = plateAspect / sceneAspect;
  const sx = sx0 / zoom, sy = sy0 / zoom;
  const mt = (sy0 - sy) / 2; // drift margin above the frame
  const shift = plateHorizonV !== undefined && sceneHorizonV !== undefined ? Math.max(-mt, plateHorizonV - mt - sceneHorizonV * sy) : 0;
  return new THREE.Vector4(sx, sy, (1 - sx) / 2, 1 - mt - shift - sy);
}

/** loading-step marks (read by the perf scripts through performance.getEntriesByType("mark")) */
const mark = (id: string, step: string) => { try { performance.mark(`scene ${id} ${step}`); } catch { /* marks are optional */ } };

let workerSingleton: Worker | null | undefined;
function getWorker(): Worker | null {
  if (workerSingleton !== undefined) return workerSingleton;
  try { workerSingleton = new Worker(new URL("./scene.worker.ts", import.meta.url), { type: "module" }); }
  catch { workerSingleton = null; }
  return workerSingleton;
}
let reqId = 0;

async function analyse(
  req: Omit<WorkerRequest, "id">,
  /** the main-thread grids, only for the no-worker fallback */
  grids: () => Promise<Pick<WorkerRequest, "fgRgba" | "masks" | "bgRgba">>,
): Promise<Extract<WorkerResponse, { ok: true }>> {
  const w = getWorker();
  const id = ++reqId;
  if (w) {
    try {
      return await new Promise((res, rej) => {
        const done = () => { w.removeEventListener("message", onMsg); w.removeEventListener("error", onErr); };
        const onMsg = (e: MessageEvent<WorkerResponse>) => {
          if (e.data.id !== id) return;
          done();
          if (e.data.ok) res(e.data); else rej(new Error(e.data.error));
        };
        // e.g. a CSP that refuses the bundler's worker bootstrap: fall back to the main thread
        const onErr = () => { done(); workerSingleton = null; rej(new Error("scene worker unavailable")); };
        w.addEventListener("message", onMsg);
        w.addEventListener("error", onErr);
        // PNG buffers are copied (not transferred) so the main-thread fallback still has them
        const transfer: Transferable[] = [];
        if (req.guide) { transfer.push(req.guide.bg); if (req.guide.fg) transfer.push(req.guide.fg); }
        if (req.gridSrc) { transfer.push(req.gridSrc.bg, req.gridSrc.masks); if (req.gridSrc.fg) transfer.push(req.gridSrc.fg); }
        w.postMessage({ ...req, id }, transfer);
      });
    } catch (e) {
      if (workerSingleton !== null) throw e; // a real decode error, not an unavailable worker
    }
  }
  // fallback (no module workers): same code on the main thread. Lite geometry is then used without the
  // bilateral upsample (still correct; edges are slightly softer).
  const bg = await decodePng16(req.bgPng, inflateNative);
  const fg = req.fgPng ? await decodePng16(req.fgPng, inflateNative) : null;
  const analysis = analyzeScene({ ...req, ...(await grids()), w: bg.width, h: bg.height, bg: bg.data, fg: fg?.data ?? null });
  return { id, ok: true, bg: { w: bg.width, h: bg.height, data: bg.data }, fg: fg ? { w: fg.width, h: fg.height, data: fg.data } : null, analysis };
}

// ---- quiet moments: a later chapter's main-thread work (pixel grids, GPU uploads) waits until scrolling pauses.
// A 2560-px texture upload stalls the page for tens of milliseconds; while still, nobody sees it.
let lastInput = 0;
if (typeof window !== "undefined") {
  const mark = () => { lastInput = performance.now(); };
  for (const t of ["wheel", "scroll", "touchmove", "keydown"]) window.addEventListener(t, mark, { passive: true, capture: true });
}
/**
 * resolves once input has paused for `gapMs` and the main thread is idle. While the reader keeps scrolling it
 * keeps waiting (a chapter not yet resident shows its poster, which is invisible as a cost); `maxMs` only bounds
 * the wait for an idle callback once input has stopped. Forcing work mid-scroll froze the page for seconds on
 * the deployed site, where the plates arrive later than locally.
 */
export function quiet(gapMs = 260, maxMs = 1500): Promise<void> {
  let start = performance.now();
  return new Promise((done) => {
    const check = () => {
      const now = performance.now();
      if (now - lastInput < gapMs) { start = now; setTimeout(check, gapMs - (now - lastInput) + 10); return; }
      if (now - start > maxMs) return done();
      if ("requestIdleCallback" in window) requestIdleCallback(() => (performance.now() - lastInput < gapMs ? check() : done()), { timeout: 300 });
      else done();
    };
    check();
  });
}

export async function loadScene(
  sceneId: string,
  opts: { neededWidthPx: number; splashCount: number; renderer: THREE.WebGLRenderer; seed?: number; deferToQuiet?: boolean },
): Promise<SceneAssets> {
  const settle = opts.deferToQuiet ? quiet : () => Promise.resolve();
  const base = sceneBaseUrl(sceneId);
  const json = parseScene(await loadJson(base + "scene.json"));
  const bgL = json.layers.find((l) => l.id === "bg")!;
  const fgL = json.layers.find((l) => l.id === "fg") ?? null;
  const aniso = Math.min(16, opts.renderer.capabilities.getMaxAnisotropy());
  const tier = (tiers: Record<string, string>) => base + pickColorTier(tiers, opts.neededWidthPx);

  // v1.2: quarter-resolution geometry for every tier below 3840 (full geometry only at 3840)
  const bgFile = pickColorTier(bgL.color, opts.neededWidthPx);
  const lite = bgFile !== bgL.color["3840"] && !!bgL.lite && (!fgL || !!fgL.lite);
  const geo = (l: typeof bgL) => (lite && l.lite ? l.lite : { depth: l.depth, normals: l.normals });

  const [bgC, fgC, bgN, fgN, masksB, bgD, fgD, calmB, stormB] = await Promise.all([
    loadBitmap(tier(bgL.color)),
    fgL ? loadBitmap(tier(fgL.color)) : Promise.resolve(null),
    loadBitmap(base + geo(bgL).normals),
    fgL ? loadBitmap(base + geo(fgL).normals) : Promise.resolve(null),
    loadBitmap(base + json.masks),
    loadBuffer(base + geo(bgL).depth),
    fgL ? loadBuffer(base + geo(fgL).depth) : Promise.resolve(null),
    // sky plates are soft cloud fields (20–75 KB files): 1600 px wide holds all their detail at a third of the GPU memory
    json.skyPlates?.calm ? loadBitmap(tier(json.skyPlates.calm.color), SKY_W) : Promise.resolve(null),
    json.skyPlates?.storm ? loadBitmap(tier(json.skyPlates.storm.color), SKY_W) : Promise.resolve(null),
  ]);

  mark(sceneId, "fetched");
  await settle();
  mark(sceneId, "analyse");
  // the colour and mask files again as bytes (HTTP-cache hits by now): the worker decodes its grids and guides on
  // its own CPU. Drawing the page's bitmaps into a canvas here was a GPU readback that held the browser's GPU
  // thread (and with it scrolling) for seconds on a laptop GPU.
  const bytes = (url: string) => loadBuffer(url);
  const [bgBytes, fgBytes, maskBytes] = await Promise.all([bytes(tier(bgL.color)), fgL ? bytes(tier(fgL.color)) : Promise.resolve(null), bytes(base + json.masks)]);
  const res = await analyse({
    bgPng: bgD, fgPng: fgD, nearM: json.depth.nearM, farM: json.depth.farM, fovYDeg: json.fovYDeg,
    aspect: json.width / json.height, gridW: GRID_W, fgRgba: null, masks: null, bgRgba: null,
    splashCount: opts.splashCount, seed: opts.seed ?? 1234,
    gridSrc: { bg: bgBytes, fg: fgBytes, masks: maskBytes },
    guide: lite ? { bg: bgBytes.slice(0), fg: fgBytes ? fgBytes.slice(0) : null, upsampleLong: 2048 } : null,
  }, async () => {
    const [fgRgba, masks, bgRgba] = await Promise.all([fgC ? grid(fgC, GRID_W) : null, grid(masksB, GRID_W), grid(bgC, GRID_W)]);
    return { fgRgba, masks, bgRgba };
  });

  mark(sceneId, "analysed");
  // in-scatter colour under the storm = the storm plate's own horizon band (linear)
  let stormFog: [number, number, number] | null = null;
  if (stormB) {
    const g = await grid(stormB, 96), hv = json.skyPlates?.storm?.horizonV ?? 0.6;
    const acc = [0, 0, 0]; let n = 0;
    for (let j = Math.max(0, Math.floor((hv - 0.08) * g.h)); j < Math.min(g.h, Math.ceil((hv - 0.01) * g.h)); j++) for (let i = 0; i < g.w; i++) {
      const o = (j * g.w + i) * 4;
      for (let k = 0; k < 3; k++) acc[k]! += srgbToLinear(g.data[o + k]! / 255);
      n++;
    }
    if (n) stormFog = [acc[0]! / n, acc[1]! / n, acc[2]! / n];
  }

  const textures: THREE.Texture[] = [];
  let disposed = false;
  const keep = <T extends THREE.Texture>(t: T) => { textures.push(t); return t; };
  const sceneAspect = json.width / json.height;
  const assets: SceneAssets = {
    id: sceneId, json, base,
    color: { bg: keep(colorTexture(bgC, true, true, aniso)), fg: fgC ? keep(colorTexture(fgC, true, true, aniso)) : null },
    normals: { bg: keep(colorTexture(bgN, false, false, 1)), fg: fgN ? keep(colorTexture(fgN, false, false, 1)) : null },
    depth: { bg: keep(depthTexture(res.bg)), fg: res.fg ? keep(depthTexture(res.fg)) : null },
    masks: keep(colorTexture(masksB, false, false, 1)),
    sky: {
      calm: calmB ? keep(colorTexture(calmB, true, true, aniso)) : null,
      storm: stormB ? keep(colorTexture(stormB, true, true, aniso)) : null,
      calmXf: calmB ? plateXf(calmB.width / calmB.height, sceneAspect, 1.04) : new THREE.Vector4(1, 1, 0, 0),
      stormFog,
      stormXf: stormB ? plateXf(stormB.width / stormB.height, sceneAspect, 1.08, json.skyPlates?.storm?.horizonV, res.analysis.skyHorizonV) : new THREE.Vector4(1, 1, 0, 0),
    },
    analysis: res.analysis,
    dispose() {
      disposed = true;
      textures.forEach((t) => {
        t.dispose();
        const img = t.image as unknown as { close?: () => void } | null;
        img?.close?.();
      });
    },
  };
  // upload to the GPU one texture at a time (each in its own quiet moment for a later chapter)
  for (const t of textures) {
    await settle();
    if (disposed) break;
    mark(sceneId, `upload ${(t.image as { width?: number })?.width ?? 0}`);
    opts.renderer.initTexture(t);
  }
  mark(sceneId, "uploaded");
  return assets;
}
