import { describe, expect, it } from "vitest";
import { plateXf } from "@/components/depth-engine/loadScene";

/** plate v (top origin) sampled at scene v (top origin) */
const sample = (xf: { x: number; y: number; z: number; w: number }, vScene: number) => 1 - ((1 - vScene) * xf.y + xf.w);

describe("sky plate mapping (contract v1.1)", () => {
  it("translates the storm plate so its horizon meets the scene sky horizon (no vertical scaling)", () => {
    const xf = plateXf(1600 / 1044, 5869 / 3829, 1.08, 0.5016, 0.37);
    expect(sample(xf, 0.37)).toBeCloseTo(0.5016, 6);
    expect(sample(xf, 0)).toBeGreaterThanOrEqual(0);          // never samples above the plate
    expect(xf.y).toBeCloseTo(xf.x * ((1600 / 1044) / (5869 / 3829)), 2); // same scale on both axes
  });
  it("without a horizon the plate is top-anchored with a small drift margin", () => {
    const xf = plateXf(1.5, 1.5, 1.04);
    expect(sample(xf, 0)).toBeGreaterThan(0);
    expect(sample(xf, 0)).toBeLessThan(0.03);
    expect(xf.x).toBeCloseTo(1 / 1.04, 9);
  });
});
