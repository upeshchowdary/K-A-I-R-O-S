/** The sums, dates and rules of the farm pages, without a screen. */
import { beforeEach, describe, expect, it } from "vitest";
import { cropId, moveJob, readingOf, removeField, removeJob, removeNote, saveField, saveJob, saveNote, saveSeason } from "../../inside/farm/data";
import { clean } from "../../inside/farm/NewPlan";
import { breaks, centsOf, compare, richest, ruler, safest, scaleTo } from "../../inside/farm/plans";
import { lay, layRow, perPlant, under } from "../../inside/farm/rows";
import { acresFrom, agree, byDay, drySpell, hourFor, needsDry, runs, stageAt, type Hour } from "../../inside/farm/sums";
import { choicesAt, factsOf, groupOf, layYear, nextFree, sumYear } from "../../inside/farm/year";
import { dayIst, istMs } from "../../inside/words";
import type { Plot } from "../../inside/desk/farm";
import { SCENARIOS } from "../../lib/demo/decide";
import { FIELDS } from "../../lib/demo/farm";
import { rupees } from "../../lib/format";
import { addDays, daysBetween } from "../../lib/grow/engine";
import { yearPlans } from "../../lib/grow/sequence";
import { useDemo } from "../../lib/store";

const plot = (id: string, p: Partial<Plot> = {}): Plot => ({ id, crop: "growing", grown: 0.5, wet: false, ...p });
const store = () => useDemo.getState();
beforeEach(() => { store().reset(); localStorage.removeItem("kairos-moved"); });

describe("hours to work in", () => {
  const T0 = istMs("2026-12-25", 0);
  const day = (over: (h: number) => Partial<Hour> = () => ({})): Hour[] => Array.from({ length: 48 }, (_, i) => ({ t: T0 + i * 3_600_000, hour: i % 24, temp: 27, rain: 0, mm: 0, wind: 8, cloud: 20, ...over(i) }));
  const at = (w: "spray" | "cut" | "dry", h: Hour[], i: number) => hourFor(w, h, i);
  it("a calm dry day: spray by daylight, cut after the dew, dry in the strong sun", () => {
    const h = day();
    expect(runs(h.map((_, i) => at("spray", h, i) === "good"))[0]).toEqual({ from: 6, to: 18 });
    expect(runs(h.map((_, i) => at("cut", h, i) === "good"))[0]).toEqual({ from: 9, to: 18 });
    expect(runs(h.map((_, i) => at("dry", h, i) === "good"))[0]).toEqual({ from: 9, to: 17 });
    expect(at("cut", h, 7)).toBe("damp"); expect(at("spray", h, 5)).toBe("dark");
  });
  it("rain at two spoils the spray three hours before it, and leaves the crop wet for six hours after", () => {
    const h = day((i) => (i === 14 ? { mm: 2, rain: 80 } : {}));
    expect([10, 11, 12, 13, 14].map((i) => at("spray", h, i))).toEqual(["good", "rain", "rain", "rain", "rain"]);
    expect(at("spray", h, 15)).toBe("good");
    expect(at("cut", h, 10)).toBe("good"); expect(at("cut", h, 11)).toBe("rain"); expect(at("cut", h, 16)).toBe("damp");
    expect(at("dry", h, 11)).toBe("good"); expect(at("dry", h, 12)).toBe("rain");
  });
  it("names the one thing that is wrong", () => {
    expect(at("spray", day(() => ({ wind: 16 })), 10)).toBe("wind"); expect(at("spray", day(() => ({ wind: 2 })), 10)).toBe("still"); expect(at("spray", day(() => ({ temp: 36 })), 10)).toBe("hot"); expect(at("dry", day(() => ({ cloud: 90 })), 12)).toBe("cloud");
  });
  it("an hour nobody forecast is not called good", () => { const h = day(() => ({ mm: null, rain: null })); for (const w of ["spray", "cut", "dry"] as const) expect(at(w, h, 12)).toBe("unknown"); expect(at("spray", day(() => ({ wind: null })), 12)).toBe("unknown"); });
  it("finds the longest dry spell and where it starts", () => {
    expect(drySpell([0, 0.5, 0, 0, 1.2, 0, 0.4, 0].map((mm) => ({ mm })))).toEqual({ from: 5, days: 3 }); expect(drySpell([])).toEqual({ from: 0, days: 0 }); expect(drySpell([{ mm: 5 }])).toEqual({ from: 0, days: 0 });
  });
  it("two forecasts differ only when it would change the work", () => {
    const m = (a: number | null, b: number | null, c: number | null, d: number | null) => agree({ ecmwfMax: a, gfsMax: b, ecmwfRain: c, gfsRain: d });
    expect(m(30, 31, 0, 0.8)).toBe("yes"); expect(m(30, 31, 0, 9)).toBe("rain"); expect(m(30, 34, 0, 0)).toBe("heat"); expect(m(30, 34, null, 0)).toBe("unknown"); expect(m(30, 30, 2.4, 2.6)).toBe("yes");
  });
});

