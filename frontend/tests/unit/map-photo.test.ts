import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blockAt } from "@/features/atlas/engine/near";
import { IMAGERY } from "@/features/atlas/engine/sources";
import { inIndia, useLiveLocation } from "@/features/atlas/location/useLiveLocation";

describe("the satellite photograph", () => {
  it("asks for a plain 404 where no photograph exists, never the grey 'Map data not yet available' picture", () => {
    for (const url of IMAGERY.tiles) expect(new URL(url).searchParams.get("blankTile")).toBe("false");
  });
  it("finds the block of closest photographs a place lies in", () => {
    const [col, row] = blockAt(82.66, 18.08);
    expect(col % 16).toBe(0); expect(row % 16).toBe(0);
    expect(382526 - col).toBeGreaterThanOrEqual(0); expect(382526 - col).toBeLessThan(16);
    expect(235364 - row).toBeGreaterThanOrEqual(0); expect(235364 - row).toBeLessThan(16);
  });
});

describe("where the phone says it is", () => {
  let give: (lat: number, lon: number) => void, cleared = 0;
  beforeEach(() => {
    cleared = 0; vi.useFakeTimers(); vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { geolocation: {
      watchPosition: (ok: PositionCallback) => { give = (latitude, longitude) => ok({ timestamp: Date.now(), coords: { latitude, longitude, accuracy: 20, heading: null, speed: null, altitude: null } } as GeolocationPosition); return 1; },
      clearWatch: () => { cleared++; } } }));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("knows India from the open sea", () => {
    expect(inIndia(80.65, 16.5)).toBe(true); expect(inIndia(72.88, 19.08)).toBe(true);
    expect(inIndia(19.08, 72.88)).toBe(false); expect(inIndia(0, 0)).toBe(false);
  });
  it("does not take the map out to sea, and says why", () => {
    const { result } = renderHook(() => useLiveLocation());
    act(() => { vi.runAllTimers(); }); act(() => give(72.88, 19.08));
    expect(result.current.fix).toBeNull(); expect(result.current.error).toBe("elsewhere"); expect(result.current.mode).toBe("off"); expect(cleared).toBe(1);
  });
  it("keeps a good place when a wild one follows it", () => {
    const { result } = renderHook(() => useLiveLocation());
    act(() => { vi.runAllTimers(); }); act(() => give(16.5, 80.65)); act(() => give(72.88, 19.08));
    expect(result.current.fix?.lat).toBe(16.5); expect(result.current.error).toBeNull();
  });
});
