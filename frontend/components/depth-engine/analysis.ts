/**
 * CPU-side scene analysis (pure; runs in the scene worker). Produces a downsampled metric depth grid for
 * tap-to-focus, the depth statistics that bound the camera, deterministic splash sites on up-facing
 * hard surfaces, the in-depth title placement and the ambient sky colour that lights the rain.
 */
import { DEG, decodeLogU16, mulberry32, quantile, srgbToLinear, SKY_CODE } from "./math";

export interface Grid8 { w: number; h: number; data: Uint8Array | Uint8ClampedArray } // RGBA rows, top-left origin
export interface AnalysisInput {
  w: number; h: number; bg: Uint16Array; fg?: Uint16Array | null;
  nearM: number; farM: number; fovYDeg: number; aspect: number; // aspect = width / height
  gridW: number; fgRgba?: Grid8 | null; masks?: Grid8 | null; bgRgba?: Grid8 | null;
  splashCount: number; seed: number;
}
export interface SceneAnalysis {
  grid: { w: number; h: number; depth: Float32Array }; // metres, z-depth, +Infinity = sky
  z1: number; z5: number; zMed: number; z95: number;
  rockM: number; skyFrac: number;
  /** lowest image row (v, top origin) that is still mostly sky: where a storm plate's horizon aligns */
  skyHorizonV: number;
  title: { u: number; v: number; z: number };
  splash: { count: number; pos: Float32Array; nrm: Float32Array; scale: Float32Array };
  skyAvg: [number, number, number]; fogColor: [number, number, number];
}

const SPLASH_MAX_M = 28;

