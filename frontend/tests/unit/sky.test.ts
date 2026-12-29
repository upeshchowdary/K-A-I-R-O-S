import { describe, expect, it } from "vitest";
import { KEYS, RAIN, skyFor, solarElevation, type RGB } from "@/lib/sky";

// Vijayawada
const LAT = 16.51, LON = 80.61;

describe("solarElevation", () => {
  it("puts the sun high near local noon and below the horizon at local midnight (IST = UTC+5:30)", () => {
    expect(solarElevation(new Date("2026-12-17T06:45:00Z"), LAT, LON)).toBeGreaterThan(45); // 12:15 IST
    expect(solarElevation(new Date("2026-12-17T18:30:00Z"), LAT, LON)).toBeLessThan(-40); // 00:00 IST
  });
  it("crosses the horizon around a December sunrise in the delta (about 06:25 IST)", () => {
    expect(solarElevation(new Date("2026-12-17T00:30:00Z"), LAT, LON)).toBeLessThan(0); // 06:00 IST
    expect(solarElevation(new Date("2026-12-17T01:30:00Z"), LAT, LON)).toBeGreaterThan(0); // 07:00 IST
  });
});

describe("skyFor", () => {
  it("is night below civil twilight and day above it", () => {
    expect(skyFor(-30, 0).night).toBe(true);
    expect(skyFor(30, 0).night).toBe(false);
  });
  it("greys the sky when it rains", () => {
    expect(skyFor(30, 1).top).not.toBe(skyFor(30, 0).top);
  });
});

const lum = (c: RGB) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const onWhite = (c: RGB) => 1.05 / (lum(c) + 0.05);
describe("sky colours", () => {
  it("keep white text at WCAG AA (4.5:1) at every key and under rain", () => {
    for (const k of KEYS) { expect(onWhite(k.top)).toBeGreaterThanOrEqual(4.5); expect(onWhite(k.bottom)).toBeGreaterThanOrEqual(4.5); }
    for (const c of [...RAIN.day, ...RAIN.night]) expect(onWhite(c)).toBeGreaterThanOrEqual(4.5);
  });
});
