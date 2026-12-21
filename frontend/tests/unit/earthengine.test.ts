import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAYER_CATALOG } from "@/lib/maps/layerCatalog";

// No credentials in tests: every env lookup returns empty.
vi.mock("@/lib/maps/server/env", () => ({ readMapEnv: () => "" }));

describe("Earth Engine integration without credentials", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.restoreAllMocks());

  it("reports NOT_CONFIGURED instead of failing", async () => {
    const { getEarthEngineStatus, isEarthEngineConfigured } = await import("@/lib/maps/server/earthengine");
    expect(isEarthEngineConfigured()).toBe(false);
    await expect(getEarthEngineStatus()).resolves.toMatchObject({ configured: false, authenticated: false, status: "NOT_CONFIGURED" });
  });

  it("tile route rejects unknown layers, bad tiles and missing dates before touching Earth Engine", async () => {
    const { GET } = await import("@/app/api/maps/ee/tiles/[layer]/[z]/[x]/[y]/route");
    const call = (p: { layer: string; z: string; x: string; y: string }, qs = "") =>
      GET(new Request(`http://local/api/maps/ee/tiles/x${qs}`), { params: Promise.resolve(p) });

    expect((await call({ layer: "secrets", z: "1", x: "0", y: "0" })).status).toBe(404);
    expect((await call({ layer: "elevation", z: "2", x: "4", y: "0" })).status).toBe(400); // x out of range at z=2
    expect((await call({ layer: "elevation", z: "19", x: "0", y: "0" })).status).toBe(400);
    expect((await call({ layer: "ndvi", z: "10", x: "1", y: "1" })).status).toBe(400); // dated layer, no date
    expect((await call({ layer: "ndvi", z: "10", x: "1", y: "1" }, "?date=2026-13-40")).status).toBe(400);
  });

  it("valid tile request without credentials answers 503, not a crash", async () => {
    const { GET } = await import("@/app/api/maps/ee/tiles/[layer]/[z]/[x]/[y]/route");
    const res = await GET(new Request("http://local/t?date=2026-12-01"), {
      params: Promise.resolve({ layer: "ndvi", z: "12", x: "2965", y: "1859" }),
    });
    expect(res.status).toBe(503);
  });
});

describe("Earth Engine layer catalog", () => {
  it("every Earth Engine layer has a known recipe, a source and a licence", async () => {
    const { EE_LAYERS } = await import("@/lib/maps/server/earthengine");
    const eeDefs = LAYER_CATALOG.filter((l) => l.earthEngine);
    expect(eeDefs.length).toBeGreaterThanOrEqual(6);
    for (const def of eeDefs) {
      expect(EE_LAYERS.has(def.earthEngine as never)).toBe(true);
      expect(def.source.length).toBeGreaterThan(3);
      expect(def.licence.length).toBeGreaterThan(3);
      expect(def.category).toBe("earth");
    }
    expect(new Set(LAYER_CATALOG.map((l) => l.id)).size).toBe(LAYER_CATALOG.length);
  });
});
