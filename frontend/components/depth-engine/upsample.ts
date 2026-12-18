/**
 * Joint-bilateral upsampling (Kopf et al. 2007) of a low-resolution log-u16 depth map, guided by the
 * full-resolution colour. Contract v1.2 ships quarter-resolution "lite" depth: averaging plain
 * bilinear across an object edge would make stair-steps and halos where the silhouette is. Weighting each
 * low-res sample by colour similarity keeps the edges on the photo's own edges. Codes are log-depth,
 * so averaging them averages log-depth. Sky (65535) is never averaged with finite depth: a pixel is
 * sky when most of its weight is sky.
 */
import { SKY_CODE } from "./math";

export interface Rgba { w: number; h: number; data: Uint8Array | Uint8ClampedArray } // top-left origin

export function jointBilateralUpsample(
  lo: { w: number; h: number; data: Uint16Array },
  guide: Rgba,
  opts: { sigmaSpatial?: number; sigmaRange?: number; radius?: number } = {},
): { w: number; h: number; data: Uint16Array } {
  const { w: W, h: H } = guide;
  const ss = opts.sigmaSpatial ?? 0.85, sr = opts.sigmaRange ?? 0.09, R = opts.radius ?? 1;
  const out = new Uint16Array(W * H);
  const sx = lo.w / W, sy = lo.h / H;
  const inv2ss = 1 / (2 * ss * ss), inv2sr = 1 / (2 * sr * sr * 255 * 255);
  // guide colour at each low-res sample centre (nearest high-res pixel)
  const gc = new Float32Array(lo.w * lo.h * 3);
  for (let j = 0; j < lo.h; j++) {
    const y = Math.min(H - 1, Math.floor((j + 0.5) / sy));
    for (let i = 0; i < lo.w; i++) {
      const x = Math.min(W - 1, Math.floor((i + 0.5) / sx));
      const o = (y * W + x) * 4, k = (j * lo.w + i) * 3;
      gc[k] = guide.data[o]!; gc[k + 1] = guide.data[o + 1]!; gc[k + 2] = guide.data[o + 2]!;
    }
  }
  for (let y = 0; y < H; y++) {
    const fy = (y + 0.5) * sy - 0.5, cj = Math.round(fy);
    for (let x = 0; x < W; x++) {
      const fx = (x + 0.5) * sx - 0.5, ci = Math.round(fx);
      const o = (y * W + x) * 4;
      const r = guide.data[o]!, g = guide.data[o + 1]!, b = guide.data[o + 2]!;
      let wf = 0, acc = 0, wsky = 0;
      for (let dj = -R; dj <= R; dj++) {
        const j = Math.min(lo.h - 1, Math.max(0, cj + dj));
        for (let di = -R; di <= R; di++) {
          const i = Math.min(lo.w - 1, Math.max(0, ci + di));
          const k = j * lo.w + i;
          const dx = i - fx, dy = j - fy;
          const c = (gc[k * 3]! - r) ** 2 + (gc[k * 3 + 1]! - g) ** 2 + (gc[k * 3 + 2]! - b) ** 2;
          const wt = Math.exp(-(dx * dx + dy * dy) * inv2ss - c * inv2sr) + 1e-12;
          const v = lo.data[k]!;
          if (v >= SKY_CODE) wsky += wt; else { wf += wt; acc += wt * v; }
        }
      }
      out[y * W + x] = wsky > wf ? SKY_CODE : Math.min(SKY_CODE - 1, Math.round(acc / wf));
    }
  }
  return { w: W, h: H, data: out };
}