describe("jobs", () => {
  it("late ones first, then day by day", () => {
    const j = (id: string, d: string, h = 7) => ({ id, when: istMs(d, h) });
    const g = byDay([j("a", "2026-12-23"), j("b", "2026-12-25"), j("c", "2026-12-25", 16), j("d", "2026-12-28")], "2026-12-25", dayIst);
    expect(g.map((x) => [x.day, x.late, x.jobs.map((y) => y.id)])).toEqual([["2026-12-25", true, ["a"]], ["2026-12-25", false, ["b", "c"]], ["2026-12-28", false, ["d"]]]);
  });
  it("only work that rain would waste asks for a dry day", () => {
    for (const x of ["Put fertiliser", "Spray for hoppers", "Cut the north field", "Dry the grain"]) expect(needsDry(x), x).toBe(true);
    for (const x of ["Pull weeds", "Let water in", "Test the grain in the north field", "Lower the water before the fertiliser", "Book the harvester"]) expect(needsDry(x), x).toBe(false);
  });
  it("moving keeps the hour, and undo puts it back exactly", () => {
    const kept: Record<string, number> = {}; const move = (id: string, w: number | undefined) => { if (w === undefined) delete kept[id]; else kept[id] = w; };
    const undo = moveJob(move, {}, { id: "tsk-moisture", when: istMs("2026-12-26", 16) }, "2026-12-30");
    expect(kept["tsk-moisture"]).toBe(istMs("2026-12-30", 16)); undo(); expect(kept).toEqual({});
  });
  it("an added job is kept, can be taken away and brought back once", () => {
    const undo = saveJob({ fieldId: "fld-east", title: "Pull weeds", due: "2026-12-29" });
    const job = store().localTasks[0]!; expect(job).toMatchObject({ fieldId: "fld-east", title: "Pull weeds", due: "2026-12-29" });
    const back = removeJob(job.id); expect(store().localTasks).toEqual([]); back(); back(); expect(store().localTasks).toEqual([job]); undo(); expect(store().localTasks).toEqual([]);
  });
});

