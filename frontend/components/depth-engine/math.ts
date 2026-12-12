/**
 * Pure, unit-tested maths for the depth engine (no three.js, no DOM).
 * Units: metres, millimetres on the sensor, seconds. Sensor = full frame 36 × 24 mm.
 */

export const SENSOR_H_MM = 24;
export const SKY_CODE = 65535;
export const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ depth (contract `log-u16`) */

/** metres = near · (far/near)^(v/65535); 65535 = sky (returned as +Infinity). */
export function decodeLogU16(v: number, nearM: number, farM: number): number {
  if (v >= SKY_CODE) return Infinity;
  return nearM * Math.pow(farM / nearM, v / 65535);
}

/** Inverse of {@link decodeLogU16} (clamped to 0..65534 for finite depths; Infinity → sky). */
export function encodeLogU16(m: number, nearM: number, farM: number): number {
  if (!Number.isFinite(m)) return SKY_CODE;
  const v = Math.round((Math.log(Math.max(m, 1e-6) / nearM) / Math.log(farM / nearM)) * 65535);
  return Math.min(65534, Math.max(0, v));
}

/* ------------------------------------------------------------------ thin-lens optics */

/** Focal length (mm) of a pinhole with vertical FOV `fovYDeg` on a 24 mm-high sensor. */
export function focalLengthMm(fovYDeg: number): number {
  return SENSOR_H_MM / 2 / Math.tan((fovYDeg * DEG) / 2);
}

/**
 * Signed circle-of-confusion diameter on the sensor (mm) for an object at `zM` with the lens focused at
 * `focusM`. Thin lens: c = A·f·(z − s) / (z·(s − f)), A = f/N. Positive = behind the focus plane (far
 * field), negative = in front (near field). z = ∞ gives the far limit A·f/(s − f).
 */
export function cocMm(zM: number, focusM: number, fMm: number, fNumber: number): number {
  const s = Math.max(focusM * 1000, fMm * 1.001);
  const a = fMm / fNumber;
  const k = (a * fMm) / (s - fMm);
  if (!Number.isFinite(zM)) return k;
  return k * (1 - s / Math.max(zM * 1000, 1e-3));
}

/** The CoC scale K so that coc(z) = K·(1 − s/z) — what the shaders consume (mm). */
export function cocScaleMm(focusM: number, fMm: number, fNumber: number): number {
  return cocMm(Infinity, focusM, fMm, fNumber);
}

/** Sensor mm → render-target pixels when the full photo height (24 mm) spans `photoHeightPx` pixels. */
export function mmToPx(mm: number, photoHeightPx: number): number {
  return (mm / SENSOR_H_MM) * photoHeightPx;
}

/** Hyperfocal distance (m) for a circle of confusion `cMm` (0.03 mm = full frame convention). */
export function hyperfocalM(fMm: number, fNumber: number, cMm = 0.03): number {
  return ((fMm * fMm) / (fNumber * cMm) + fMm) / 1000;
}

/* ------------------------------------------------------------------ rain physics */

/** Terminal fall speed of a raindrop (m/s) from its diameter (mm), Atlas et al. (1973) fit. */
export function rainFallSpeed(diameterMm: number): number {
  return Math.max(0, 9.65 - 10.3 * Math.exp(-0.6 * diameterMm));
}

/** Streak length (m) a falling drop draws during one exposure: speed × shutter time. */
export function streakLengthM(speedMs: number, shutterS = 1 / 50): number {
  return speedMs * shutterS;
}

/* ------------------------------------------------------------------ critically damped spring */

export interface Spring { x: number; v: number }

/**
 * Exact critically damped spring step (frame-rate independent, never overshoots a fixed target from
 * rest). `omega` = natural frequency (rad/s); settle time ≈ 4.6/omega.
 */
export function springStep(s: Spring, target: number, omega: number, dt: number): Spring {
  if (dt <= 0) return { x: s.x, v: s.v };
  const e = Math.exp(-omega * dt);
  const d = s.x - target;
  const t = (s.v + omega * d) * dt;
  return { x: target + (d + t) * e, v: (s.v - omega * t) * e };
}

/** omega for a spring that covers half the distance (from rest) in `halfLifeS` seconds. */
export function omegaFromHalfLife(halfLifeS: number): number {
  // (1 + ωt)e^{−ωt} = 0.5  →  ωt ≈ 1.6783
  return 1.6783469900166605 / Math.max(halfLifeS, 1e-4);
}

/* ------------------------------------------------------------------ colour */

/** Linear sRGB (Rec.709 primaries) of a Planckian radiator at `kelvin`, luminance-normalised (Y = 1). */
export function kelvinToLinearRgb(kelvin: number): [number, number, number] {
  const T = Math.min(25000, Math.max(1000, kelvin));
  // Krystek (1985) rational approximation of the Planckian locus in CIE 1960 UCS
  const u = (0.860117757 + 1.54118254e-4 * T + 1.28641212e-7 * T * T) / (1 + 8.42420235e-4 * T + 7.08145163e-7 * T * T);
  const v = (0.317398726 + 4.22806245e-5 * T + 4.20481691e-8 * T * T) / (1 - 2.89741816e-5 * T + 1.61456053e-7 * T * T);
  const x = (3 * u) / (2 * u - 8 * v + 4);
  const y = (2 * v) / (2 * u - 8 * v + 4);
  const X = x / y, Y = 1, Z = (1 - x - y) / y;
  const r = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
  const g = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z;
  const b = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
  return [Math.max(r, 0), Math.max(g, 0), Math.max(b, 0)];
}

export function luminance(rgb: readonly [number, number, number]): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/**
 * White-balance gains that re-light a photo taken under `fromK` as if lit by `toK` (von Kries in linear
 * RGB), normalised so the luminance of a grey stays unchanged (WB never changes exposure).
 */
export function whiteBalanceGains(fromK: number, toK: number): [number, number, number] {
  const a = kelvinToLinearRgb(fromK), b = kelvinToLinearRgb(toK);
  const g: [number, number, number] = [b[0] / a[0], b[1] / a[1], b[2] / a[2]];
  const y = luminance(g);
  return [g[0] / y, g[1] / y, g[2] / y];
}

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
export function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/* ------------------------------------------------------------------ small helpers */

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Deterministic PRNG (mulberry32). Same seed → same sequence on every device. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Value at quantile q (0..1) of a numeric array (copy-sorted; non-finite values are ignored). */
export function quantile(values: ArrayLike<number>, q: number): number {
  const a: number[] = [];
  for (let i = 0; i < values.length; i++) { const v = values[i]!; if (Number.isFinite(v)) a.push(v); }
  if (!a.length) return NaN;
  a.sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.floor(q * (a.length - 1) + 0.5)))]!;
}
