import { describe, expect, it } from "vitest";
import { districtNameAt } from "@/lib/maps/district";
import { acresAndCents, findSprayWindow, isStale, sumKnown, usdaTexture, type SprayHour } from "@/lib/maps/agro";

describe("map farm maths", () => {
  it("names the USDA texture classes, including sandy clay below 40% clay", () => {
    expect(usdaTexture(37.7, 32.4, 29.9)).toBe("Clay Loam");
    expect(usdaTexture(52, 10, 38)).toBe("Sandy Clay");
    expect(usdaTexture(92, 5, 3)).toBe("Sand");
    expect(usdaTexture(40, 40, 20)).toBe("Loam");
    expect(usdaTexture(65, 25, 10)).toBe("Sandy Loam");
    expect(usdaTexture(null, 30, 30)).toBeNull();
  });

  it("converts acres to acres and cents without losing a cent", () => {
    expect(acresAndCents(4.91)).toEqual({ acres: 4, cents: 91 });
    expect(acresAndCents(1.999)).toEqual({ acres: 2, cents: 0 });
  });

  it("places points in the current district, on both banks of the Krishna", () => {
    expect(districtNameAt(80.648, 16.506)).toBe("NTR");
    expect(districtNameAt(80.57, 16.43)).toBe("Guntur");
    expect(districtNameAt(80.781, 16.377)).toBe("Krishna");
    expect(districtNameAt(80.05, 16.24)).toBe("Palnadu");
    expect(districtNameAt(78.486, 17.385)).toBeNull();
  });

  it("treats old or missing readings as stale and keeps unknown totals unknown", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    expect(isStale("2026-12-13T17:30:00Z", now)).toBe(false);
    expect(isStale("2026-08-03T10:15:00Z", now)).toBe(true);
    expect(isStale(null, now)).toBe(true);
    expect(sumKnown([null, undefined])).toBeNull();
    expect(sumKnown([0, 1.2, null])).toBe(1.2);
  });

  it("offers a spray window only when calm, dry and in daylight", () => {
    const hour = (h: number, over: Partial<SprayHour> = {}): SprayHour => ({
      time: `2026-12-14T${String(h).padStart(2, "0")}:00`,
      windKmh: 6,
      rainMm: 0,
      rainProbPct: 5,
      tempC: 28,
      ...over,
    });
    const day = Array.from({ length: 24 }, (_, h) => hour(h));
    expect(findSprayWindow(day, "2026-12-14T02:00")).toEqual({ start: "2026-12-14T06:00", end: "2026-12-14T18:00" });
    expect(findSprayWindow(day.map((h) => ({ ...h, windKmh: 30 })), "2026-12-14T02:00")).toBeNull();
    expect(findSprayWindow(day.map((h) => ({ ...h, windKmh: 1 })), "2026-12-14T02:00")).toBeNull(); // still air drifts
    const rainAtNoon = day.map((h) => (h.time.endsWith("12:00") ? { ...h, rainMm: 4 } : h));
    expect(findSprayWindow(rainAtNoon, "2026-12-14T02:00")).toEqual({ start: "2026-12-14T06:00", end: "2026-12-14T09:00" });
    expect(findSprayWindow(day.map((h) => ({ ...h, rainProbPct: null })), "2026-12-14T02:00")).toBeNull();
  });
});
