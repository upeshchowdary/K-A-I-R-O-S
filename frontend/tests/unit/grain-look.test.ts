import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { STOPS, read } from "@/grain/sections/leaf/look";

/** The phone must never call a visibly sick leaf healthy, or a clean one sick. Points were chosen by eye on the rendered plates. */
const map = async (set: "wide" | "tall") => { const { data, info } = await sharp(`public/grain/leaf/look-${set}.png`).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8ClampedArray(data), width: info.width, height: info.height }; };
const KNOWN = {
  wide: { healthy: [[0.527, 0.5], [0.53, 0.4], [0.6, 0.86]], blast: [[0.862, 0.38], [0.863, 0.53], [0.76, 0.87]], none: [[0.67, 0.22], [0.8, 0.58]] },
  tall: { healthy: [[0.35, 0.73], [0.19, 0.6], [0.13, 0.42], [0.27, 0.68]], blast: [[0.575, 0.685], [0.768, 0.42], [0.755, 0.36], [0.72, 0.83]], none: [[0.7, 0.6], [0.3, 0.25], [0.45, 0.5]] },
} as const;

describe("what the phone reads", () => {
  for (const set of ["wide", "tall"] as const) it(`is true to the ${set} picture`, async () => {
    const m = await map(set);
    for (const [answer, points] of Object.entries(KNOWN[set])) for (const [u, v] of points) expect(read(m, u, v, set), `${u}, ${v}`).toBe(answer);
    expect(STOPS[set].map(([u, v]) => read(m, u, v, set))).toEqual(["healthy", "blast"]);
  });
});
