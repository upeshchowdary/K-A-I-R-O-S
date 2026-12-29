import { describe, expect, it } from "vitest";
import { boxOf, measure, middle, within } from "../../inside/maps/land";

// about 100 m by 100 m near Vijayawada: one hectare, 2.47 acres
const LAT = 16.5, E = 100 / (111_320 * Math.cos((LAT * Math.PI) / 180)), N = 100 / 110_574;
const square: [number, number][] = [[80.6, LAT], [80.6 + E, LAT], [80.6 + E, LAT + N], [80.6, LAT + N]];

describe("a field marked on the map", () => {
  it("measures its land and its edge", () => { const m = measure(square); expect(m.wrong).toBeNull(); expect(m.acres).toBeGreaterThan(2.4); expect(m.acres).toBeLessThan(2.54); expect(m.round).toBeGreaterThan(390); expect(m.round).toBeLessThan(410); });
  it("says in one word what is wrong with a shape", () => { expect(measure(square.slice(0, 2)).wrong).toBe("few"); expect(measure([square[0]!, square[2]!, square[1]!, square[3]!]).wrong).toBe("cross"); expect(measure([[80.6, LAT], [80.60001, LAT], [80.60001, LAT + 0.00001]]).wrong).toBe("small"); expect(measure([[80, 16], [81, 16], [81, 17], [80, 17]]).wrong).toBe("big"); });
  it("knows whether a tap is inside it", () => { expect(within(square, middle(square))).toBe(true); expect(within(square, [80.7, LAT])).toBe(false); expect(boxOf(square)[0]).toBe(80.6); });
});
