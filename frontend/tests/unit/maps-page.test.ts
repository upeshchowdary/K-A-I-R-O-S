/** Maps: how much land a shape holds, what a tap and an undo do to it, and what is said when a service is silent. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { land, measure, readLand, withCorner } from "@/inside/maps/land";
import type { Point } from "@/inside/maps/data";
import { landArea } from "@/lib/maps/geometry";
import { drawnAt, levelOf } from "@/lib/maps/photo-day";
import { inSouth } from "@/lib/maps/latest";
import { townsLike } from "@/lib/maps/towns";
import { cached } from "@/lib/maps/server/cache";
import { suggestLocations } from "@/lib/maps/server/geo";
import { GET as soil } from "@/app/api/maps/soil/route";

vi.mock("@/lib/maps/server/env", () => ({ readMapEnv: () => "" }));

/** Independent of turf: the area under each edge on the WGS84 ellipsoid, summed in thin strips of latitude. */
function onEllipsoid(ring: Point[]) {
  const a = 6378137, e2 = 0.00669437999014, rad = Math.PI / 180, lat0 = ring[0]![1] * rad;
  const strip = (lat: number) => { let s = 0; const n = 64, h = (lat - lat0) / n; for (let i = 0; i < n; i++) { const m = lat0 + (i + 0.5) * h, w = 1 - e2 * Math.sin(m) ** 2; s += ((a * a * (1 - e2) * Math.cos(m)) / (w * w)) * h; } return s; };
  let sum = 0;
  ring.forEach(([x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]!; const n = 40; for (let k = 0; k < n; k++) sum += ((u - x) / n) * rad * strip((y + ((v - y) * (k + 0.5)) / n) * rad); });
  return Math.abs(sum);
}
const box = ([x, y]: Point, dx: number, dy: number): Point[] => [[x, y], [x + dx, y], [x + dx, y + dy], [x, y + dy]];

describe("how much land", () => {
  it("agrees with an independent sum on the earth's true shape, from two cents to thousands of acres", () => {
    for (const at of [[80.64, 16.5], [82.66, 18.08], [79.27, 15.73], [78.1, 12.7]] as Point[]) for (const d of [0.0001, 0.001, 0.01, 0.05]) for (const ring of [box(at, d, d * 0.7), [at, [at[0] + d, at[1] + d * 0.2], [at[0] + d * 0.4, at[1] + d]] as Point[]]) {
      const is = landArea([...ring, ring[0]!]), should = onEllipsoid(ring);
      expect(Math.abs(is / should - 1)).toBeLessThan(2e-4);
    }
  });
  it("calls 40.468564224 ares one acre", () => {
    const ring = box([80.64, 16.5], 0.001, 0.001);
    expect(measure(ring).acres).toBeCloseTo(onEllipsoid(ring) / 4046.8564224, 2);
  });
  it("says why a shape is no field", () => {
    expect(measure([[80, 16], [80.001, 16]]).wrong).toBe("few");
    expect(measure([[80, 16], [80.001, 16.001], [80.001, 16], [80, 16.001]]).wrong).toBe("cross");
    expect(measure(box([80, 16], 0.00002, 0.00002)).wrong).toBe("small");
    expect(measure(box([80, 16], 0.2, 0.2)).wrong).toBe("big");
  });
});

describe("the corners and the fields", () => {
  beforeEach(() => localStorage.clear());
  it("puts one more corner into the edge it lies nearest to", () => {
    const ring = box([80.6, 16.5], 0.001, 0.001), next = withCorner(ring, [80.6005, 16.4999]);
    expect(next[1]).toEqual([80.6005, 16.4999]); expect(next).toHaveLength(5); expect(measure(next).wrong).toBeNull();
    expect(withCorner(ring, [80.5999, 16.5005]).at(-1)).toEqual([80.5999, 16.5005]);
  });
  it("brings a removed field back without losing what was marked since", () => {
    const one = (name: string) => land.add({ id: name, name, ring: box([80.6, 16.5], 0.001, 0.001), acres: 3 });
    one("a"); one("b"); const back = land.remove("a"); one("c"); land.rename("b", "Canal side"); back(); back();
    expect(readLand().map((l) => l.name)).toEqual(["a", "Canal side", "c"]);
  });
});

