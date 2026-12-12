import { describe, expect, it } from "vitest";
import { acres, sample, toPixel, zonal, type Raster } from "@/lib/geo-raster";
import { advisories, normaliseAlerts, normaliseStation } from "@/lib/weather";

const raster: Raster = { width: 4, height: 4, bbox: [80, 16, 81, 17], data: new Uint8ClampedArray(64) };
for (let i = 0; i < 16; i++) raster.data.set([255, 0, i < 8 ? 255 : 0, 255], i * 4); // top half clear, bottom half cloud

describe("satellite raster maths", () => {
  it("maps the image corners to pixel corners", () => {
    expect(toPixel([80, 17], raster)).toEqual([0, 0]);
    expect(toPixel([81, 16], raster)).toEqual([4, 4]);
  });
  it("never turns cloud or outside points into a value", () => {
    expect(sample(raster, [80.5, 16.9])).toEqual({ ndvi: 1, ndmi: -1 });
    expect(sample(raster, [80.5, 16.1])).toBeNull();
    expect(sample(raster, [79, 16.5])).toBeNull();
  });
  it("reports the clear share and averages only clear pixels", () => {
    const stats = zonal(raster, [[80, 16], [81, 16], [81, 17], [80, 17]]);
    expect(stats.validPct).toBe(50);
    expect(stats.ndvi).toEqual([1, 1, 1]);
  });
  it("measures a 100 m square as about 2.47 acres", () => {
    const d = 100 / 111319.49, k = Math.cos((16.5 * Math.PI) / 180);
    expect(acres([[80, 16.5], [80 + d / k, 16.5], [80 + d / k, 16.5 + d], [80, 16.5 + d]])).toBeCloseTo(2.471, 1);
  });
});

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
