// @vitest-environment node
/** Outlook rules, walked through what really happens at mandis. */
import { describe, expect, it } from "vitest";
import { baseline, cropContext, enough, featureRow, isoDay, ordinal, type Series } from "@/lib/forecast/features";
import { makeOutlook, quantiles, type ModelFile, type StoredSeries } from "@/lib/forecast/outlook";
import { runTrees } from "@/lib/forecast/trees";
import { direction, inTens, outlookSchema, type OutlookPoint } from "@/lib/forecast/types";

const TODAY = "2026-12-24", now = ordinal(TODAY);
const key = { market: "IN-AP.mkt.guntur-apmc", crop: "dry-chillies", variety: "dry-chillies.teja", grade: "faq" };
const model: ModelFile = {
  version: "test", horizons: [1, 3, 7, 14], trained_to: "2026-12-23", tested: ["2025-12-08", "2026-12-07"],
  crops: {
    "chilli-dry": { id: 0, seen: [2000, 40000], cells: [1, 3, 7, 14].map((h) => ({ method: "LAST_OBSERVED", range: [0.01 * h, 0.02 * h], covered: 0.81, n: 900, same: 0.2, moved: 0.75, error: 0.05 })) },
    beans: { id: 1, seen: [1, 2], cells: [null, null, null, null] },
  },
  trees: [[], [], [], []],
};
const reported = (agoAndPrice: [number, number][]): StoredSeries => {
  const rows = [...agoAndPrice].sort((a, b) => b[0] - a[0]);
  return { ...key, days: rows.map(([ago]) => now - ago), modal: rows.map(([, p]) => p), low: rows.map(([, p]) => p - 100), high: rows.map(([, p]) => p + 100) };
};
const steady = (from = 1, n = 20, price = 15000) => Array.from({ length: n }, (_, i): [number, number] => [from + i, price]);
const ask = (s: StoredSeries | undefined, more: Partial<Parameters<typeof makeOutlook>[0]> = {}) =>
  makeOutlook({ model, source: "AGMARKNET", cropKey: "chilli-dry", series: s, key, sameCrop: s ? [s] : [], today: TODAY, unread: [], reading: false, ...more });

describe("when there is an outlook", () => {
  it("gives low, middle and high in paise for the tested days, dated from today", () => {
    const o = ask(reported(steady()));
    expect(o.status).toBe("ok");
    expect(o.points.map((p) => p.date)).toEqual(["2026-12-25", "2026-12-27", "2026-12-31", "2027-01-07"]);
    for (const p of o.points) { expect(p.low).toBeLessThanOrEqual(p.mid); expect(p.mid).toBeLessThanOrEqual(p.high); expect(p.mid).toBe(1_500_000); }
    expect(o.last).toEqual({ date: "2026-12-23", modal: 1_500_000 });
    expect(outlookSchema.parse(o)).toEqual(o);
  });

  it("counts from tomorrow when the mandi has already reported today", () => {
    const o = ask(reported(steady(0)));
    expect(o.last!.date).toBe(TODAY);
    expect(o.points[0]!.date).toBe("2026-12-26");
  });

  it("still answers when the mandi was shut for some days, and says how old the last price is", () => {
    const o = ask(reported(steady(6)));
    expect(o.status).toBe("ok");
    expect(o.last!.date).toBe("2026-12-18");
  });

  it("keeps the days it could not read in the answer", () => {
    expect(ask(reported(steady(3)), { unread: ["2026-12-23", "2026-12-22"] }).unread).toEqual(["2026-12-23", "2026-12-22"]);
  });
});

