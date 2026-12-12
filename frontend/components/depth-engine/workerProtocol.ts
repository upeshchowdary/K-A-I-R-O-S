import type { Grid8, SceneAnalysis } from "./analysis";

export interface WorkerRequest {
  id: number;
  bgPng: ArrayBuffer; fgPng: ArrayBuffer | null;
  nearM: number; farM: number; fovYDeg: number; aspect: number; gridW: number;
  fgRgba: Grid8 | null; masks: Grid8 | null; bgRgba: Grid8 | null;
  splashCount: number; seed: number;
  /** v1.2 lite geometry: colour guides for joint-bilateral upsampling to `upsampleLong` px (long side) */
  guide: { bg: ImageBitmap; fg: ImageBitmap | null; upsampleLong: number } | null;
}
export interface DepthPlane { w: number; h: number; data: Uint16Array }
export type WorkerResponse =
  | { id: number; ok: true; bg: DepthPlane; fg: DepthPlane | null; analysis: SceneAnalysis }
  | { id: number; ok: false; error: string };