export function analyzeScene(inp: AnalysisInput): SceneAnalysis {
  const gw = Math.max(8, Math.min(inp.gridW, inp.w));
  const gh = Math.max(8, Math.round((gw * inp.h) / inp.w));
  const tanY = Math.tan((inp.fovYDeg * DEG) / 2), tanX = tanY * inp.aspect;
  const n = gw * gh;
  const depth = new Float32Array(n);
  const isFg = new Uint8Array(n);
  const at8 = (g: Grid8 | null | undefined, i: number, c: number) => (g ? g.data[sample8(g, i % gw, (i / gw) | 0, gw, gh) + c]! / 255 : 0);

  for (let j = 0; j < gh; j++) {
    const sy = Math.min(inp.h - 1, Math.floor(((j + 0.5) / gh) * inp.h));
    for (let i = 0; i < gw; i++) {
      const sx = Math.min(inp.w - 1, Math.floor(((i + 0.5) / gw) * inp.w));
      const k = j * gw + i;
      let v = inp.bg[sy * inp.w + sx]!;
      if (inp.fg && inp.fgRgba && at8(inp.fgRgba, k, 3) >= 0.5) { v = inp.fg[sy * inp.w + sx]!; isFg[k] = 1; }
      depth[k] = v >= SKY_CODE ? Infinity : decodeLogU16(v, inp.nearM, inp.farM);
    }
  }

  // ---- sky horizon: the LOWEST row that still shows sky anywhere (≥ 3 % of the row). Aligning the
  //      storm plate's horizon here guarantees no part of the plate below its own horizon is visible.
  let skyHorizonV = 0.5;
  if (inp.masks) {
    let last = -1;
    for (let j = 0; j < gh; j++) { let s = 0; for (let i = 0; i < gw; i++) s += at8(inp.masks, j * gw + i, 0); if (s / gw >= 0.03) last = j; }
    if (last >= 0) skyHorizonV = (last + 1) / gh;
  }

  // ---- statistics (finite only)
  const z1 = quantile(depth, 0.01), z5 = quantile(depth, 0.05), zMed = quantile(depth, 0.5), z95 = quantile(depth, 0.95);
  let skyN = 0;
  for (let k = 0; k < n; k++) if (!Number.isFinite(depth[k]!)) skyN++;
  const rockVals: number[] = [];
  if (inp.masks) for (let k = 0; k < n; k++) if (at8(inp.masks, k, 3) > 0.5 && Number.isFinite(depth[k]!)) rockVals.push(depth[k]!);
  const rockM = rockVals.length > n * 0.01 ? quantile(rockVals, 0.4) : zMed;

  // ---- positions + normals on the grid
  const P = (i: number, j: number, out: number[]) => {
    const z = depth[j * gw + i]!;
    const u = (i + 0.5) / gw, v = (j + 0.5) / gh;
    out[0] = (u * 2 - 1) * tanX * z; out[1] = (1 - v * 2) * tanY * z; out[2] = -z;
  };
  const a: number[] = [0, 0, 0], b: number[] = [0, 0, 0], c: number[] = [0, 0, 0], d: number[] = [0, 0, 0], q: number[] = [0, 0, 0];
  const weights = new Float32Array(n);
  const normals = new Float32Array(n * 3);
  let wsum = 0;
  for (let j = 1; j < gh - 1; j++) for (let i = 1; i < gw - 1; i++) {
    const k = j * gw + i, z = depth[k]!;
    if (!Number.isFinite(z) || z > SPLASH_MAX_M) continue;
    const zs = [depth[k - 1]!, depth[k + 1]!, depth[k - gw]!, depth[k + gw]!];
    if (zs.some((x) => !Number.isFinite(x) || Math.abs(Math.log(x / z)) > 0.08)) continue; // edges
    P(i + 1, j, a); P(i - 1, j, b); P(i, j - 1, c); P(i, j + 1, d);
    const dx = [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!], dy = [c[0]! - d[0]!, c[1]! - d[1]!, c[2]! - d[2]!];
    let nx = dx[1]! * dy[2]! - dx[2]! * dy[1]!, ny = dx[2]! * dy[0]! - dx[0]! * dy[2]!, nz = dx[0]! * dy[1]! - dx[1]! * dy[0]!;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (ny < 0.5) continue;
    const sky = at8(inp.masks, k, 0), foliage = at8(inp.masks, k, 1), water = at8(inp.masks, k, 2);
    const hard = inp.masks ? 1 - sky - foliage * 0.7 - water * 0.5 : 1;
    if (hard < 0.35) continue;
    P(i, j, q);
    const vx = -q[0]!, vy = -q[1]!, vz = -q[2]!, vl = Math.hypot(vx, vy, vz) || 1;
    const ndv = Math.max(0.25, (nx * vx + ny * vy + nz * vz) / vl);
    // rain falls uniformly per m² of ground: a pixel covers ∝ z²/(n·v) m²
    const w = ((z * z) / ndv) * hard * Math.min(1, (ny - 0.5) * 4);
    weights[k] = w; wsum += w;
    normals[k * 3] = nx; normals[k * 3 + 1] = ny; normals[k * 3 + 2] = nz;
  }
  const rnd = mulberry32(inp.seed);
  const count = wsum > 0 ? inp.splashCount : 0;
  const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3), scale = new Float32Array(count);
  if (count) {
    const cdf = new Float64Array(n);
    let acc = 0;
    for (let k = 0; k < n; k++) { acc += weights[k]!; cdf[k] = acc; }
    for (let s = 0; s < count; s++) {
      const r = rnd() * acc;
      let lo = 0, hi = n - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m]! < r) lo = m + 1; else hi = m; }
      const k = lo, i = k % gw, j = (k / gw) | 0, z = depth[k]!;
      const u = (i + rnd()) / gw, v = (j + rnd()) / gh;
      pos[s * 3] = (u * 2 - 1) * tanX * z; pos[s * 3 + 1] = (1 - v * 2) * tanY * z; pos[s * 3 + 2] = -z;
      nrm[s * 3] = normals[k * 3]!; nrm[s * 3 + 1] = normals[k * 3 + 1]!; nrm[s * 3 + 2] = normals[k * 3 + 2]!;
      scale[s] = 0.7 + rnd() * 0.6;
    }
  }

  // ---- title placement: the row band with the most open depth behind it, between fg and the far field
  let best = { v: 0.3, p: -1, z: zMed };
  for (const v of [0.22, 0.26, 0.3, 0.34, 0.38]) {
    const bgVals: number[] = [], fgVals: number[] = [];
    const j0 = Math.floor((v - 0.06) * gh), j1 = Math.ceil((v + 0.06) * gh), i0 = Math.floor(0.22 * gw), i1 = Math.ceil(0.78 * gw);
    for (let j = Math.max(0, j0); j < Math.min(gh, j1); j++) for (let i = i0; i < i1; i++) {
      const k = j * gw + i;
      (isFg[k] ? fgVals : bgVals).push(depth[k]!);
    }
    const p = bgVals.length ? quantileAll(bgVals, 0.08) : Infinity;
    const score = (Number.isFinite(p) ? Math.log(p) : 12) - Math.abs(v - 0.3) * 2;
    if (score > best.p) {
      const fgMed = fgVals.length > 4 ? quantile(fgVals, 0.5) : NaN;
      const far = Number.isFinite(p) ? p : Math.max(z95, zMed * 3);
      let z = Number.isFinite(fgMed) ? Math.sqrt(fgMed * far) : far * 0.72;
      if (Number.isFinite(fgMed)) z = Math.min(Math.max(z, fgMed * 1.3), far * 0.85);
      best = { v, p: score, z: Math.max(z, inp.nearM * 1.5) };
    }
  }

  // ---- ambient sky radiance (linear) for rain/wet sheen, and the rain-haze colour
  const sky = [0, 0, 0], top = [0, 0, 0];
  let sn = 0, tn = 0;
  if (inp.bgRgba) for (let k = 0; k < n; k++) {
    const o = sample8(inp.bgRgba, k % gw, (k / gw) | 0, gw, gh);
    const lin = [srgbToLinear(inp.bgRgba.data[o]! / 255), srgbToLinear(inp.bgRgba.data[o + 1]! / 255), srgbToLinear(inp.bgRgba.data[o + 2]! / 255)];
    if (at8(inp.masks, k, 0) > 0.6 || (!inp.masks && !Number.isFinite(depth[k]!))) { sky[0]! += lin[0]!; sky[1]! += lin[1]!; sky[2]! += lin[2]!; sn++; }
    if ((k / gw) < gh / 3) { const y = 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!; if (y > 0.25) { top[0]! += lin[0]!; top[1]! += lin[1]!; top[2]! += lin[2]!; tn++; } }
  }
  let skyAvg: [number, number, number];
  if (sn > n * 0.004) skyAvg = [sky[0]! / sn, sky[1]! / sn, sky[2]! / sn];
  else if (tn > 0) skyAvg = [top[0]! / tn * 0.9, top[1]! / tn * 0.9, top[2]! / tn * 0.9];
  else skyAvg = [0.55, 0.58, 0.62];
  // rain haze scatters the sky light: slightly desaturated sky
  const ym = 0.2126 * skyAvg[0] + 0.7152 * skyAvg[1] + 0.0722 * skyAvg[2];
  const fogColor: [number, number, number] = [ym + (skyAvg[0] - ym) * 0.6, ym + (skyAvg[1] - ym) * 0.6, ym + (skyAvg[2] - ym) * 0.6];

  return {
    grid: { w: gw, h: gh, depth },
    z1, z5, zMed, z95, rockM, skyFrac: skyN / n, skyHorizonV,
    title: { u: 0.5, v: best.v, z: best.z },
    splash: { count, pos, nrm, scale },
    skyAvg, fogColor,
  };
}

