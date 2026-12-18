import { describe, expect, it } from "vitest";
import { CH01_KEYS, PHASE_PROGRESS, completeKeys, easeSineInOut, phaseAt, sampleChannels } from "@/components/depth-engine/timeline";
import { CALM } from "@/components/depth-engine/store";

const keys = completeKeys(CH01_KEYS);

describe("ch01 scroll script", () => {
  it("keys are strictly ordered over 0..1 and complete", () => {
    expect(keys[0]!.at).toBe(0); expect(keys.at(-1)!.at).toBe(1);
    for (let i = 1; i < keys.length; i++) expect(keys[i]!.at).toBeGreaterThan(keys[i - 1]!.at);
    for (const k of keys) expect(Object.keys(k.ch).sort()).toEqual(Object.keys(CALM).sort());
  });
  it("values stay in range (drift −1..1, everything else 0..1)", () => {
    for (const k of keys) for (const [n, v] of Object.entries(k.ch)) {
      if (n === "drift") expect(Math.abs(v)).toBeLessThanOrEqual(1); else { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });
  it("starts as the untouched photo and ends in golden light without rain", () => {
    expect(sampleChannels(keys, 0)).toEqual({ ...CALM });
    const end = sampleChannels(keys, 1);
    expect(end.golden).toBe(1); expect(end.rain).toBe(0); expect(end.lens).toBe(0); expect(end.lightning).toBe(0);
  });
  it("is continuous (no jumps when scrubbing) and exactly reversible (pure function of p)", () => {
    let prev = sampleChannels(keys, 0);
    for (let i = 1; i <= 2000; i++) {
      const cur = sampleChannels(keys, i / 2000);
      for (const k of Object.keys(cur) as Array<keyof typeof cur>) expect(Math.abs(cur[k] - prev[k])).toBeLessThan(0.02);
      prev = cur;
    }
    expect(sampleChannels(keys, 0.6137)).toEqual(sampleChannels(keys, 0.6137));
  });
  it("lens rain and lightning only in the heavy phase", () => {
    for (let p = 0; p <= 1; p += 0.01) {
      const c = sampleChannels(keys, p);
      if (c.lens > 0.05 || c.lightning > 0.5) expect(phaseAt(p)).toBe("heavy");
    }
  });
  it("phase probes land in their phase", () => {
    for (const [ph, p] of Object.entries(PHASE_PROGRESS)) expect(phaseAt(p)).toBe(ph);
  });
  it("uses the same ease as GSAP sine.inOut", () => {
    expect(easeSineInOut(0)).toBeCloseTo(0, 12); expect(easeSineInOut(0.5)).toBeCloseTo(0.5, 12); expect(easeSineInOut(1)).toBeCloseTo(1, 12);
  });
});
