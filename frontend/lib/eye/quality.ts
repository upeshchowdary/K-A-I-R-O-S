/**
 * Photo quality gate, run in the browser before anything is sent: a farmer with a weak signal
 * learns "retake" in milliseconds instead of after an upload. Pure functions on pixel arrays so
 * they are unit-tested; `prepare` does the canvas work.
 *
 * Thresholds are starting values (sharpness on a 256 px grey copy, mean brightness 0..255).
 * Calibrate them against the M04 training photos' quality stats before relying on them.
 */
import type { Quality, QualityIssue } from "./types";

export const GATE = { minSide: 320, minSharpness: 40, minLuma: 40, maxLuma: 228 } as const;
/** long side of the copy that is uploaded or read; enough for a 320 px model input and for label text */
export const UPLOAD_LONG_SIDE = 1600;

/** The first bytes of a JPEG, PNG or WebP. A file is what its bytes say, not what it was called: anything else is not sent to a reading service. */
export function isPhoto(b: Uint8Array): boolean {
  const at = (i: number, ...x: number[]) => x.every((v, k) => b[i + k] === v);
  return at(0, 0xff, 0xd8, 0xff) || at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) || (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50));
}

/** Rec. 601 luma of RGBA pixels -> grey array. */
export function toGrey(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!;
  return g;
}

/** Variance of the 4-neighbour Laplacian (the usual focus measure). */
export function laplacianVariance(g: Float32Array, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  let n = 0, sum = 0, sq = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = g[i - w]! + g[i + w]! + g[i - 1]! + g[i + 1]! - 4 * g[i]!;
      sum += v; sq += v * v; n++;
    }
  }
  const mean = sum / n;
  return sq / n - mean * mean;
}

export function mean(g: Float32Array): number {
  let s = 0;
  for (let i = 0; i < g.length; i++) s += g[i]!;
  return g.length ? s / g.length : 0;
}

export function judge(sharpness: number, luma: number, width: number, height: number): Quality {
  const issues: QualityIssue[] = [];
  if (Math.min(width, height) < GATE.minSide) issues.push("small");
  if (luma < GATE.minLuma) issues.push("dark");
  else if (luma > GATE.maxLuma) issues.push("bright");
  // a dark photo also reads as soft; name the cause the farmer can fix first
  if (sharpness < GATE.minSharpness && !issues.includes("dark")) issues.push("blurry");
  return { ok: issues.length === 0, issues, sharpness: Math.round(sharpness), luma: Math.round(luma), width, height };
}

/** Share of clearly green, saturated pixels: one weak signal the demo router uses. */
export function greenShare(rgba: Uint8ClampedArray): number {
  let green = 0, n = 0;
  for (let i = 0; i < rgba.length; i += 16) { // every 4th pixel is plenty
    const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max > 30 && g === max && g > r * 1.08 && g > b * 1.08 && (max - min) / max > 0.18) green++;
    n++;
  }
  return n ? green / n : 0;
}

export interface Prepared { quality: Quality; green: number; upload: Blob; previewUrl: string }

/**
 * Decode (EXIF orientation applied), measure, and make the upload copy (JPEG, long side
 * UPLOAD_LONG_SIDE). Throws "decode" when the browser cannot open the file (e.g. HEIC on Chrome).
 */
export async function prepare(file: Blob): Promise<Prepared> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("decode");
  }
  const { width, height } = bmp;
  const s = Math.min(1, 256 / Math.max(width, height));
  const sw = Math.max(1, Math.round(width * s)), sh = Math.max(1, Math.round(height * s));
  const small = new OffscreenCanvas(sw, sh).getContext("2d", { willReadFrequently: true })!;
  small.drawImage(bmp, 0, 0, sw, sh);
  const px = small.getImageData(0, 0, sw, sh).data;
  const grey = toGrey(px, sw, sh);
  const quality = judge(laplacianVariance(grey, sw, sh), mean(grey), width, height);

  const u = Math.min(1, UPLOAD_LONG_SIDE / Math.max(width, height));
  const big = new OffscreenCanvas(Math.round(width * u), Math.round(height * u));
  big.getContext("2d")!.drawImage(bmp, 0, 0, big.width, big.height);
  bmp.close();
  const upload = await big.convertToBlob({ type: "image/jpeg", quality: 0.86 });
  return { quality, green: greenShare(px), upload, previewUrl: URL.createObjectURL(upload) };
}
