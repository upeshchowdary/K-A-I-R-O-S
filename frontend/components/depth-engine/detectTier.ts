/**
 * GPU tier via detect-gpu (MIT), with its benchmark tables bundled from node_modules instead of the
 * default unpkg CDN (frontend-only contract: no external requests; the CSP would block them anyway).
 */
import { getGPUTier, type ModelEntry } from "detect-gpu";
import { capForGpu, clampTier, type Tier } from "./tiers";

const BENCH: Record<string, () => Promise<{ default: unknown }>> = {
  "d-adreno.json": () => import("detect-gpu/dist/benchmarks/d-adreno.json"),
  "d-amd.json": () => import("detect-gpu/dist/benchmarks/d-amd.json"),
  "d-apple.json": () => import("detect-gpu/dist/benchmarks/d-apple.json"),
  "d-geforce.json": () => import("detect-gpu/dist/benchmarks/d-geforce.json"),
  "d-intel.json": () => import("detect-gpu/dist/benchmarks/d-intel.json"),
  "d-nvidia.json": () => import("detect-gpu/dist/benchmarks/d-nvidia.json"),
  "d-radeon.json": () => import("detect-gpu/dist/benchmarks/d-radeon.json"),
  "m-adreno.json": () => import("detect-gpu/dist/benchmarks/m-adreno.json"),
  "m-apple.json": () => import("detect-gpu/dist/benchmarks/m-apple.json"),
  "m-apple-ipad.json": () => import("detect-gpu/dist/benchmarks/m-apple-ipad.json"),
  "m-intel.json": () => import("detect-gpu/dist/benchmarks/m-intel.json"),
  "m-mali.json": () => import("detect-gpu/dist/benchmarks/m-mali.json"),
  "m-mali-t.json": () => import("detect-gpu/dist/benchmarks/m-mali-t.json"),
  "m-nvidia.json": () => import("detect-gpu/dist/benchmarks/m-nvidia.json"),
  "m-powervr.json": () => import("detect-gpu/dist/benchmarks/m-powervr.json"),
  "m-samsung.json": () => import("detect-gpu/dist/benchmarks/m-samsung.json"),
};

export interface DetectedGpu { tier: Tier; mobile: boolean; gpu: string | null }

export async function detectTier(): Promise<DetectedGpu> {
  try {
    const r = await getGPUTier({
      override: {
        loadBenchmarks: async (file: string) => {
          const load = BENCH[file];
          if (!load) throw new Error(`no bundled benchmark ${file}`);
          return (await load()).default as ModelEntry[];
        },
      },
    });
    // FALLBACK/BLOCKLISTED with tier ≥ 1 still run; only "no WebGL" or tier 0 means poster-only
    const tier = r.type === "WEBGL_UNSUPPORTED" ? 0 : r.tier === 0 && r.type === "BLOCKLISTED" ? 0 : clampTier(r.type === "FALLBACK" ? Math.max(r.tier, 2) : Math.max(r.tier, 1));
    return { tier: capForGpu(tier, r.gpu), mobile: !!r.isMobile, gpu: r.gpu ?? null };
  } catch {
    return { tier: 2, mobile: matchMedia("(pointer: coarse)").matches, gpu: null };
  }
}
