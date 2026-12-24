import { describe, expect, it } from "vitest"; import { contrast, lightAt, solarAzimuth, weights } from "@/grain/app/stage/light"; import { solarElevation } from "@/lib/sky";
const LAT = 16.506, LON = 80.648; const ink = [12 / 255, 26 / 255, 38 / 255] as const, white = [1, 1, 1] as const;
describe("the light on the field", () => {
  it("knows where the sun is over the delta", () => { // 24 Dec 2026: sunrise about 06:37 IST in the south-east, noon about 12:07, sunset about 17:38
    expect(solarElevation(new Date("2026-12-24T01:10:00Z"), LAT, LON)).toBeCloseTo(0, -1); expect(solarAzimuth(new Date("2026-12-24T01:20:00Z"), LAT, LON)).toBeGreaterThan(-70); expect(solarAzimuth(new Date("2026-12-24T01:20:00Z"), LAT, LON)).toBeLessThan(-60);
    expect(Math.abs(solarAzimuth(new Date("2026-12-24T06:37:00Z"), LAT, LON))).toBeLessThan(3); expect(solarElevation(new Date("2026-12-24T06:37:00Z"), LAT, LON)).toBeCloseTo(50, -0.5); expect(solarAzimuth(new Date("2026-12-24T11:50:00Z"), LAT, LON)).toBeGreaterThan(60);
  });
  it("keeps words readable on every sky, all year, dry, cloudy or wet", () => {
    let worst = 99; let where = "";
    for (let d = 0; d < 366; d += 14) for (let m = 0; m < 1440; m += 4) for (const w of [{ cloudPct: 5 }, { cloudPct: 60 }, { cloudPct: 100 }, { cloudPct: 100, rainMm: 5 }]) { const l = lightAt(new Date(Date.UTC(2026, 0, 1 + d, 0, m)), LAT, LON, w); for (const [n, c] of [["top", l.top], ["mid", l.mid]] as const) { const k = contrast(l.dark ? white : ink, c); if (k < worst) { worst = k; where = `${d} ${m} ${JSON.stringify(w)} ${n} ${l.elevation.toFixed(1)}`; } } }
    expect(worst, where).toBeGreaterThan(7);
  });
  it("mixes two neighbouring sun directions and no more", () => { for (const az of [-90, -60, -30, 0, 40, 80]) { const w = weights({ azimuth: az, elevation: 20 }); expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1); expect(w.filter((x) => x > 0)).toHaveLength(2); } });
});
import { moonAt } from "@/grain/app/stage/moon";
describe("the moon over the farm", () => {
  it("is full on the night of 24 December 2026 and new two weeks earlier", () => { expect(moonAt(new Date("2026-12-24T01:28:00Z"), LAT, LON).lit).toBeGreaterThan(.995); expect(moonAt(new Date("2026-12-09T00:52:00Z"), LAT, LON).lit).toBeLessThan(.01); });
  it("stands high at midnight when it is full in December", () => { const m = moonAt(new Date("2026-12-23T18:30:00Z"), LAT, LON); expect(m.elevation).toBeGreaterThan(65); expect(moonAt(new Date("2026-12-24T06:30:00Z"), LAT, LON).elevation).toBeLessThan(0); });
});