describe("when there is none, it says why and never guesses", () => {
  it("refuses a last report older than 7 days", () => {
    expect(ask(reported(steady(7))).status).toBe("ok");
    const o = ask(reported(steady(8)));
    expect(o.status).toBe("old-report");
    expect(o.points).toEqual([]);
  });
  it("refuses a mandi that reports now and then", () => {
    const o = ask(reported([[1, 15000], [9, 15100], [20, 14900], [27, 15000], [50, 15000]]));
    expect(o.status).toBe("few-reports");
    expect(o.reports).toEqual({ last28: 4, last90: 5 });
  });
  it("refuses a price per kg typed for a price per quintal", () => {
    const o = ask(reported([[1, 150], ...steady(2)]));
    expect(o.status).toBe("unusual-price");
    expect(o.points).toEqual([]);
  });
  it("refuses a lost zero and a tenfold price that lie inside what the crop has ever cost", () => {
    // 3,000 and 30,000 are both prices this crop has had, but not from one day to the next at one mandi
    expect(ask(reported([[1, 3000], ...steady(2)])).status).toBe("unusual-price");
    expect(ask(reported([[1, 30000], ...steady(2, 20, 7000)])).status).toBe("unusual-price");
  });
  it("refuses a mandi that always reports per kg while the others report per quintal", () => {
    const wide = { ...model, crops: { ...model.crops, "chilli-dry": { ...model.crops["chilli-dry"]!, seen: [12, 40000] as [number, number] } } };
    const perKg = reported(steady(1, 20, 150)), others = [14000, 15000, 16000].map((p) => reported(steady(1, 20, p)));
    expect(ask(perKg, { model: wide, sameCrop: [perKg, ...others] }).status).toBe("unusual-price");
    expect(ask(others[0], { model: wide, sameCrop: [perKg, ...others] }).status).toBe("ok");
  });
  it("still answers when a price doubles, because that does happen", () => {
    expect(ask(reported([[1, 30000], ...steady(2)])).status).toBe("ok");
  });
  it("refuses a crop that was not tested, and one it does not know", () => {
    expect(ask(reported(steady()), { cropKey: "beans" }).status).toBe("not-tested");
    expect(ask(reported(steady()), { cropKey: undefined }).status).toBe("not-tested");
  });
  it("says it is still reading instead of 'too old' while newer reports load", () => {
    const old = reported(steady(20));
    expect(ask(old, { unread: ["2026-12-23"], reading: true }).status).toBe("checking");
    expect(ask(old, { unread: ["2026-12-23"], reading: false }).status).toBe("not-read");
    expect(ask(old).status).toBe("old-report");
    expect(ask(undefined).status).toBe("unknown");
  });
  it("never mixes a variety's prices with another's: an unknown grade is unknown", () => {
    expect(ask(undefined, { sameCrop: [reported(steady())] })).toMatchObject({ status: "unknown", last: null, points: [] });
  });
});

describe("what is known on the day", () => {
  it("does not read a report dated on or after the issue day", () => {
    const a = reported(steady(1)), b: Series = { ...a, days: [...a.days, now, now + 1], modal: [...a.modal, 99999, 1], low: [...a.low, 1, 1], high: [...a.high, 1, 1] };
    const row = (s: Series) => featureRow(s, now, cropContext([s, s, s], now));
    expect(row(b)).toEqual(row(a));
    for (const m of ["LAST_OBSERVED", "SEASONAL_NAIVE_7", "ROLLING_MEDIAN_28"] as const) expect(baseline(m, b, now, 14)).toBe(baseline(m, a, now, 14));
    expect(enough(b.days, now)).toBe(true);
  });
  it("turns days into dates and back", () => {
    expect(isoDay(ordinal("2028-02-29"))).toBe("2028-02-29");
    expect(ordinal("1970-01-01")).toBe(719163);
  });
});

describe("small parts", () => {
  it("rounds to tens of rupees without narrowing the range", () => {
    expect(inTens({ low: 2_667_200, mid: 2_700_400, high: 2_811_900 })).toEqual({ low: 2_667_000, mid: 2_700_000, high: 2_812_000 });
    expect(inTens({ low: 244_100, mid: 244_100, high: 244_100 })).toEqual({ low: 244_000, mid: 244_000, high: 245_000 });
  });
  it("sorts crossed quantiles and rounds the ends outwards", () => {
    expect(quantiles(1000, [0.05, 0, -0.05], [0, 0])).toEqual([951, 1000, 1052]);
    expect(quantiles(2441, [0, 0, 0], [0, 0])).toEqual([2441, 2441, 2441]);
    // the last price is always inside the range
    expect(quantiles(1000, [0.05, 0.1, 0.2], [0, 0])).toEqual([1000, 1105, 1222]);
    expect(quantiles(1000.5, [-0.2, -0.1, -0.05], [0, 0])[2]).toBe(1001);
    // a range tightened past the middle price stops at the middle price
    expect(quantiles(1000, [0, 0, 0], [-0.1, -0.1])).toEqual([1000, 1000, 1000]);
  });
  it("walks a tree: thresholds, crop lists and missing values", () => {
    const tree = { f: [0, 1], l: [1, -1], r: [-3, -2], t: [0.5, 0], m: [2, -1], c: [[4, 7]], v: [1, 2, 3] };
    expect(runTrees([tree], [0.2, 7])).toBe(1);
    expect(runTrees([tree], [0.2, 5])).toBe(2);
    expect(runTrees([tree], [0.9, 7])).toBe(3);
    expect(runTrees([tree], [NaN, 7])).toBe(1);
    expect(runTrees([{ f: [], l: [], r: [], t: [], m: [], c: [], v: [0.5] }], [1])).toBe(0.5);
  });
  it("never says higher or lower, whatever the range", () => {
    const p = (low: number, high: number) => ({ low, high, mid: (low + high) / 2 }) as OutlookPoint;
    expect(direction(p(9600, 10400), 10000)).toBe("same");
    expect(direction(p(9400, 10400), 10000)).toBe("either");
    expect(direction(p(10100, 12000), 10000)).toBe("either");
    expect(direction(p(8000, 9900), 10000)).toBe("either");
    expect(direction(p(9000, 12000), 10000)).toBe("either");
  });
});
