import { describe, expect, it } from "vitest";
import { clampTier, resolveTier, stepDpr, tierSettings, type Tier } from "@/components/depth-engine/tiers";

describe("tier mapping", () => {
  it("costs grow monotonically with the tier", () => {
    const keys = ["dprMax", "dofSamples", "rainCount", "splashCount", "meshSegments", "lensDrops"] as const;
    for (let t = 1; t < 3; t++) for (const k of keys) expect(tierSettings((t + 1) as Tier)[k]).toBeGreaterThanOrEqual(tierSettings(t as Tier)[k]);
  });
  it("tier 0 is poster-only (no rain, DOF or lens)", () => {
    const s = tierSettings(0);
    expect([s.rainCount, s.dofSamples, s.lensDrops]).toEqual([0, 0, 0]);
  });
  it("DOF uses 24–48 golden-angle samples", () => {
    expect(tierSettings(1).dofSamples).toBe(24);
    expect(tierSettings(3).dofSamples).toBe(48);
  });
  it("DPR is clamped to 1–2 and by the device", () => {
    expect(tierSettings(3).dprMax).toBe(2);
    expect(tierSettings(3, { devicePixelRatio: 1.25 }).dprMax).toBe(1.25);
    expect(tierSettings(3, { mobile: true }).dprMax).toBe(1.5);
  });
  it("mobile scales rain down", () => { expect(tierSettings(3, { mobile: true }).rainCount).toBeLessThan(tierSettings(3).rainCount); });
  it("user preference overrides detection, but never revives a no-GPU device", () => {
    expect(resolveTier(3, "light")).toBe(1);
    expect(resolveTier(1, "high")).toBe(3);
    expect(resolveTier(0, "high")).toBe(0);
    expect(resolveTier(2, "auto")).toBe(2);
  });
  it("clamps odd inputs", () => { expect(clampTier(7)).toBe(3); expect(clampTier(-1)).toBe(0); expect(clampTier(NaN)).toBe(1); });
  it("PerformanceMonitor steps the DPR by 0.25 within [1, max]", () => {
    expect(stepDpr(2, 2, -1)).toBe(1.75);
    expect(stepDpr(1, 2, -1)).toBe(1);
    expect(stepDpr(1.9, 2, 1)).toBe(2);
  });
});
