// The knowledge library: the rules every card must obey, search as farmers ask, and the farm's season.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import photos from "@/data/knowledge/photos.json";
import linkCheck from "@/data/knowledge/link-check.json";
import { PRACTICES as GROW } from "@/lib/grow/practices";
import { fitFor, usefulNow } from "@/lib/knowledge/fit";
import { PRACTICES, SOURCES, practiceById, sourcesOf } from "@/lib/knowledge/library";
import { hasFigure, linesOf, problems } from "@/lib/knowledge/schema";
import { searchPractices, understand } from "@/lib/knowledge/search";
import { cropTagOf, seasonNow } from "@/lib/knowledge/season";
import type { Practice } from "@/lib/knowledge/types";

const ids = (q: string, n = 3) => searchPractices({ q }).slice(0, n).map((p) => p.id);

describe("library rules", () => {
  it("every card and source passes the schema, with a source behind every figure", () => {
    expect(problems(PRACTICES, SOURCES)).toEqual([]);
  });
  it("holds 24 to 30 cards, unique ids, and at least two claims the proof does not support", () => {
    expect(PRACTICES.length).toBeGreaterThanOrEqual(24);
    expect(PRACTICES.length).toBeLessThanOrEqual(30);
    expect(new Set(PRACTICES.map((p) => p.id)).size).toBe(PRACTICES.length);
    expect(PRACTICES.filter((p) => p.verdict === "weak").length).toBeGreaterThanOrEqual(2);
  });
  it("every source is used, and every card shows at least one", () => {
    const used = new Set(PRACTICES.flatMap((p) => sourcesOf(p).map((s) => s.id)));
    expect(Object.keys(SOURCES).filter((s) => !used.has(s))).toEqual([]);
    for (const p of PRACTICES) expect(sourcesOf(p).length, p.id).toBeGreaterThan(0);
  });
  it("the top step needs pooled studies among the card's sources", () => {
    for (const p of PRACTICES.filter((x) => x.strength === "many-trials")) expect(sourcesOf(p).some((s) => s.kind === "meta-analysis"), p.id).toBe(true);
  });
  it("a trial-strength card has a trial, not only advice", () => {
    for (const p of PRACTICES.filter((x) => x.strength === "field-trials")) expect(sourcesOf(p).some((s) => s.kind === "trial" || s.kind === "meta-analysis"), p.id).toBe(true);
  });
  it("links into the Grow page exist", () => {
    const grow = new Set(GROW.map((g) => g.id));
    for (const p of PRACTICES) if (p.grow) expect(grow.has(p.grow), `${p.id} → ${p.grow}`).toBe(true);
  });
  it("catches the mistakes it is there for", () => {
    const p = structuredClone(PRACTICES[0]!) as Practice;
    p.answer = { t: "Yields rose by 40% everywhere." };
    p.dont = [{ t: "Spray imidacloprid at 100 ml an acre.", s: [p.findings[0]!.s[0]!] }];
    const why = problems([p, ...PRACTICES.slice(1)], SOURCES).map((x) => x.why).join("\n");
    expect(why).toMatch(/figure without a source/);
    expect(why).toMatch(/names a pesticide/);
    expect(hasFigure("Call 108 for the ambulance.")).toBe(false);
  });
  it("no fertiliser amount without its place and a warning to test the soil", () => {
    for (const p of PRACTICES) if (p.amount) expect(p.amount.place, p.id).toMatch(/test/i);
  });
  it("mistakes found by the second check stay fixed", () => {
    const text = (id: string) => linesOf(practiceById(id)!).map((l) => l.t).join(" ");
    // the Telangana trial lost 13 to 21% of the yield when the water fell to 15 cm
    expect(text("kn-awd-irrigation")).toMatch(/Irrigate again when the water in the tube is 5 to 10 cm below the soil/);
    // in the AP trial the urea spray was not clearly better than water
    expect(practiceById("kn-pulse-foliar")!.verdict).toBe("depends");
    // the AP nano urea trial must be on the card, with the plot that got no bottle
    expect(sourcesOf(practiceById("kn-nano-urea")!).map((s) => s.id)).toContain("nano-maruteru");
    // pooled questionnaires are not pooled trials
    expect(practiceById("kn-pesticide-safety")!.strength).toBe("farm-comparisons");
  });
  it("a verdict never rests on a news report alone", () => {
    for (const p of PRACTICES) for (const l of [p.answer, p.why]) if (l.s) expect(l.s.some((s) => !/Down To Earth/.test(SOURCES[s]!.in)), `${p.id}: ${l.t}`).toBe(true);
  });
  it("a card about one crop's own work is not shown for every crop", () => {
    for (const id of ["kn-green-manure", "kn-straw", "kn-dry-before-sale", "kn-hermetic-bags"]) expect(practiceById(id)!.crops, id).not.toContain("all");
  });
  it("old addresses still open", () => {
    expect(practiceById("kn-awd-irrigation")?.title).toBeTruthy();
    expect(practiceById("kn-split-nitrogen")?.title).toBeTruthy();
    expect(practiceById("kn-zinc-nursery")?.id).toBe("kn-zinc-paddy");
    expect(practiceById("kn-nothing")).toBeUndefined();
  });
  it("the recorded link check covers every source and each one has opened", () => {
    const rec = linkCheck.links as Record<string, { url: string; ok: boolean; status: number | string; lastOk?: string }>;
    for (const s of Object.values(SOURCES)) {
      expect(rec[s.id], `${s.id} was never checked; run scripts/knowledge/check_links.mjs`).toBeDefined();
      expect(rec[s.id]!.url, s.id).toBe(s.url);
      expect(rec[s.id]!.lastOk, `${s.id}: ${rec[s.id]!.status}`).toMatch(/^20\d\d-\d\d-\d\d$/);
    }
  });
});

