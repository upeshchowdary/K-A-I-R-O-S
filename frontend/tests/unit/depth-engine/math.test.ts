import { describe, expect, it } from "vitest";
import {
  cocMm, cocScaleMm, decodeLogU16, encodeLogU16, focalLengthMm, hyperfocalM, kelvinToLinearRgb, luminance,
  mmToPx, omegaFromHalfLife, rainFallSpeed, springStep, streakLengthM, whiteBalanceGains, SKY_CODE, type Spring,
} from "@/components/depth-engine/math";

describe("log-u16 depth (contract)", () => {
  it("decodes the end points and the sky code", () => {
    expect(decodeLogU16(0, 0.8, 4000)).toBeCloseTo(0.8, 10);
    expect(decodeLogU16(65535 - 1, 0.8, 4000)).toBeLessThan(4000);
    expect(decodeLogU16(SKY_CODE, 0.8, 4000)).toBe(Infinity);
  });
  it("is the geometric midpoint at half code", () => {
    expect(decodeLogU16(32767.5, 1, 100)).toBeCloseTo(10, 6);
  });
  it("round-trips within the code step (≤ 0.02 % relative)", () => {
    for (const m of [0.9, 2.5, 17, 333, 3999]) {
      const back = decodeLogU16(encodeLogU16(m, 0.8, 4000), 0.8, 4000);
      expect(Math.abs(back / m - 1)).toBeLessThan(2e-4);
    }
    expect(encodeLogU16(Infinity, 0.8, 4000)).toBe(SKY_CODE);
  });
});

describe("thin-lens optics", () => {
  it("derives the focal length from the vertical FOV on a 24 mm sensor", () => {
    expect(focalLengthMm(48.2)).toBeCloseTo(12 / Math.tan((24.1 * Math.PI) / 180), 9);
    expect(focalLengthMm(48.2)).toBeCloseTo(26.8, 1);
    expect(focalLengthMm(2 * Math.atan(12 / 50) * 180 / Math.PI)).toBeCloseTo(50, 6);
  });
  it("matches the textbook CoC (50 mm f/2, focus 2 m, object at 4 m ≈ 0.32 mm)", () => {
    // c = A f (z − s) / (z (s − f)) = 25·50·2000 / (4000·1950)
    expect(cocMm(4, 2, 50, 2)).toBeCloseTo((25 * 50 * 2000) / (4000 * 1950), 9);
  });
  it("is zero at the focus plane, negative in front, positive behind, bounded at infinity", () => {
    expect(cocMm(5, 5, 35, 4)).toBeCloseTo(0, 12);
    expect(cocMm(2, 5, 35, 4)).toBeLessThan(0);
    expect(cocMm(50, 5, 35, 4)).toBeGreaterThan(0);
    expect(cocMm(1e9, 5, 35, 4)).toBeCloseTo(cocScaleMm(5, 35, 4), 6);
  });
  it("focusing at the hyperfocal distance gives c = 0.03 mm at infinity", () => {
    const f = 27, N = 4;
    expect(cocScaleMm(hyperfocalM(f, N), f, N)).toBeCloseTo(0.03, 4);
  });
  it("converts sensor mm to pixels by the photo height", () => {
    expect(mmToPx(24, 2160)).toBe(2160);
    expect(mmToPx(0.03, 2160)).toBeCloseTo(2.7, 9);
  });
});

describe("critically damped spring", () => {
  const run = (dt: number, T: number) => { let s: Spring = { x: 0, v: 0 }; const w = omegaFromHalfLife(0.25); for (let t = 0; t < T - 1e-9; t += dt) s = springStep(s, 1, w, dt); return s; };
  it("covers half the distance in one half-life", () => { expect(run(1 / 600, 0.25).x).toBeCloseTo(0.5, 2); });
  it("never overshoots from rest and settles", () => {
    let s: Spring = { x: 0, v: 0 }; const w = omegaFromHalfLife(0.2);
    for (let i = 0; i < 600; i++) { s = springStep(s, 1, w, 1 / 60); expect(s.x).toBeLessThanOrEqual(1 + 1e-12); }
    expect(s.x).toBeCloseTo(1, 6);
  });
  it("is frame-rate independent (exact integration)", () => {
    expect(run(1 / 30, 1).x).toBeCloseTo(run(1 / 144, 1).x, 6);
  });
  it("is a no-op for dt ≤ 0", () => { expect(springStep({ x: 0.3, v: 2 }, 1, 10, 0)).toEqual({ x: 0.3, v: 2 }); });
});

describe("colour", () => {
  it("white balance gains preserve luminance", () => {
    for (const [a, b] of [[6500, 7400], [6500, 5200], [6500, 8400]] as const) expect(luminance(whiteBalanceGains(a, b))).toBeCloseTo(1, 9);
  });
  it("cooler light raises blue, warmer light raises red", () => {
    const cool = whiteBalanceGains(6500, 8000), warm = whiteBalanceGains(6500, 4500);
    expect(cool[2]).toBeGreaterThan(cool[0]);
    expect(warm[0]).toBeGreaterThan(warm[2]);
  });
  it("Planckian 6500 K is near neutral", () => {
    const [r, g, b] = kelvinToLinearRgb(6500);
    expect(Math.abs(r / g - 1)).toBeLessThan(0.12);
    expect(Math.abs(b / g - 1)).toBeLessThan(0.12);
  });
});

describe("rain physics", () => {
  it("fall speed follows Atlas et al. (2 mm ≈ 6.5 m/s, large drops < 9.65 m/s)", () => {
    expect(rainFallSpeed(2)).toBeCloseTo(6.55, 2);
    expect(rainFallSpeed(6)).toBeLessThan(9.65);
  });
  it("streak length = speed × 1/50 s shutter", () => { expect(streakLengthM(6.5)).toBeCloseTo(0.13, 9); });
});
