import { describe, expect, it } from "vitest";
import { GRAINS_PER_KG, HEAP_GRAINS, HEAP_KG, SEASON, SUPPORT_PRICE, rupeesForGrains } from "@/grain/lib/facts";
import { GRAINS_IN_VIEW } from "@/grain/sections/film/count.generated";

describe("the overview's figures", () => {
  it("prices one grain from the support price and the 1000-grain weight", () => {
    expect(rupeesForGrains(1) * 100).toBeCloseTo(0.056, 3); // paise: less than a tenth, as the page says
    expect(rupeesForGrains(GRAINS_PER_KG * 100)).toBeCloseTo(SUPPORT_PRICE.value, 6);
  });
  it("states the heap truthfully: ₹100 a quintal less takes ₹265", () => {
    expect((HEAP_KG / 100) * 100).toBe(265);
    expect(Math.abs(GRAINS_IN_VIEW.at(-1)! / HEAP_GRAINS - 1)).toBeLessThan(0.01);
  });
  it("counts up from one grain and never down", () => {
    expect(GRAINS_IN_VIEW).toHaveLength(120); expect(GRAINS_IN_VIEW[0]).toBe(1);
    expect(GRAINS_IN_VIEW.every((n, i, a) => i === 0 || n >= a[i - 1]!)).toBe(true);
  });
  it("splits the sample season into eighty grains of ₹1,000", () => {
    expect(SEASON.sold).toBe(80_000); expect(SEASON.kept).toBe(35_000); expect(SEASON.quintals).toBe(32);
    expect(SEASON.costs.every((c) => c.rupees > 0 && c.rupees % 1000 === 0)).toBe(true);
  });
});
