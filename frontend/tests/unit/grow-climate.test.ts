// Climate math for the Grow engine, on synthetic data with known answers.
import { describe, expect, it } from "vitest";
import econ from "@/data/grow/economics.json";
import { moneyFor } from "@/lib/grow/economics";
import { calendar, climateRisks, effectiveRain, kcAt, outlookRisks, soilTestRisks, stageWord, waterBudget, type Agro, type Normals } from "@/lib/grow/climate";

const agro: Agro = {
  kc: { ini: 0.4, mid: 1.2, end: 0.6 }, stages: { ini: 0.2, dev: 0.3, mid: 0.3, late: 0.2 }, flowering: { from: 0.5, to: 0.6 },
  critical: [{ name: "Flowering", from: 0.45, to: 0.65, why: "seed set" }], heatFlowerC: 35, coldC: 15, tOpt: { min: 20, max: 30 },
  waterMm: { min: 400, max: 600 }, rootDepthM: { min: 0.5, max: 1 }, salinity: { thresholdDsM: 3, slopePct: 12, class: "moderately-sensitive" },
  ph: { min: 6, max: 7.5 }, harvestRain: { sensitive: true, why: "Pods shatter." }, ky: 1.1,
};
const flat = (o: Partial<Normals["months"][number]> = {}): Normals => ({
  place: "Test", level: "district",
  months: Array.from({ length: 12 }, (_, i) => ({ m: i + 1, tMax: 32, tMin: 20, rainMm: 0, rainP20Mm: 0, rainP80Mm: 0, et0Mm: 150, hotYearsPct: 0, ...o })),
});

describe("FAO-56 crop coefficient curve", () => {
  it("is flat, rises, holds and falls at the stage boundaries", () => {
    expect(kcAt(agro, 0.1)).toBe(0.4);
    expect(kcAt(agro, 0.35)).toBeCloseTo(0.8, 5); // halfway through development
    expect(kcAt(agro, 0.65)).toBe(1.2);
    expect(kcAt(agro, 1)).toBeCloseTo(0.6, 5);
  });
});

describe("effective rainfall (FAO/USDA monthly)", () => {
  it("uses 0.8P−25 above 75 mm and 0.6P−10 below, never negative", () => {
    expect(effectiveRain(200)).toBe(135);
    expect(effectiveRain(50)).toBe(20);
    expect(effectiveRain(5)).toBe(0);
  });
});

describe("water budget", () => {
  it("dry climate: need equals crop water use; paddy adds preparation and percolation", () => {
    const w = waterBudget("maize", agro, "2027-01-01", 100, flat(), "loam")!;
    // mean Kc over the season = 0.2*0.4 + 0.3*0.8 + 0.3*1.2 + 0.2*0.9 = 0.86; ET0 ≈ 150/31 mm/day in Jan
    expect(w.etcMm).toBeGreaterThan(380);
    expect(w.etcMm).toBeLessThan(460);
    expect(w.needMm).toBe(w.etcMm);
    const p = waterBudget("paddy", agro, "2027-01-01", 100, flat(), "clay")!;
    expect(p.paddyExtraMm).toBe(400); // 200 mm puddling + 2 mm/day × 100 days
    expect(p.needMm).toBe(Math.round((p.etcMm + 400) / 10) * 10);
  });
  it("wet climate covers the need; a dry year needs more", () => {
    const w = waterBudget("maize", agro, "2027-07-01", 100, flat({ rainMm: 250, rainP20Mm: 120 }), "loam")!;
    expect(w.needMm).toBe(0);
    expect(w.needDryMm).toBeGreaterThan(0);
  });
  it("counts only the days left when asked from a later date", () => {
    const all = waterBudget("maize", agro, "2027-01-01", 100, flat(), "loam")!;
    const rest = waterBudget("maize", agro, "2027-01-01", 100, flat(), "loam", "2027-02-20")!;
    expect(rest.etcMm).toBeLessThan(all.etcMm);
  });
});