describe("notes, fields and seasons are saved, with a way back", () => {
  it("a note", () => {
    const undo = saveNote({ fieldId: "fld-canal", date: "2026-12-25", type: "Standing water depth", value: "3", unit: "cm" });
    expect(store().observations).toHaveLength(1); const id = store().observations[0]!.id; undo(); expect(store().observations).toEqual([]);
    expect(removeNote(id)).toBeTypeOf("function");
  });
  it("knows a reading by its name, old or new", () => { expect(readingOf("Standing water depth")).toBe("water"); expect(readingOf("Grain moisture (hand meter, sample)")).toBe("grain"); expect(readingOf("Tillers per hill (count of 5 hills)")).toBe("shoots"); expect(readingOf("Shoots a plant")).toBe("shoots"); expect(readingOf("Leaves turning yellow")).toBeNull(); });
  const base = { name: "Tank field", acres: 1.2, crop: "Paddy", variety: "MTU 1010", planted: "2026-11-10", water: "Canal irrigation", seasonId: "ssn-rabi-2026" };
  it("a field: its size in cents, its stage from its age, never a made-up soil", () => {
    const { id, undo } = saveField(base, "2026-12-25"); const f = store().customFields[0]!;
    expect(f).toMatchObject({ id, areaAcres: 1.2, stage: "panicle" /* day 45 of MTU 1010's 95 */, transplantDate: "2026-11-10", farmId: "farm-kothapalli" }); expect(f.soilType.en).toBe("Not recorded");
    saveField({ ...base, name: "Tank side", acres: 1.25 }, "2026-12-25", f); expect(store().customFields).toHaveLength(1); expect(store().customFields[0]).toMatchObject({ id, name: { en: "Tank side" }, areaAcres: 1.25 });
    const back = removeField(id); expect(store().customFields).toEqual([]); back(); expect(store().customFields).toHaveLength(1); undo(); expect(store().customFields).toEqual([]);
  });
  it("a crop whose length is not known is never called ripe", () => { saveField({ ...base, crop: "Cotton", planted: "2026-06-10" }, "2026-12-25"); expect(store().customFields[0]!.stage).toBe("tillering"); saveField({ ...base, crop: null }, "2026-12-25"); expect(store().customFields[1]).toMatchObject({ stage: "fallow", crop: null, variety: null, transplantDate: undefined }); });
  it("a season's dates and aim", () => { const undo = saveSeason("ssn-rabi-2026", { sowDate: "2026-11-01", targetMoisture: "18" }); expect(store().seasonNotes["ssn-rabi-2026"]).toMatchObject({ sowDate: "2026-11-01", targetMoisture: "18" }); undo(); expect(store().seasonNotes["ssn-rabi-2026"]).toBeUndefined(); });
  it("acres and cents add up without fractions of a cent", () => { expect(acresFrom("1", "20")).toBe(1.2); expect(acresFrom("", "55")).toBe(0.55); expect(acresFrom("0.35", "")).toBe(0.35); expect(acresFrom("2", "5")).toBe(2.05); expect(acresFrom("", "")).toBe(0); });
  it("stage by age, crop by name", () => { expect([null, 10, 60, 75, 90, 108].map((d) => stageAt(d, 110))).toEqual(["tillering", "tillering", "panicle", "flowering", "grain-fill", "mature"]); expect(cropId("Paddy")).toBe("paddy"); expect(cropId("black gram")).toBe("blackgram"); expect(cropId("Drumstick")).toBeNull(); expect(cropId("  ")).toBeNull(); });
});

