/**
 * Quality tiers. `detect-gpu` gives 0–3 (0 = no usable GPU → poster); drei's PerformanceMonitor then
 * steps the DPR down at runtime. Everything that costs GPU time scales from here.
 */

export type Tier = 0 | 1 | 2 | 3;

export interface TierSettings {
  tier: Tier;
  dprMax: number;       // device-pixel-ratio clamp
  dofSamples: number;   // golden-angle gather samples
  dofMaxPx: number;     // largest CoC radius in half-res pixels
  rainCount: number;    // instanced streaks
  splashCount: number;  // splash sites
  meshSegments: number; // segments on the long side of each layer mesh
  lensDrops: number;    // max simulated lens droplets
  lensTrails: boolean;  // trails + micro beads
  lensSimScale: number; // clear-field resolution relative to the drawing buffer
  renderScale: number;  // internal resolution factor (×DPR); < 1 on weaker GPUs
  sceneMaxPx?: number;  // widest scene plate to download (phones)
}

const TABLE: Record<Tier, Omit<TierSettings, "tier">> = {
  0: { dprMax: 1, dofSamples: 0, dofMaxPx: 0, rainCount: 0, splashCount: 0, meshSegments: 128, lensDrops: 0, lensTrails: false, lensSimScale: 0, renderScale: 0.75 },
  1: { dprMax: 1, dofSamples: 24, dofMaxPx: 10, rainCount: 1800, splashCount: 320, meshSegments: 256, lensDrops: 50, lensTrails: false, lensSimScale: 0.125, renderScale: 0.85 },
  2: { dprMax: 1.5, dofSamples: 36, dofMaxPx: 14, rainCount: 4200, splashCount: 720, meshSegments: 448, lensDrops: 120, lensTrails: true, lensSimScale: 0.2, renderScale: 1 },
  3: { dprMax: 2, dofSamples: 48, dofMaxPx: 18, rainCount: 6800, splashCount: 1200, meshSegments: 512, lensDrops: 180, lensTrails: true, lensSimScale: 0.25, renderScale: 1 },
};

export function tierSettings(tier: Tier, opts: { mobile?: boolean; devicePixelRatio?: number } = {}): TierSettings {
  const t = clampTier(tier);
  const base: TierSettings = { tier: t, ...TABLE[t] };
  if (opts.mobile && t > 0) {
    base.dprMax = Math.min(base.dprMax, 1.5);
    base.rainCount = Math.round(base.rainCount * 0.6);
    base.splashCount = Math.round(base.splashCount * 0.6);
    base.meshSegments = Math.min(base.meshSegments, 384);
    base.sceneMaxPx = 2560;
  }
  if (opts.devicePixelRatio) base.dprMax = Math.min(base.dprMax, Math.max(1, opts.devicePixelRatio));
  return base;
}

export function clampTier(n: number): Tier {
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(3, Math.round(n))) as Tier;
}

/** User quality preference overrides detection (`light` → 1, `high` → 3, `auto` → detected). */
export function resolveTier(detected: Tier, pref: "auto" | "light" | "high"): Tier {
  if (detected === 0) return 0;
  if (pref === "light") return 1;
  if (pref === "high") return 3;
  return detected;
}

/** One PerformanceMonitor step: lower the DPR first (cheapest visual loss), never below 1. */
export function stepDpr(current: number, max: number, dir: -1 | 1, min = 1): number {
  const next = dir < 0 ? current - 0.25 : current + 0.25;
  return Math.round(Math.min(max, Math.max(min, next)) * 100) / 100;
}

/**
 * Integrated GPUs (Intel UHD/Iris/Arc-iGPU, AMD APU "Radeon Graphics", Mali/Adreno are handled by
 * detect-gpu's mobile tables) benchmark well on detect-gpu's small test scenes but run this pipeline at
 * ~30 fps at 1080p. Cap them at tier 2 (fewer effects, DPR ≤ 1.5).
 */
export function capForGpu(tier: Tier, gpu: string | null | undefined): Tier {
  if (!gpu) return tier;
  const g = gpu.toLowerCase();
  const integrated = /intel/.test(g) && !/arc a\d{3}m?\b/.test(g) || /radeon(\(tm\))? graphics/.test(g) || /radeon vega \d+ graphics/.test(g);
  return integrated && tier > 2 ? 2 : tier;
}
