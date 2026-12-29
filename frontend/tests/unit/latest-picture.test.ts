/** The latest picture on Maps: its day is read out of the colours of a tile, so a wrong step here would show a wrong date. */
import { describe, expect, it } from "vitest";
import { CLOUD_STEP, DAY_STEP, LATEST, passOf } from "@/lib/maps/latest";
import { orderOf } from "@/lib/maps/orders";

const pass = (end: string, shown: number, cloud: number, newest: number) => passOf(end, shown * DAY_STEP, Math.round(cloud * CLOUD_STEP), newest * DAY_STEP);

describe("the latest picture", () => {
  it("names the day of the pass that is shown", () => {
    expect(pass("2026-12-28", 3, 0, 3)).toEqual({ day: "2026-12-25", cloudPct: 0, cloudy: null });
    expect(pass("2026-12-28", 0, 0.03, 0)).toEqual({ day: "2026-12-28", cloudPct: 3, cloudy: null });
    expect(pass("2027-01-02", 5, 0, 5).day).toBe("2026-12-28");
  });
  it("says which newer pass was too cloudy", () => expect(pass("2026-12-28", 6, 0, 1)).toEqual({ day: "2026-12-22", cloudPct: 0, cloudy: "2026-12-27" }));
  it("has room for the oldest day and the most cloud in one colour", () => {
    expect((LATEST.days - 1) * DAY_STEP).toBeLessThanOrEqual(255);
    expect(LATEST.cloud * CLOUD_STEP).toBeLessThanOrEqual(255);
    expect(pass("2026-12-28", LATEST.days - 1, 0.24, 0)).toEqual({ day: "2026-10-30", cloudPct: 24, cloudy: "2026-12-28" });
  });
  it("opens when the latest is asked for, and the sharp photo when that is", () => {
    expect(orderOf({ enableLayers: ["sat_true_colour"] })).toEqual({ view: "latest", not: [] });
    expect(orderOf({ baseStyle: "satellite" })).toEqual({ view: "photo", not: [] });
  });
});
