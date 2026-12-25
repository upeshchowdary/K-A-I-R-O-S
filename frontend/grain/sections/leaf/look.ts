export type Reading = "blast" | "healthy" | "unsure" | "none";
/** Where the phone goes by itself, in parts of the rendered plate: a clean blade, then one with blast. */
export const STOPS: Record<"wide" | "tall", readonly (readonly [number, number])[]> = { wide: [[0.527, 0.50], [0.861, 0.357]], tall: [[0.35, 0.73], [0.575, 0.685]] };
/** Half the side of the square that is read, as a part of the plate's width: about what the corner marks on the phone's screen enclose. */
const REACH = { wide: 0.022, tall: 0.036 };

/**
 * Reads the map that was rendered with the plate (asset-pipeline/grain/pack-look.mjs): red is a lesion that can be seen, green a blade.
 * The answers are the true state of the leaf under the phone, not a guess from its colours. A spot at the very edge of view is "unsure".
 */
export function read(m: Pick<ImageData, "data" | "width" | "height">, u: number, v: number, set: "wide" | "tall"): Reading {
  const cx = Math.round(u * m.width), cy = Math.round(v * m.height), R = Math.round(m.width * REACH[set]); let leaf = 0, sick = 0, n = 0;
  for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) continue; const i = (y * m.width + x) * 4; n++; if (m.data[i]! > 127) sick++; if (m.data[i + 1]! > 127) leaf++;
  }
  if (!n) return "none"; if (sick / n > 0.016) return "blast"; if (leaf / n < 0.14) return "none"; return sick / n > 0.007 ? "unsure" : "healthy";
}