describe("which photograph is drawn", () => {
  const all = [{ SRC_RES: 0.31, MinMapLevel: 12, MaxMapLevel: 18, is: "sharp" }, { SRC_RES: 15, MinMapLevel: 0, MaxMapLevel: 11, is: "wide" }];
  it("goes by the level of the pieces, and by the one that is enlarged where there is no closer one", () => {
    expect(levelOf(11, 256, 19)).toBe(12); expect(levelOf(11, 128, 19)).toBe(13); expect(levelOf(20, 256, 19)).toBe(19);
    expect(drawnAt(all, 11, true)?.is).toBe("wide"); expect(drawnAt(all, 12, true)?.is).toBe("sharp");
    expect(drawnAt(all, 19, true)?.is).toBe("sharp"); expect(drawnAt(all, 19, false)).toBeNull(); expect(drawnAt([], 19, true)).toBeNull();
  });
  it("satellite pictures are for the south only", () => { expect(inSouth(80.6, 16.5)).toBe(true); expect(inSouth(77.2, 28.6)).toBe(false); });
});

describe("search", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("finds a district town with a slip in the spelling, and does not guess from little", () => {
    expect(townsLike("Vijaywada")[0]?.label).toBe("Vijayawada"); expect(townsLike("vizianagarm")[0]?.label).toBe("Vizianagaram"); expect(townsLike("Gunturu")[0]?.label).toBe("Guntur");
    expect(townsLike("Gudivada")).toEqual([]); expect(townsLike("pad")).toEqual([]); expect(townsLike("zzzqqxx")).toEqual([]);
  });
  it("takes a place in numbers as people copy it", async () => {
    for (const q of ["16.5062, 80.648", "16.5062 80.648", "80.648,16.5062", "16.50620°, 80.64800°", "16.5062N 80.648E", "16.5062° N, 80.648° E"]) expect((await suggestLocations(q, null))[0]?.center, q).toEqual([80.648, 16.5062]);
    expect((await suggestLocations("28.6, 77.2", null))[0]?.subtitle).toBe("Outside Andhra Pradesh");
  });
  it("puts the town above a shop that carries the same slip", async () => {
    const at = (name: string) => ({ geometry: { coordinates: [80.63, 16.51] }, properties: { name, countrycode: "IN", state: "Andhra Pradesh", osm_id: name.length } });
    vi.stubGlobal("fetch", async () => Response.json({ features: [at("Vijaywada Nursing Home"), at("Vijayawada")] }));
    expect((await suggestLocations("Vijaywada", null)).map((r) => r.label)).toEqual(["Vijayawada", "Vijaywada Nursing Home"]);
  });
  it("does not call a silent service 'no such place'", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 503 }));
    await expect(suggestLocations("Koduru", null)).rejects.toThrow();
    expect((await suggestLocations("Guntur", null))[0]?.label).toBe("Guntur");
  });
});

describe("answers about a place", () => {
  it("an empty answer is asked for again soon, a full one is kept", async () => {
    let n = 0; const ask = () => cached("t:empty", (x: number | null) => (x === null ? -1 : 60_000), async () => (++n > 1 ? 7 : null));
    expect(await ask()).toBeNull(); expect(await ask()).toBe(7); expect(await ask()).toBe(7); expect(n).toBe(2);
  });
  it("never answers for another place when the place is missing", async () => {
    for (const q of ["", "?lat=&lon=", "?lat=999&lon=80", "?lat=16"]) expect((await soil(new Request(`https://site.test/api/maps/soil${q}`))).status, q).toBe(400);
  });
});
