/** The farmer's own fields on Today and My farm: how they are grouped, packed and named, and that marking one makes the farm theirs. */
import { beforeEach, describe, expect, it } from "vitest";
import { gapOf, metres, pack, piecesOf, placeSigns, placesOf, scaleBar, type LngLat, type Marked } from "../../inside/land/cut";
import { adopt, fieldOf, moveHome, OWN } from "../../inside/land/own";
import { asReadings, clearOnes } from "../../inside/land/seen";
import { removeField, saveField } from "../../inside/farm/data";
import { land, readLand } from "../../inside/maps/land";
import { groundOf } from "../../lib/data/grow";
import { fieldMeant, orderOfPage } from "../../lib/maps/orders";
import { useDemo } from "../../lib/store";

const LAT = 16.5, E = 1 / (111_195 * Math.cos((LAT * Math.PI) / 180)), N = 1 / 111_195;
/** a plot `w` by `h` metres whose north-west corner lies `x` metres east and `y` metres south of one point */
const plot = (id: string, x: number, y: number, w = 100, h = 100): Marked => ({ id, acres: (w * h) / 4046.86, ring: ([[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as const).map(([a, b]): LngLat => [80.6 + a * E, LAT - b * N]) });
const ids = (all: Marked[]) => piecesOf(all).map((p) => p.id);

describe("cutting fields out of the map", () => {
  it("measures the ground between two fields", () => { const to = metres([80.6, LAT]); expect(gapOf(plot("a", 0, 0).ring.map(to), plot("b", 130, 0).ring.map(to))).toBeCloseTo(30, 0); expect(gapOf(plot("a", 0, 0).ring.map(to), plot("b", 50, 50).ring.map(to))).toBe(0); });
  it("keeps neighbours together as they lie, and cuts far ones apart", () => {
    expect(ids([plot("a", 0, 0), plot("b", 110, 0), plot("c", 0, 2000)])).toEqual(["a+b", "c"]);
    const [p] = piecesOf([plot("a", 0, 0), plot("b", 110, 20)]); expect(p!.fields[1]!.box.x - p!.fields[0]!.box.x).toBeCloseTo(110, 0); expect(p!.fields[1]!.box.y - p!.fields[0]!.box.y).toBeCloseTo(20, 0); // south is down
  });
  it("joins a row of fields through the ones between them", () => expect(ids([plot("a", 0, 0), plot("c", 220, 0), plot("b", 110, 0)])).toEqual(["a+c+b"]));
  it("does not join small plots over wide ground", () => expect(ids([plot("a", 0, 0, 20, 20), plot("b", 80, 0, 20, 20)])).toHaveLength(2));
  it("gives land within three kilometres one place, the largest first", () => expect(placesOf([plot("a", 0, 0), plot("b", 2000, 0), plot("c", 60_000, 0, 300, 300)]).map((p) => p.lands.map((l) => l.id))).toEqual([["c"], ["a", "b"]]));
});

describe("laying the pieces on the page", () => {
  const o = { gap: 16, head: 66, foot: 62, least: 128, most: 9 };
  for (const [name, given] of [["computer", { x: 420, y: 16, w: 700, h: 330 }], ["phone", { x: 10, y: 6, w: 350, h: 0 }]] as const) for (const n of [1, 2, 3, 5, 8, 12]) it(`${n} on a ${name}: all inside, none on another`, () => {
    const sizes = Array.from({ length: n }, (_, i) => ({ w: 60 + ((i * 53) % 190), h: 50 + ((i * 97) % 210) })), rows = Math.ceil(n / (name === "phone" ? 2 : 3)), room = { ...given, h: name === "phone" ? (9.5 + rows * 10) * 16 : Math.max(440, (8 + rows * 13) * 16 - 124) }, at = pack(sizes, room, o);
    expect(at).toHaveLength(n);
    at.forEach((a, i) => {
      expect(a.w / a.h).toBeCloseTo(sizes[i]!.w / sizes[i]!.h, 3); // never squeezed
      expect(a.x).toBeGreaterThanOrEqual(room.x - 1); expect(a.x + a.w).toBeLessThanOrEqual(room.x + room.w + 1); expect(a.y).toBeGreaterThanOrEqual(room.y - 1); expect(a.y + a.h).toBeLessThanOrEqual(room.y + room.h + 1);
      at.slice(i + 1).forEach((b) => expect(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y).toBe(false));
    });
  });
  it("one scale while fields are of like size; a speck beside a giant is drawn larger", () => {
    const like = pack([{ w: 100, h: 100 }, { w: 160, h: 150 }], { x: 0, y: 0, w: 700, h: 400 }, o); expect(like[0]!.k).toBeCloseTo(like[1]!.k, 5);
    const far = pack([{ w: 20, h: 20 }, { w: 900, h: 900 }], { x: 0, y: 0, w: 700, h: 400 }, o); expect(far[1]!.w / far[0]!.w).toBeLessThan(2.4); expect(far[1]!.w).toBeGreaterThan(far[0]!.w);
  });
  it("a scale bar is a round number and long enough to read", () => { for (const k of [0.05, 0.4, 1.3, 6]) { const b = scaleBar(k); expect(b.px).toBeGreaterThanOrEqual(34); expect(b.m * k).toBe(b.px); } });
  it("names never lie on each other, and one without room becomes a dot", () => {
    const at = placeSigns(Array.from({ length: 9 }, (_, i) => ({ id: String(i), x: 200 + (i % 3) * 20, y: 120 + i * 6, w: 130, h: 46 })), { w: 420, h: 300 }), open = at.filter((s) => !s.shut);
    expect(open.length).toBeGreaterThan(0); expect(at.some((s) => s.shut)).toBe(true);
    open.forEach((a, i) => open.slice(i + 1).forEach((b) => expect(Math.abs(a.x - b.x) < 130 && Math.abs(a.y - b.y) < 46).toBe(false)));
  });
});

describe("a marked field is a field of the farm", () => {
  beforeEach(() => { localStorage.clear(); useDemo.getState().reset(); });
  const add = (name = "Pond field") => land.add({ name, ring: plot("x", 0, 0).ring, acres: 2.4711 });
  it("fields marked earlier make the farm the farmer's own, once, and a later choice of the sample stands", () => {
    adopt(); expect(useDemo.getState().farmId).toBe("farm-kothapalli"); add(); adopt(); expect(useDemo.getState().farmId).toBe(OWN.farmId);
    useDemo.setState({ farmId: "farm-kothapalli" }); adopt(); expect(useDemo.getState().farmId).toBe("farm-kothapalli"); moveHome(); expect(useDemo.getState()).toMatchObject(OWN);
  });
  it("does not claim that nothing grows before the farmer said so", () => { const f = fieldOf(add(), "2026-12-25"); expect(f).toMatchObject({ crop: null, untold: true, areaAcres: 2.47 }); expect(f.irrigation.en).toBe("Not recorded"); });
  it("telling the crop is kept on the field, its size stays the map's, and it can be taken back", () => {
    const l = add(), f = fieldOf(l, "2026-12-25"), { undo } = saveField({ name: "Pond", acres: 99, crop: "Paddy", variety: "MTU 1010", planted: "2026-09-15", water: "Canal irrigation", seasonId: f.seasonId }, "2026-12-25", f);
    const now = fieldOf(readLand()[0]!, "2026-12-25"); expect(now).toMatchObject({ name: { en: "Pond" }, areaAcres: 2.47, crop: { en: "Paddy" }, stage: "mature" }); expect(now.untold).toBeUndefined(); expect(useDemo.getState().customFields).toEqual([]);
    undo(); expect(readLand()[0]!.about).toBeUndefined(); const back = removeField(l.id); expect(readLand()).toEqual([]); back(); expect(readLand()).toHaveLength(1);
  });
  it("a field that was only a name gets its shape and keeps its id, so its notes stay", () => { const l = land.add({ id: "fld-local-1", name: "Tank field", ring: plot("x", 0, 0).ring, acres: 1 }); expect(l.id).toBe("fld-local-1"); land.add({ id: "fld-local-1", name: "Tank field", ring: plot("x", 9, 0).ring, acres: 1 }); expect(readLand()).toHaveLength(1); });
  it("new corners ask for the place and the soil again", () => { const l = add(); land.change(l.id, { place: { village: "Jampani", mandal: null, district: "Guntur" } }); const undo = land.reshape(l.id, plot("x", 50, 0).ring, 2); expect(readLand()[0]!.place).toBeUndefined(); undo(); expect(readLand()[0]!.place?.village).toBe("Jampani"); });
  it("Grow starts from the real district and what the farmer said of the water", () => { const l = { ...add(), place: { village: null, mandal: null, district: "Guntur" }, soil: { texture: "Clay", ph: 7, clay: 50, day: "2026-12-25" }, about: { crop: null, variety: "", planted: "", water: "Rainfed" } }; expect(groundOf(l)).toMatchObject({ district: "Guntur", soil: "clay", water: "rainfed" }); });
  it("the map finds a field by its id, also when two share a name", () => { const own = [{ id: "land-a", name: "East" }, { id: "land-b", name: "East" }]; expect(orderOfPage({ selected: "land-b" }, (id) => id).field).toBe("land-b"); expect(fieldMeant(own, "land-b")).toBe(own[1]); });
});

describe("what the satellite measured", () => {
  const passes = [{ date: "2026-12-05", green: 0.7, wet: 0.2, clear: 100 }, { date: "2026-12-10", green: 0.1, wet: 0.1, clear: 12 }, { date: "2026-12-20", green: null, wet: null, clear: 0 }];
  it("a cloudy pass never counts as a reading", () => { expect(clearOnes(passes).map((p) => p.date)).toEqual(["2026-12-05"]); const r = asReadings("land-a", passes).filter((x) => x.index === "NDVI"); expect(r.map((x) => x.value)).toEqual([0.7, null, null]); expect(r[1]!.quality).toBe("cloudy"); });
});
