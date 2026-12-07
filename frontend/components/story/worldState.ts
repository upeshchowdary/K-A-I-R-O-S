/**
 * Shared mutable world state. Written ONLY by the GSAP master timeline (or by the static/reduced
 * section observer); read every frame by StoryWorld. Plain object → no React re-renders per frame.
 */
export const PLATES = ["hero", "canopy", "aerial", "water", "harvest"] as const;
export type WorldPlate = (typeof PLATES)[number];
export const plateIndex = (p: WorldPlate) => PLATES.indexOf(p);

/** Per-plate composition metadata measured from the renders (sun position, dolly focus; uv, y up). */
export const PLATE_META: Record<WorldPlate, { sun: [number, number]; focus: [number, number] }> = {
  hero: { sun: [0.64, 0.51], focus: [0.6, 0.47] },
  canopy: { sun: [0.955, 0.63], focus: [0.5, 0.4] },
  aerial: { sun: [-1, -1], focus: [0.5, 0.5] },
  water: { sun: [-1, -1], focus: [0.5, 0.52] },
  harvest: { sun: [0.3, 0.5], focus: [0.45, 0.47] },
};

export const world = {
  a: 0, b: 0, mix: 0,      // plate crossfade
  dolly: 0,                // depth-weighted camera push (0..1)
  rice: 1, tone: 0,        // foreground blades presence + green→gold tone
  pollen: 0.8, leaves: 0,  // particles
  water: 0, mist: 0.6, cloud: 0.4, sun: 0.6, grade: 0,
  animate: true,           // false = still frame (reduced motion)
  quality: 2,
};
export type World = typeof world;