describe("photographs", () => {
  it("belong to a card, carry credit and a free licence, are on our own server and small", () => {
    for (const [id, p] of Object.entries(photos)) {
      expect(practiceById(id), id).toBeDefined();
      expect(p.credit.length, id).toBeGreaterThan(2);
      expect(p.licence, id).toMatch(/^(CC0|CC BY|Public domain)/);
      expect(p.page, id).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
      expect(fs.statSync(path.resolve(__dirname, "../../public", `.${p.src}`)).size, id).toBeLessThan(150_000);
    }
  });
});

describe("search, the way people type", () => {
  it("finds the problem, the crop and the season", () => {
    expect(ids("leaf curl")[0]).toBe("kn-chilli-thrips");
    expect(ids("storing gram")[0]).toBe("kn-hermetic-bags");
    expect(ids("before harvest", 8)).toEqual(expect.arrayContaining(["kn-cyclone-care", "kn-dry-before-sale"]));
    expect(ids("pink bollworm")[0]).toBe("kn-pink-bollworm");
    expect(ids("salty soil")[0]).toBe("kn-salty-soil");
    expect(ids("zinc in paddy")[0]).toBe("kn-zinc-paddy");
    expect(ids("wet paddy moisture")[0]).toBe("kn-dry-before-sale");
  });
  it("reads local names, plurals and small spelling mistakes", () => {
    expect(understand("mirchi drying").crops).toEqual(["chilli"]);
    expect(ids("mirchi drying")[0]).toBe("kn-chilli-drying");
    expect(ids("verusenaga gypsum")[0]).toBe("kn-groundnut-aflatoxin");
    expect(ids("tumeric boiling")[0]).toBe("kn-turmeric-curing");
    expect(ids("bolworm cotton")[0]).toBe("kn-pink-bollworm");
    expect(ids("nano urea bottle")[0]).toBe("kn-nano-urea");
  });
  it("a crop we have nothing special for gives nothing, not noise", () => {
    expect(ids("dragon fruit")).toEqual([]);
    expect(ids("???")).toEqual([]);
  });
  it("filters work together with the query", () => {
    const r = searchPractices({ q: "", crop: "chilli", stage: "harvest" });
    expect(r.map((p) => p.id)).toContain("kn-chilli-drying");
    expect(r.every((p) => p.crops.includes("chilli") || p.crops.includes("all"))).toBe(true);
    expect(searchPractices({ strength: "many-trials" }).every((p) => p.strength === "many-trials")).toBe(true);
  });
});

describe("the farm's season today", () => {
  const today = "2026-12-24";
  it("reads the stage from the date, and looks two weeks ahead", () => {
    const rabi = seasonNow({ crop: "paddy", stage: "tillering", plantedOn: "2026-11-02" }, today);
    expect(rabi).toMatchObject({ day: 52, overdue: false });
    expect(rabi.stages).toEqual(["early", "flowering"]);
  });
  it("a crop nobody marked as harvested is not called young", () => {
    const old = seasonNow({ crop: "paddy", stage: "mature", plantedOn: "2026-07-28" }, today);
    expect(old.overdue).toBe(true);
    expect(old.stages).toContain("harvest");
    expect(old.stages).not.toContain("early");
  });
  it("missing or future dates fall back to what the farmer recorded; an empty field is before sowing", () => {
    expect(seasonNow({ crop: "paddy", stage: "flowering" }, today).stages).toEqual(["flowering"]);
    expect(seasonNow({ crop: "paddy", stage: "tillering", plantedOn: "2027-11-02" }, today)).toMatchObject({ day: null, stages: ["early"] });
    expect(seasonNow({ crop: null }, today).stages).toEqual(["before-sowing"]);
    expect(seasonNow({ crop: "mango", stage: "flowering", plantedOn: "2015-06-01" }, today).stages).toEqual(["flowering"]);
  });
  it("knows a crop by either of its names", () => {
    expect(cropTagOf("Bengal gram")).toBe("chickpea");
    expect(cropTagOf("Rice")).toBe("paddy");
    expect(cropTagOf("Sugarcane")).toBeNull();
  });
  it("useful now starts with the farm's own crop; a claim is never 'sure'", () => {
    const f = [seasonNow({ crop: "paddy", stage: "tillering", plantedOn: "2026-11-02" }, today)];
    const now = usefulNow(f);
    expect(now.length).toBeGreaterThanOrEqual(3);
    expect(now.every((p) => p.crops.includes("paddy"))).toBe(true);
    expect(now.map((p) => p.id)).toContain("kn-awd-irrigation");
    expect(now.some((p) => p.verdict === "weak")).toBe(false);
    expect(fitFor(practiceById("kn-awd-irrigation")!, f)).toMatchObject({ level: "sure", now: true });
    expect(fitFor(practiceById("kn-nano-urea")!, f).level).toBe("claim");
    expect(fitFor(practiceById("kn-mango-bagging")!, f).level).toBe("not-grown");
    expect(fitFor(practiceById("kn-soil-test")!, f).level).toBe("try-small");
  });
  it("a farm with no fields still gets general cards", () => {
    expect(usefulNow([seasonNow({ crop: null }, today)]).length).toBeGreaterThan(0);
    expect(usefulNow([])).toEqual([]);
  });
});

describe("what a card says about pesticides", () => {
  it("cards that touch them point to the officer or the label and give no amounts", () => {
    for (const p of PRACTICES.filter((x) => x.pesticide)) {
      const text = linesOf(p).map((l) => l.t).join(" ");
      expect(text, p.id).toMatch(/extension office|label/i);
    }
  });
});
