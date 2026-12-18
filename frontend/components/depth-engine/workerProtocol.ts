import type { Grid8, SceneAnalysis } from "./analysis";

export interface WorkerRequest {
  id: number;
  bgPng: ArrayBuffer; fgPng: ArrayBuffer | null;
  nearM: number; farM: number; fovYDeg: number; aspect: number; gridW: number;
  fgRgba: Grid8 | null; masks: Grid8 | null; bgRgba: Grid8 | null;
  splashCount: number; seed: number;
  /** v1.2 lite geometry: colour guides (the encoded colour files, decoded on the worker's CPU) for joint-bilateral
   *  upsampling to `upsampleLong` px (long side) */
  guide: { bg: ArrayBuffer; fg: ArrayBuffer | null; upsampleLong: number } | null;
  /** the colour and mask files as bytes, for the worker to build the analysis grids itself (fgRgba/masks/bgRgba null) */
  gridSrc?: { bg: ArrayBuffer; fg: ArrayBuffer | null; masks: ArrayBuffer } | null;
}
export interface DepthPlane { w: number; h: number; data: Uint16Array }
export type WorkerResponse =
  | { id: number; ok: true; bg: DepthPlane; fg: DepthPlane | null; analysis: SceneAnalysis }
  | { id: number; ok: false; error: string };