function quantileAll(vals: number[], q: number): number {
  const a = vals.slice().sort((x, y) => x - y); // Infinity sorts last
  return a[Math.min(a.length - 1, Math.floor(q * (a.length - 1) + 0.5))]!;
}

function sample8(g: Grid8, i: number, j: number, gw: number, gh: number): number {
  const x = Math.min(g.w - 1, Math.floor(((i + 0.5) / gw) * g.w));
  const y = Math.min(g.h - 1, Math.floor(((j + 0.5) / gh) * g.h));
  return (y * g.w + x) * 4;
}

/**
 * Metric depth under an image point (u,v top-left) from the analysis grid: the median of a 3×3
 * neighbourhood (robust against a single flying pixel at an edge). Infinity = sky.
 */
export function depthAt(grid: SceneAnalysis["grid"], u: number, v: number): number {
  const i = Math.min(grid.w - 1, Math.max(0, Math.floor(u * grid.w)));
  const j = Math.min(grid.h - 1, Math.max(0, Math.floor(v * grid.h)));
  const vals: number[] = [];
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const x = Math.min(grid.w - 1, Math.max(0, i + di)), y = Math.min(grid.h - 1, Math.max(0, j + dj));
    vals.push(grid.depth[y * grid.w + x]!);
  }
  vals.sort((a, b) => a - b);
  return vals[4]!;
}
