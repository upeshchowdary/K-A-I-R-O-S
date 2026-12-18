import { describe, expect, it } from "vitest";
import { FlashLimiter, Lightning, MAX_FLASHES_PER_S, MIN_STRIKE_GAP_S, strokeEnvelope } from "@/components/depth-engine/lightning";

describe("lightning rate limiter", () => {
  it("refuses strikes closer than 6 s", () => {
    const l = new FlashLimiter();
    expect(l.beginStrike(10)).toBe(true);
    expect(l.beginStrike(15.9)).toBe(false);
    expect(l.beginStrike(16)).toBe(true);
  });
  it("never allows more than 3 flashes in any 1 s window", () => {
    const l = new FlashLimiter();
    const ok = [0, 0.1, 0.2, 0.3, 0.5, 0.95, 1.05, 1.2].filter((t) => l.allowFlash(t));
    for (const t of ok) expect(ok.filter((x) => x <= t && t - x < 1).length).toBeLessThanOrEqual(MAX_FLASHES_PER_S);
    expect(ok).toEqual([0, 0.1, 0.2, 1.05, 1.2]);
  });
  it("a long simulated storm respects both limits (flash peaks)", () => {
    const L = new Lightning(3, 0);
    const peaks: number[] = [];
    let prev = 0, rising = false;
    for (let i = 0; i < 120 * 240; i++) {
      const t = i / 240, f = L.update(t, true);
      if (f > prev + 1e-6) rising = true;
      else if (rising && f < prev) { peaks.push(t); rising = false; }
      prev = f;
    }
    expect(peaks.length).toBeGreaterThan(3);
    for (const t of peaks) expect(peaks.filter((x) => x <= t && t - x < 1).length).toBeLessThanOrEqual(MAX_FLASHES_PER_S);
    // strike groups (peaks > 1 s apart start a new strike) are ≥ 6 s apart
    const starts = peaks.filter((t, i) => i === 0 || t - peaks[i - 1]! > 1);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(MIN_STRIKE_GAP_S - 0.05);
  });
  it("is silent when disabled", () => {
    const L = new Lightning(3, 0);
    for (let i = 0; i < 60 * 60; i++) expect(L.update(i / 60, false)).toBe(0);
  });
  it("stroke envelope: fast rise, exponential decay", () => {
    expect(strokeEnvelope(-0.01)).toBe(0);
    expect(strokeEnvelope(0.015)).toBeCloseTo(1, 6);
    expect(strokeEnvelope(0.5)).toBeLessThan(0.01);
  });
});
