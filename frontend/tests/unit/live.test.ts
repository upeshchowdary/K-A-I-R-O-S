import { describe, expect, it } from "vitest";

import { advisories, normaliseAlerts, normaliseStation } from "@/lib/weather";

describe("live weather rules", () => {
  const day = { date: "2026-12-13", tMin: 20, tMax: 30, rainMm: 0, rainProb: 0, windKmh: 10 };
  it("flags only upcoming days that cross a threshold", () => {
    expect(advisories([{ ...day, date: "2026-12-01", rainMm: 200 }, day, { ...day, date: "2026-12-14", rainMm: 70 }], "2026-12-13"))
      .toEqual([{ date: "2026-12-14", kind: "heavyRain", value: 70 }]);
  });
  it("offers the airport reading only when near and recent", () => {
    const now = new Date("2026-12-12T15:00:00Z");
    const raw = [{ obsTime: now.getTime() / 1000 - 1800, temp: 24, dewp: 21, wspd: 3 }];
    expect(normaliseStation(raw, { lat: 16.506, lon: 80.648 }, now)).toMatchObject({ distanceKm: 16, tempC: 24, humidity: 83, windKmh: 6 });
    expect(normaliseStation(raw, { lat: 14, lon: 79 }, now)).toBeNull();
    expect(normaliseStation(raw, { lat: 16.506, lon: 80.648 }, new Date("2026-12-12T20:00:00Z"))).toBeNull();
  });
  it("keeps current nearby or national events and drops the rest", () => {
    const f = (eventtype: string, lon: number, iscurrent = "true") => ({ geometry: { coordinates: [lon, 16.5] }, properties: { eventtype, eventid: lon, alertlevel: "Orange", name: "x", iscurrent, fromdate: "2026-12-01T00:00:00", todate: "2026-12-14T00:00:00", url: { report: "javascript:1" } } });
    const out = normaliseAlerts({ features: [f("TC", 82), f("TC", 95), f("DR", 95), f("FL", 81, "false")] }, { lat: 16.5, lon: 80.6 });
    expect(out.map((a) => a.id)).toEqual(["TC-82", "DR-95"]);
    expect(out[0]!.url).toBe("https://www.gdacs.org/");
  });
});