describe("fields drawn in rows", () => {
  const box = { x: 10, y: 20, w: 600, h: 300 };
  it("a field with no shape is drawn in its right size, one plant for ten square metres, inside its frame", () => {
    const f = layRow([{ plot: plot("fld-local-x"), acres: 0.5 }], box, false).fields[0]!;
    expect(Math.abs(f.plants.length - (0.5 * 4046.86) / 10) / 202).toBeLessThan(0.1);
    for (const [x, y] of f.ring) { expect(x).toBeGreaterThanOrEqual(9); expect(x).toBeLessThanOrEqual(611); expect(y).toBeGreaterThanOrEqual(19); expect(y).toBeLessThanOrEqual(321); }
  });
  it("two fields on one drawing keep their sizes against each other", () => {
    const area = (r: readonly (readonly [number, number])[]) => Math.abs(r.reduce((a, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]!; return a + x * v - u * y; }, 0)) / 2;
    const farm = layRow([{ plot: plot("a"), acres: 1 }, { plot: plot("b"), acres: 2 }], box, false), of = (id: string) => area(farm.fields.find((f) => f.id === id)!.ring);
    expect(of("b") / of("a")).toBeCloseTo(2, 1);
  });
  it("a very large field uses fewer, wider plants, and says so", () => { expect(perPlant([{ plot: plot("a"), acres: 0.55 }])).toBe(10); const big = [{ plot: plot("a"), acres: 60 }]; expect(perPlant(big)).toBe(100); expect(layRow(big, box, false).fields[0]!.plants.length).toBeLessThan(3400); });
  it("one recorded field keeps its shape, does not grow past seven pixels a metre, and can be found under a finger", () => {
    const farm = lay([{ plot: plot("fld-palm"), acres: 0.35 }], { x: 0, y: 0, w: 1600, h: 1200 }, false), f = farm.fields[0]!;
    expect(farm.k).toBeCloseTo(7, 1); expect(under(farm, ...f.centre)).toBe("fld-palm"); expect(under(farm, -50, -50)).toBeNull();
  });
});

describe("comparing plans", () => {
  const paddy = SCENARIOS[0]!, pulses = SCENARIOS[1]!, awd = paddy.options.find((o) => o.id === "o-awd")!;
  const limits = { cash: rupees(9000), waterMm: 1100, labourDays: 30 };
  const ask = { id: "x", title: "x", fieldIds: ["fld-canal", "fld-east"], cents: 115, seasonId: "s", chosen: ["o-awd", "o-hybrid"], limits, created: "2026-12-25", expires: "2027-01-24" };
  it("the same land gives the same figures; twice the land twice the money, but the same depth of water", () => {
    expect(scaleTo(awd, 115, 115)).toEqual(awd);
    const two = scaleTo(awd, 230, 115); expect(two.margin).toEqual({ p10: rupees(38000), p50: rupees(54000), p90: rupees(67000) }); expect(two.cashNeed).toBe(rupees(14800)); expect(two.labourDays).toBe(54); expect(two.waterMm).toBe(820);
  });
  it("money stays in whole rupees for an odd piece of land, loss included", () => { const o = scaleTo(pulses.options[1]!, 47, 35); for (const v of [...Object.values(o.margin), o.cashNeed]) { expect(Number.isSafeInteger(v)).toBe(true); expect(v % 100 === 0).toBe(true); } expect(o.margin.p10).toBeLessThan(0); });
  it("holds every way, today's too, against the limits", () => {
    const s = compare(paddy, 115, ask); expect(s.options.map((o) => [o.id, o.feasible, o.blockedBy])).toEqual([["o-base", true, undefined], ["o-awd", true, undefined], ["o-hybrid", false, "cash"]]);
    const dry = compare(paddy, 115, { ...ask, limits: { ...limits, waterMm: 900 } }); expect(dry.options.map((o) => o.feasible)).toEqual([false, true, false]);
    expect(breaks(awd, { cash: rupees(9000), waterMm: 1100, labourDays: 20 })).toEqual(["labour"]); expect(compare(paddy, 115, { ...ask, limits: { ...limits, labourDays: 5 } }).options[1]!.feasible).toBe(true);
  });
  it("the safest is the best bad year among those that fit; the richest may not fit", () => {
    expect(safest(paddy.options)!.id).toBe("o-awd"); expect(richest(paddy.options).id).toBe("o-hybrid"); expect(safest(pulses.options)!.id).toBe("o-fallow"); expect(safest([])).toBeNull(); expect(safest(compare(paddy, 115, { ...ask, limits: { cash: rupees(100), waterMm: 100, labourDays: 1 } }).options)).toBeNull();
  });
  it("the ruler holds every figure in at most forty lines or so", () => {
    expect(ruler(paddy.options)).toEqual({ unit: 1000, down: 0, up: 37, lines: 37 }); const r = ruler(pulses.options); expect(r.down).toBe(2); expect(r.up * r.unit).toBeGreaterThanOrEqual(22000); expect(ruler([scaleTo(awd, 11500, 115)]).lines).toBeLessThanOrEqual(41);
    expect(ruler([pulses.options[0]!]).lines).toBeGreaterThan(0);
  });
  it("land is counted in cents", () => { expect(centsOf([0.55, 0.6])).toBe(115); expect(centsOf([0.1, 0.2, 1.6])).toBe(190); });
  it("a draft keeps only what still makes sense", () => { expect(clean({ fieldIds: ["gone", "fld-east"], cash: "9000", water: "1100" as string, step: 9, labour: NaN }, ["fld-east"])).toEqual({ fieldIds: ["fld-east"], cash: "9000", step: 3 }); expect(clean({ fieldIds: ["gone"] }, ["fld-east"])).toEqual({}); });
});

