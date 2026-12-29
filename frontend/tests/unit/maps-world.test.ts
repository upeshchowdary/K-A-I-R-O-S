/** The 3D world on Maps: it must look from exactly where the flat map looks, and the Cesium token must never leave the server. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Matrix4, PerspectiveCamera, Vector3 } from "three";
import { eyeMatrix, reach, type Eye } from "@/features/atlas/world/camera";

let token = "";
vi.mock("@/lib/maps/server/env", () => ({ readMapEnv: (k: string) => (k === "CESIUM_ION_TOKEN" ? token : "") }));
const { GET } = await import("@/app/api/maps/world/route");

const flat: Eye = { zoom: 16, lat: 16.4, pitch: 0, bearing: 0, height: 700, fov: 36.87 };
/** where a place so many metres east and north of the middle falls in the picture, in pixels from the middle */
const seen = (e: Eye, east: number, north: number) => {
  const c = new PerspectiveCamera(e.fov, 1, 1, 1e6); c.matrixAutoUpdate = false; eyeMatrix(e, c.matrix); c.updateMatrixWorld(true);
  const p = new Vector3(east, north, 0).project(c); return [(p.x * e.height) / 2, (p.y * e.height) / 2] as const;
};
const pixel = (e: Eye) => (40_075_016.686 * Math.cos((e.lat * Math.PI) / 180)) / (512 * 2 ** e.zoom);

describe("the eye of the 3D world", () => {
  it("draws a place looked at from above on the same pixel as the flat map", () => {
    const [x, y] = seen(flat, 100, 50);
    expect(x).toBeCloseTo(100 / pixel(flat), 3); expect(y).toBeCloseTo(50 / pixel(flat), 3);
  });
  it("turns with the map: facing east, what lies east is at the top", () => {
    const [x, y] = seen({ ...flat, bearing: 90 }, 100, 0);
    expect(x).toBeCloseTo(0, 3); expect(y).toBeGreaterThan(0);
  });
  it("keeps the middle in the middle however it leans, with what is farther away smaller", () => {
    const e = { ...flat, pitch: 58, bearing: 33 }, [x, y] = seen(e, 0, 0);
    expect(x).toBeCloseTo(0, 6); expect(y).toBeCloseTo(0, 6);
    const lean = { ...flat, pitch: 58 };
    expect(Math.abs(seen(lean, 0, 100)[1])).toBeLessThan(Math.abs(seen(lean, 0, -100)[1]));
  });
  it("comes twice as near with each step of zoom", () => { expect(reach(flat) / reach({ ...flat, zoom: 17 })).toBeCloseTo(2, 9); });
  it("is a true rotation, not a mirror", () => { expect(eyeMatrix({ ...flat, pitch: 40, bearing: 200 }, new Matrix4()).determinant()).toBeCloseTo(1, 9); });
});

describe("opening it", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); token = ""; });
  const ask = (headers: Record<string, string> = {}) => GET(new Request("http://localhost/api/maps/world", { headers }));
  const ion = (body: unknown, status = 200) => { const f = vi.fn<typeof fetch>(async () => Response.json(body, { status })); vi.stubGlobal("fetch", f); return f; };
  const good = { options: { url: "https://tile.googleapis.com/v1/3dtiles/root.json?key=lent" } };

  it("says so when no token is set, and asks nobody", async () => { const f = ion(good), r = await ask(); expect(r.status).toBe(503); expect(f).not.toHaveBeenCalled(); });
  it("gives the browser the address and never the token", async () => {
    token = "secret-token"; const f = ion(good), r = await ask(), text = await r.text();
    expect(JSON.parse(text)).toEqual({ root: good.options.url }); expect(text).not.toContain(token);
    expect(String(f.mock.calls[0]![0])).not.toContain(token); expect(r.headers.get("cache-control")).toBe("no-store");
  });
  it("does not spend an opening for another website", async () => { token = "t"; const f = ion(good); expect((await ask({ "sec-fetch-site": "cross-site" })).status).toBe(403); expect(f).not.toHaveBeenCalled(); });
  it("passes on no address but Google's", async () => {
    token = "t";
    for (const url of ["https://tile.googleapis.com.evil.example/root.json", "javascript:alert(1)", ""]) { ion({ options: { url } }); expect((await ask()).status).toBe(502); }
  });
  it("fails quietly when ion refuses or is away", async () => {
    token = "t"; vi.spyOn(console, "warn").mockImplementation(() => {});
    ion({}, 401); expect((await ask()).status).toBe(502);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("away"); })); expect((await ask()).status).toBe(502);
  });
});