describe("climate risks", () => {
  const cal = calendar(agro, "2027-01-01", 100);
  it("names the flowering months and compares highs with the crop's limit", () => {
    expect(climateRisks("Test", agro, cal, flat({ tMax: 33 })).reasons.some((r) => r.tone === "plus" && /Flowers in Feb/.test(r.text.en))).toBe(true);
    expect(climateRisks("Test", agro, cal, flat({ tMax: 36 })).reasons.some((r) => r.tone === "minus" && /limit/.test(r.text.en))).toBe(true);
    expect(climateRisks("Test", agro, cal, flat({ tMax: 41 })).reasons.some((r) => r.tone === "stop")).toBe(true);
  });
  it("warns of rain at harvest for crops it damages, and cold nights at flowering", () => {
    expect(climateRisks("Test", agro, cal, flat({ rainMm: 150 })).reasons.some((r) => /Harvest falls/.test(r.text.en))).toBe(true);
    expect(climateRisks("Test", agro, cal, flat({ tMin: 12 })).reasons.some((r) => /Nights/.test(r.text.en))).toBe(true);
  });
  it("knows the stage on a date", () => {
    expect(stageWord(cal, "2027-01-05")).toBe("establishing");
    expect(stageWord(cal, "2027-02-22")).toBe("flowering");
    expect(stageWord(cal, "2027-04-01")).toBe("ripening");
    expect(stageWord(cal, "2027-05-01")).toBe("done");
  });
});

describe("soil test", () => {
  it("salinity yield loss follows threshold and slope (FAO-29)", () => {
    expect(soilTestRisks("Test", agro, { ecDsM: 5 })[0]!.text.en).toMatch(/about 24%/); // 12 × (5 − 3)
    expect(soilTestRisks("Test", agro, { ecDsM: 9 })[0]!.tone).toBe("stop"); // 72%
    expect(soilTestRisks("Test", agro, { ph: 8.6 })[0]!.text.en).toMatch(/above/);
    expect(soilTestRisks("Test", agro, { ph: 7 })[0]!.tone).toBe("plus");
  });
});

describe("forecast against the job", () => {
  const o = (days: { rainMm?: number; windKmh?: number; tMax?: number }[]) => ({
    place: "Test", alerts: [],
    days: days.map((d, i) => ({ date: `2027-01-0${i + 1}`, tMax: d.tMax ?? 30, tMin: 20, rainMm: d.rainMm ?? 0, rainProb: 50, windKmh: d.windKmh ?? 5 })),
  });
  it("holds sowing before heavy rain, spraying before wind, and skips an AWD irrigation before rain", () => {
    expect(outlookRisks("sow", o([{ rainMm: 30 }, { rainMm: 30 }]), "2027-01-01")[0]!.text.en).toMatch(/sow after it/);
    expect(outlookRisks("spray", o([{ windKmh: 22 }]), "2027-01-01")[0]!.text.en).toMatch(/Wind/);
    expect(outlookRisks("awd", o([{ rainMm: 25 }]), "2027-01-01")[0]!.tone).toBe("plus");
    expect(outlookRisks("sow", o([{}, {}, {}]), "2027-01-01")).toEqual([]);
  });
});

describe("official money per acre", () => {
  it("paddy, kharif: MSP × AP kharif yield, CACP cost at its own yield, margins and break-even", () => {
    const m = moneyFor("paddy", "kharif")!;
    const e = econ as unknown as { msp: Record<string, { rsPerQuintal: number }>; cost: Record<string, { a2flRsPerQuintal: number; cacpYieldQtlPerHa: number }>; yield: Record<string, { kharifByYear: Record<string, number> }> };
    const ky = Object.values(e.yield.paddy!.kharifByYear);
    const qAcre = Math.round((ky.reduce((a, b) => a + b, 0) / ky.length / 100) * 0.40468564224 * 10) / 10;
    expect(m.yieldQPerAcre).toBe(qAcre);
    expect(m.price?.rsPerQuintal).toBe(e.msp.paddy!.rsPerQuintal);
    expect(m.grossRs).toBe(Math.round((e.msp.paddy!.rsPerQuintal * qAcre) / 100) * 100);
    expect(m.costA2flRs).toBe(Math.round((e.cost.paddy!.a2flRsPerQuintal * e.cost.paddy!.cacpYieldQtlPerHa * 0.40468564224) / 100) * 100);
    expect(m.marginA2flRs).toBe(m.grossRs! - m.costA2flRs!);
    expect(m.marginC2Rs!).toBeLessThan(m.marginA2flRs!);
    expect(m.sources.length).toBeGreaterThanOrEqual(2);
  });
  it("cotton uses the kapas yield, crops without MSP say so, a dry rain-fed year cuts yield by Ky", () => {
    expect(moneyFor("cotton", "kharif")!.notes.join(" ")).toMatch(/kapas/);
    const chilli = moneyFor("chilli", "kharif")!;
    expect(chilli.price).toBeNull();
    expect(chilli.notes.join(" ")).toMatch(/mandi/);
    expect(moneyFor("groundnut", "kharif", { irrigated: false, ky: 0.7, dryCoverPct: 50 })!.dryYearCutPct).toBe(35);
    expect(moneyFor("groundnut", "kharif", { irrigated: true, ky: 0.7, dryCoverPct: 50 })!.dryYearCutPct).toBeNull();
  });
});