describe("a year on one field", () => {
  const T = "2026-12-25", north = { ...FIELDS.find((f) => f.id === "fld-north")!, transplantDate: "2026-08-16" };
  const facts = { ...factsOf(north, "paddy", T).facts, state: { kind: "empty" as const, readyFrom: "2026-12-30", previous: "paddy" as const } };
  it("turns a recorded field into facts and says which are guesses", () => {
    const a = factsOf(north, "paddy", T); expect(a.facts.state).toMatchObject({ kind: "crop", crop: "paddy", stage: "mature", plantedOn: "2026-08-16" }); expect(a.guessed).toContain("budget"); expect(a.guessed).not.toContain("soil");
    const own = factsOf({ ...north, id: "fld-local-1", irrigation: { en: "Rainfed" }, crop: null, stage: "fallow", transplantDate: undefined }, null, T); expect(own.facts).toMatchObject({ water: "rainfed", waterSure: "none", state: { kind: "empty", readyFrom: T } }); expect(own.guessed).toContain("soil");
  });
  it("crops follow each other with a week between, inside twelve months", () => {
    const from = "2026-12-30", end = addDays(from, 365), first = choicesAt(facts, from, "paddy", end); expect(first.length).toBeGreaterThan(1); expect(first.some((p) => p.crop === "paddy")).toBe(false);
    const steps = layYear(facts, from, "paddy", ["blackgram", "cotton"]); expect(steps.map((s) => s.crop)).toEqual(["blackgram", "cotton"]);
    expect(steps[0]!.from >= from).toBe(true); expect(daysBetween(steps[0]!.till, steps[1]!.from)).toBeGreaterThanOrEqual(7); expect(steps[1]!.till <= end).toBe(true); expect(nextFree(steps, from)).toBe(addDays(steps[1]!.till, 7)); expect(nextFree([], from)).toBe(from);
  });
  it("a year picked by hand comes to the same sums as the engine's own", () => {
    const from = "2026-12-30", plan = yearPlans(facts, from, "paddy").find((p) => p.steps[0]!.crop === "blackgram")!, steps = layYear(facts, from, "paddy", plan.steps.map((s) => s.crop)), sum = sumYear(steps);
    expect(steps.map((s) => [s.crop, s.from, s.till])).toEqual(plan.steps.map((s) => [s.crop, s.sowFrom, s.harvestBy[1]])); expect(sum).toMatchObject({ months: plan.coveredMonths, money: plan.marginA2flRs, water: plan.irrigationMm });
  });
  it("a crop that no longer fits ends the row, and what is not known stays not known", () => { expect(layYear({ ...facts, waterSure: "limited" }, "2026-12-30", "paddy", ["sugarcane", "blackgram"])).toEqual([]); expect(sumYear([])).toEqual({ months: 0, money: null, water: null, pulse: false }); expect([groupOf("paddy"), groupOf("blackgram"), groupOf("sesame"), groupOf("cotton")]).toEqual(["grain", "pulse", "oil", "other"]); });
});
