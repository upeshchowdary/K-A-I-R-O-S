/**
 * Scene asset contract v1 / v1.1 (docs/frontend/overview/SCENE_ASSET_CONTRACT.md). The engine only
 * reads; the pipeline writes. Anything that does not validate is refused (poster-only fallback).
 */
import { z } from "zod";

const file = z.string().regex(/^[A-Za-z0-9._-]+$/, "plain file name inside the scene folder");
const colorTiers = z.record(z.string().regex(/^\d+$/), file);

const sourceSchema = z.object({
  file: z.string(), url: z.string(), author: z.string(), licence: z.string(),
  attribution: z.string().optional(), sha256: z.string().optional(),
});

const skyPlateSchema = z.object({
  color: colorTiers,
  source: z.union([z.literal("self"), sourceSchema]).optional(),
  horizonV: z.number().min(0).max(1).optional(),
});

export const sceneSchema = z.object({
  contract: z.number().min(1).max(1.99),
  shotId: z.string(),
  source: sourceSchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fovYDeg: z.number().min(5).max(140),
  depth: z.object({ encoding: z.literal("log-u16"), nearM: z.number().positive(), farM: z.number().positive() }),
  layers: z.array(z.object({
    id: z.enum(["bg", "fg"]),
    color: colorTiers,
    depth: file,
    normals: file,
    alpha: z.literal("in-color").optional(),
    /** v1.2: quarter-resolution geometry for the 2560/1600 tiers */
    lite: z.object({ depth: file, normals: file }).optional(),
  })).min(1),
  masks: file,
  poster: file,
  focusHints: z.array(z.object({ id: z.string(), u: z.number().min(0).max(1), v: z.number().min(0).max(1), r: z.number().positive().max(0.5).optional() })).optional().default([]),
  skyPlates: z.object({ calm: skyPlateSchema.optional(), storm: skyPlateSchema.optional() }).optional(),
  stats: z.record(z.string(), z.unknown()).optional(),
});

export type SceneJson = z.infer<typeof sceneSchema>;
export type ColorTiers = Record<string, string>;

export const SCENE_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function sceneBaseUrl(sceneId: string): string {
  if (!SCENE_ID_RE.test(sceneId)) throw new Error(`invalid scene id: ${sceneId}`);
  return `/overview/scenes/${sceneId}/`;
}

export function parseScene(json: unknown): SceneJson {
  const s = sceneSchema.parse(json);
  if (!s.layers.some((l) => l.id === "bg")) throw new Error("scene has no bg layer");
  if (s.depth.farM <= s.depth.nearM) throw new Error("depth.farM must exceed nearM");
  return s;
}

/**
 * Pick the smallest colour tier whose width covers `neededPx` (the on-screen width the image is
 * stretched across, in device pixels). Falls back to the largest tier.
 */
export function pickColorTier(tiers: ColorTiers, neededPx: number): string {
  const widths = Object.keys(tiers).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (!widths.length) throw new Error("no colour tiers");
  const w = widths.find((x) => x >= neededPx * 0.92) ?? widths[widths.length - 1]!;
  return tiers[String(w)]!;
}
