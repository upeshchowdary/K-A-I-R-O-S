// @vitest-environment node
/** The TypeScript that the site runs must reach the same numbers as the Python and LightGBM that were tested. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cropContext, enough, featureRow, FEATURES, isoDay, lowerBound } from "@/lib/forecast/features";
import { makeOutlook, type ModelFile, type StoredSeries } from "@/lib/forecast/outlook";

const read = <T>(p: string) => JSON.parse(readFileSync(p, "utf8")) as T;
type Raw = [string, string, string | null, string | null, number[], number[], [number | null, number | null]];
const fixture = read<{ model: string; crops: Record<string, Raw[]>; cases: { crop: string; series: number; issue: number; shown: ([number, number, number] | null)[]; x: (number | null)[] }[] }>("tests/unit/forecast-parity.fixture.json");
const model = read<ModelFile>("data/forecast/model.json");

const series = Object.fromEntries(Object.entries(fixture.crops).map(([crop, rows]) => [crop, rows.map(([market, id, variety, grade, days, modal, [low, high]]): StoredSeries => ({
  market, crop: id, variety, grade, days, modal, low: days.map((_, i) => (i === days.length - 1 ? low ?? NaN : NaN)), high: days.map((_, i) => (i === days.length - 1 ? high ?? NaN : NaN)),
}))]));
const upTo = (s: StoredSeries, day: number): StoredSeries => {
  const n = lowerBound(s.days, day);
  return { ...s, days: s.days.slice(0, n), modal: s.modal.slice(0, n), low: s.low.slice(0, n), high: s.high.slice(0, n) };
};

describe("price outlook: TypeScript against Python and LightGBM", () => {
  it("was made for the model that is served", () => {
    expect(fixture.model).toBe(model.version);
    expect(fixture.cases.length).toBeGreaterThan(100);
  });

  it("reads the same features", () => {
    let worst = 0;
    for (const c of fixture.cases) {
      const s = series[c.crop]![c.series]!;
      expect(enough(s.days, c.issue)).toBe(true);
      const x = featureRow(s, c.issue, cropContext(series[c.crop]!, c.issue));
      expect(x.length).toBe(FEATURES.length);
      x.forEach((v, i) => {
        expect(Number.isNaN(v), `${FEATURES[i]} missing`).toBe(c.x[i] === null);
        if (c.x[i] !== null) worst = Math.max(worst, Math.abs(v - c.x[i]!));
      });
    }
    expect(worst).toBeLessThan(2e-9);
  });

  it("shows the same rupees, to the rupee", () => {
    let compared = 0, off = 0;
    for (const c of fixture.cases) {
      // the last report only, as on the morning of the outlook
      const s = upTo(series[c.crop]![c.series]!, c.issue), all = series[c.crop]!.map((o) => upTo(o, c.issue));
      const o = makeOutlook({ model, source: "test", cropKey: c.crop, series: s, key: s, sameCrop: all, today: isoDay(c.issue), unread: [], reading: false });
      expect(o.status).toBe("ok");
      const want = c.shown.filter((p) => p !== null);
      expect(o.points.length).toBe(want.length);
      o.points.forEach((p, i) => {
        const got = [p.low, p.mid, p.high].map((v) => v / 100);
        got.forEach((v, k) => { compared++; if (v !== want[i]![k]) off++; expect(Math.abs(v - want[i]![k]!)).toBeLessThanOrEqual(1); });
      });
    }
    // model.json keeps 6 digits per leaf (about 0.02 rupees in all), so an end that falls on a whole rupee can
    // round to the next one. Never more than that one rupee, and rarely.
    expect(off / compared).toBeLessThan(0.005);
  });
});
