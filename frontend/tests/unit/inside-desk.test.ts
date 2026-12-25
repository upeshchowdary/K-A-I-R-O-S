import { describe, expect, it } from "vitest";
import { perBag, support, wetness } from "../../inside/desk/data";
import { layFarm, type Plot } from "../../inside/desk/farm";
import { FIELD_GEOMETRY } from "../../lib/demo/geo.generated";

describe("the farmer's own units", () => {
  it("turns a price a quintal into a price a 75 kg bag", () => { expect(perBag(2441)).toBeCloseTo(1830.75, 2); expect(perBag(100)).toBe(75); });
  it("uses the government's price for common paddy, 2026-27", () => { expect(support.price).toBe(2441); expect(support.gradeA).toBe(2461); expect(support.water).toBe(17); });
  it("says rain in words by the day's total", () => { expect(wetness(0)).toBeNull(); expect(wetness(0.1)).toBeNull(); expect(wetness(1.5)).toBe("drops"); expect(wetness(9)).toBe("light"); expect(wetness(30)).toBe("rain"); expect(wetness(80)).toBe("heavy"); });
});

describe("the farm in rows", () => {
  const plots: Plot[] = [{ id: "fld-north", crop: "ready", grown: 1, wet: false }, { id: "fld-canal", crop: "growing", grown: 0.35, wet: true }, { id: "fld-east", crop: "growing", grown: 0.35, wet: true }, { id: "fld-palm", crop: "rest", grown: 0, wet: false }];
  for (const tall of [false, true]) it(`plants one plant for ten square metres and stays in its frame (${tall ? "phone" : "computer"})`, () => {
    const box = { x: 20, y: 40, w: tall ? 340 : 740, h: tall ? 260 : 330 };
    const farm = layFarm(plots, box, tall);
    expect(farm.fields).toHaveLength(4);
    for (const f of farm.fields) {
      const area = (FIELD_GEOMETRY as Record<string, { areaM2: number }>)[f.id]!.areaM2;
      expect(Math.abs(f.plants.length - area / 10) / (area / 10)).toBeLessThan(0.08);
      for (const [x, y] of f.ring) { expect(x).toBeGreaterThanOrEqual(box.x - 1); expect(x).toBeLessThanOrEqual(box.x + box.w + 1); expect(y).toBeGreaterThanOrEqual(box.y - 1); expect(y).toBeLessThanOrEqual(box.y + box.h + 1); }
    }
  });
});
