export type Reading = "blast" | "healthy" | "none";
/** Where the phone goes by itself, in parts of the rendered plate: a clean blade, then one with blast. */
export const STOPS: Record<"wide" | "tall", readonly (readonly [number, number])[]> = { wide: [[0.527, 0.50], [0.862, 0.38]], tall: [[0.35, 0.73], [0.575, 0.685]] };

/** Looks at the picture under the middle of the phone, as a person would: is there a blade, and does it carry brown and ash-grey spots? */
export function read(m: ImageData, u: number, v: number): Reading {
  const cx = Math.round(u * m.width), cy = Math.round(v * m.height), R = Math.round(m.width * 0.022); let leaf = 0, sick = 0, n = 0;
  for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) continue; const i = (y * m.width + x) * 4, r = m.data[i]!, g = m.data[i + 1]!, b = m.data[i + 2]!; n++;
    if (g > 62 && g > b * 1.25) leaf++; if (r > 74 && r > g * 1.04 && r > b * 1.35) sick++;
  }
  if (!n) return "none"; return sick / n > 0.028 ? "blast" : leaf / n > 0.16 ? "healthy" : "none";
}
