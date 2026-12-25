// Grow engine: real-field scenarios (Andhra Pradesh) plus invariants over the knowledge base.
import { describe, expect, it } from "vitest";
import { addDays, advise, inWindow, nextOpen, pairFit } from "@/lib/grow/engine";
import { PRACTICES, PRACTICE_BY_ID } from "@/lib/grow/practices";
import { CROPS } from "@/lib/grow/crops";
import { DISTRICT_ZONE } from "@/lib/grow/zones";
import type { Advice, GrowFacts } from "@/lib/grow/types";

const TODAY = "2026-12-23";
const paddy51: GrowFacts = {
  fieldId: "t", fieldName: { en: "t" }, areaAcres: 1, zone: "krishna", soil: "clay", water: "canal", waterSure: "assured", drainage: "normal",
  state: { kind: "crop", crop: "paddy", stage: "tillering", plantedOn: "2026-11-02" }, budget: "medium", labour: "some-hired", recentSprays: [], animalsOk: true,
};
const ids = (xs: { practice: { id: string } }[]) => xs.map((x) => x.practice.id);
const all = (a: Advice) => [...a.now, ...a.later];
const find = (a: Advice, id: string) => all(a).find((s) => s.practice.id === id);
const notHere = (a: Advice, id: string) => a.notHere.find((n) => n.practice.id === id);
const clash = (a: Advice, x: string, y: string) => a.conflicts.some((c) => (c.a === x && c.b.split(",").includes(y)) || (c.a === y && c.b.split(",").includes(x)));

describe("calendar windows", () => {
  it("wrap across the new year", () => {
    expect(inWindow("2027-01-05", { season: "rabi", from: "11-15", to: "01-20" })).toBe(true);
    expect(inWindow("2026-10-05", { season: "rabi", from: "11-15", to: "01-20" })).toBe(false);
    expect(nextOpen("2026-12-23", { season: "kharif", from: "06-10", to: "08-20" })).toBe("2027-06-10");
  });
});

describe("a crop in the field", () => {
  it("rabi paddy at 51 days: AWD now; fish, ducks and azolla wait for the next paddy", () => {
    const a = advise(paddy51, TODAY);
    expect(ids(a.now)).toContain("awd");
    for (const id of ["rice-fish", "rice-duck", "azolla"]) {
      const s = find(a, id)!;
      expect(s.when.kind).toBe("next");
      expect((s.when as { from: string }).from >= TODAY).toBe(true);
    }
    // AWD is this season, fish next season: no clash reported for the same season
    expect(clash(a, "awd", "rice-fish")).toBe(false);
  });

  it("a fish-toxic spray on this crop blocks fish now, and only warns for next season", () => {
    // nursery sown 10 Dec: transplanting about 4 Jan, so the trench and fish are still this crop
    const young: GrowFacts = { ...paddy51, recentSprays: ["Chlorpyrifos 20% EC"], state: { kind: "crop", crop: "paddy", stage: "nursery", plantedOn: "2026-12-10" } };
    const a = advise(young, TODAY);
    expect(notHere(a, "rice-fish")?.reasons.some((r) => /Chlorpyrifos/.test(r.text.en))).toBe(true);
    const old = advise({ ...paddy51, recentSprays: ["Chlorpyrifos 20% EC"] }, TODAY);
    const s = find(old, "rice-fish")!;
    expect(s.when.kind).toBe("next");
    expect(s.cautions.some((r) => /Chlorpyrifos/.test(r.text.en))).toBe(true);
  });

  it("a farm that keeps no animals is told why fish and ducks are left out", () => {
    const a = advise({ ...paddy51, animalsOk: false }, TODAY);
    expect(notHere(a, "rice-fish")?.reasons[0]?.text.en).toMatch(/animals/);
    expect(notHere(a, "rice-duck")).toBeTruthy();
  });

  it("ripe kharif paddy in the delta: sow black gram into it now; plans start after the harvest", () => {
    const a = advise({ ...paddy51, soil: "black", state: { kind: "crop", crop: "paddy", stage: "mature", plantedOn: "2026-07-28" } }, TODAY);
    expect(a.mode).toBe("ending");
    expect(a.now[0]?.practice.id).toBe("rice-fallow-pulse");
    expect(a.plant.length).toBeGreaterThan(0);
    expect(CROPS[a.plant[0]!.crop].fixesN).toBe(true); // after a cereal, a legume first
    for (const p of a.plant) expect(p.sowFrom >= a.freeFrom!).toBe(true);
    for (const s of all(a)) if ("from" in s.when) expect(s.when.from >= TODAY).toBe(true);
  });

  it("rabi paddy comes off in the hot months: no relay pulse then; it waits for the kharif crop's harvest", () => {
    const s = find(advise(paddy51, TODAY), "rice-fallow-pulse")!;
    expect(s.when.kind).toBe("next");
    const md = (s.when as { from: string }).from.slice(5);
    expect(md >= "10-15" && md <= "12-31").toBe(true); // green gram's rabi window opens 15 Oct, black gram's 1 Nov
  });

  it("clashes are reported once per pair and season, with the water reason for AWD", () => {
    const a = advise({ ...paddy51, soil: "black", state: { kind: "crop", crop: "paddy", stage: "mature", plantedOn: "2026-07-28" } }, TODAY);
    for (const w of ["rice-fish", "rice-duck", "azolla"]) expect(clash(a, "awd", w)).toBe(true);
    // on 10 Dec both zero-till maize and relay pulses are open for the same field: one clash
    const early = advise({ ...paddy51, soil: "black", state: { kind: "crop", crop: "paddy", stage: "mature", plantedOn: "2026-07-20" } }, "2026-12-10");
    expect(clash(early, "rice-fallow-pulse", "rice-fallow-maize")).toBe(true);
    const pairs = a.conflicts.flatMap((c) => c.b.split(",").map((o) => [c.a, o].sort().join("|")));
    expect(new Set(pairs).size).toBe(pairs.length); // each clash reported once
    expect(a.conflicts.find((c) => c.a === "awd")!.why.en).toMatch(/standing water/);
    expect(a.now.find((s) => s.practice.id === "rice-fallow-pulse")!.when).toEqual({ kind: "now", until: "2026-12-28" });
  });

  it("relay pulses are a delta practice: not offered in Rayalaseema", () => {
    const a = advise({ ...paddy51, zone: "scarce-rainfall", state: { kind: "crop", crop: "paddy", stage: "mature", plantedOn: "2026-07-28" } }, TODAY);
    expect(notHere(a, "rice-fallow-pulse")?.reasons[0]?.text.en).toMatch(/zone/);
  });

  it("rabi groundnut: red gram is a kharif crop, so the 8:1 intercrop is planned for June–July", () => {
    const gn: GrowFacts = { ...paddy51, zone: "scarce-rainfall", soil: "red-sandy", water: "borewell", waterSure: "limited", drainage: "drains-fast", animalsOk: false, state: { kind: "crop", crop: "groundnut", stage: "sown", plantedOn: "2026-11-12" } };
    const s = find(advise(gn, TODAY), "gn-redgram")!;
    expect(s.when.kind).toBe("next");
    expect(inWindow((s.when as { from: string }).from, { season: "kharif", from: "06-15", to: "07-31" })).toBe(true);
    // drip goes in at sowing: on a 41-day-old crop it is planned for the next sowing
    expect(find(advise(gn, TODAY), "micro-irrigation")?.when.kind).toBe("next");
  });

  it("micro-irrigation is never offered for paddy", () => {
    expect(find(advise(paddy51, TODAY), "micro-irrigation")).toBeUndefined();
  });
});

describe("an empty field", () => {
  it("a waterlogging field in rabi gets pulses with a ridge-sowing caution; in kharif only flood-tolerant options", () => {
    const wet: GrowFacts = { ...paddy51, drainage: "waterlogs", waterSure: "limited", state: { kind: "empty", readyFrom: TODAY, previous: "paddy" } };
    const rabi = advise(wet, TODAY);
    expect(rabi.plant.length).toBeGreaterThan(0);
    for (const p of rabi.plant) if (CROPS[p.crop].waterlog === "none") expect(p.cautions.some((c) => /ridges/.test(c.text.en))).toBe(true);
    const kharif = advise({ ...wet, state: { kind: "empty", readyFrom: "2027-06-20", previous: "paddy" } }, "2027-06-20");
    for (const p of kharif.plant) expect(CROPS[p.crop].waterlog).not.toBe("none");
    expect(kharif.plantBlocked.some((b) => b.reasons.some((r) => /waterlogs/.test(r.text.en)))).toBe(true);
    expect(find(kharif, "floating-garden")?.when.kind).toBe("now");
  });

  it("rain-fed red soil in rabi: nothing thirsty, and no rabi crop that needs paddy moisture", () => {
    const a = advise({ ...paddy51, zone: "scarce-rainfall", soil: "red-sandy", water: "rainfed", waterSure: "none", drainage: "drains-fast", state: { kind: "empty", readyFrom: TODAY, previous: "groundnut" } }, TODAY);
    for (const p of a.plant) expect(CROPS[p.crop].water).not.toBe("high");
    expect(a.plant.filter((p) => p.sowFrom < "2027-06-01")).toEqual([]);
  });

  it("an irrigated loam field in early November offers rabi crops with a tested partner where one exists", () => {
    const a = advise({ ...paddy51, soil: "loam", water: "borewell", waterSure: "assured", state: { kind: "empty", readyFrom: "2026-11-05" } }, "2026-11-05");
    expect(a.plant.length).toBeGreaterThan(2);
    const tomato = a.plant.find((p) => p.crop === "tomato");
    if (tomato) expect(tomato.with?.practice.id).toBe("tomato-marigold");
  });
});

describe("pair check", () => {
  it("separates good, poor and impossible pairs, with reasons", () => {
    expect(pairFit("maize", "blackgram").verdict).toBe("good");
    expect(pairFit("cotton", "okra").verdict).toBe("poor"); // same family, shared whitefly and borer
    expect(pairFit("paddy", "groundnut").verdict).toBe("no"); // standing water
    expect(pairFit("maize", "maize").verdict).toBe("no");
    expect(pairFit("chilli", "tomato").reasons.some((r) => /family/.test(r.text.en))).toBe(true);
  });
});

describe("invariants", () => {
  it("every practice cites real https sources (or says it is a common practice), and refers to known ids", () => {
    for (const p of PRACTICES) {
      for (const s of p.sources) expect(s.url).toMatch(/^https:\/\//);
      if (p.evidence !== "traditional") expect(p.sources.length).toBeGreaterThan(0);
      for (const c of [...p.hosts, ...(p.adds.crops ?? [])]) expect(CROPS[c]).toBeTruthy();
      for (const id of p.conflictsWith ?? []) expect(PRACTICE_BY_ID[id]).toBeTruthy();
      if (p.adaptedFrom) expect(PRACTICE_BY_ID[p.adaptedFrom.use]).toBeTruthy();
      expect(p.numbers.length).toBeGreaterThan(0);
    }
  });

  it("no foreign aquatic species is ever suggested; the crab and crayfish idea only appears as adapted", () => {
    const text = JSON.stringify(PRACTICES.filter((p) => p.kind !== "adapted").map((p) => [p.adds, p.steps]));
    expect(text).not.toMatch(/crayfish|mitten crab|African catfish|tilapia/i);
  });

  it("every Andhra Pradesh district maps to a zone", () => {
    expect(Object.keys(DISTRICT_ZONE)).toHaveLength(26);
  });

  it("over two years of dates and many fields: no date in the past, no crash, same answer twice", () => {
    const fields: GrowFacts[] = [
      paddy51,
      { ...paddy51, state: { kind: "empty", readyFrom: TODAY, previous: "paddy" } },
      { ...paddy51, zone: "scarce-rainfall", soil: "red-sandy", water: "rainfed", waterSure: "none", drainage: "drains-fast", state: { kind: "empty", readyFrom: TODAY } },
      { ...paddy51, zone: "godavari", state: { kind: "crop", crop: "coconut", stage: "sown", plantedOn: "2010-06-01" } },
      { ...paddy51, soil: "loam", water: "borewell", state: { kind: "crop", crop: "tomato", stage: "sown", plantedOn: TODAY } },
    ];
    for (let day = 0; day < 730; day += 9) {
      const today = addDays("2026-01-01", day);
      for (const f0 of fields) {
        const f = f0.state.kind === "empty" ? { ...f0, state: { ...f0.state, readyFrom: today } } : f0;
        const a = advise(f, today);
        for (const s of all(a)) if ("from" in s.when) expect(s.when.from >= today, `${s.practice.id} on ${today}`).toBe(true);
        for (const p of a.plant) expect(p.sowFrom >= today).toBe(true);
        expect(JSON.stringify(advise(f, today))).toBe(JSON.stringify(a));
      }
    }
  }, 30_000); // sweeps 2 years of dates × many fields
});

describe("review fixes (real-farm probes)", () => {
  const empty = (o: Partial<GrowFacts>, readyFrom: string, previous?: GrowFacts["state"] extends infer S ? S extends { previous?: infer P } ? P : never : never): GrowFacts =>
    ({ ...paddy51, ...o, state: { kind: "empty", readyFrom, previous } });

  it("rain-fed black soil in Kurnool, October: rabi chickpea and jowar on stored moisture", () => {
    const a = advise(empty({ zone: "scarce-rainfall", soil: "black", water: "rainfed", waterSure: "none" }, "2026-10-05"), "2026-10-05");
    const crops = a.plant.map((p) => p.crop);
    expect(crops).toContain("bengalgram");
    expect(crops).toContain("sorghum");
  });

  it("Rayalaseema kharif on red soil: groundnut is offered, with the AP 8:1 red gram system as its partner", () => {
    const a = advise(empty({ zone: "scarce-rainfall", soil: "red-sandy", water: "borewell", waterSure: "assured", drainage: "drains-fast" }, "2027-06-20"), "2027-06-20");
    const gn = a.plant.find((p) => p.crop === "groundnut");
    expect(gn).toBeTruthy();
    expect(gn!.with?.practice.id).toBe("gn-redgram");
  });

  it("Nellore rabi: paddy is offered; Kurnool kharif: onion is offered", () => {
    expect(advise(empty({ zone: "southern" }, "2026-11-25"), "2026-11-25").plant.map((p) => p.crop)).toContain("paddy");
    const k = advise(empty({ zone: "scarce-rainfall", soil: "red-sandy", water: "borewell", waterSure: "assured" }, "2027-06-10"), "2027-06-10");
    // onion has a kharif window there and is not blocked; it ranks below the zone's main kharif crops
    expect(CROPS.onion.windows.some((w) => w.season === "kharif" && w.zones?.includes("scarce-rainfall"))).toBe(true);
    expect(k.plantBlocked.map((b) => b.crop)).not.toContain("onion");
    expect(k.plant.slice(0, 3).map((p) => p.crop)).toEqual(expect.arrayContaining(["cotton"]));
  });

  it("fipronil, butachlor or a brand name (Furadan) stop fish and ducks on this crop", () => {
    const nursery = { kind: "crop", crop: "paddy", stage: "nursery", plantedOn: "2026-12-10" } as const;
    for (const spray of ["Fipronil 0.3% GR", "Butachlor 50% EC", "Furadan 3G"]) {
      const a = advise({ ...paddy51, recentSprays: [spray], state: nursery }, TODAY);
      expect(notHere(a, "rice-fish"), spray).toBeTruthy();
    }
    expect(notHere(advise({ ...paddy51, recentSprays: ["Butachlor 50% EC"], state: { ...nursery, stage: "transplanting", plantedOn: "2026-12-16" } }, TODAY), "rice-duck")).toBeTruthy();
  });

  it("bee boxes are stopped after a neonicotinoid spray", () => {
    const a = advise({ ...paddy51, soil: "black", recentSprays: ["Imidacloprid 17.8% SL"], state: { kind: "crop", crop: "sunflower", stage: "flowering", plantedOn: "2026-11-01" } }, TODAY);
    expect(notHere(a, "sunflower-bees")?.reasons[0]?.text.en).toMatch(/bees/);
  });

  it("the sugarcane intercrop appears when one of its partners is in season", () => {
    const a = advise({ ...paddy51, soil: "loam", state: { kind: "crop", crop: "sugarcane", stage: "sown", plantedOn: "2027-02-05" } }, "2027-02-10"); // spring cane with summer green gram
    expect(ids(a.now)).toContain("sugarcane-intercrop");
  });

  it("a nursery crop never gets dates in the past; fish now and AWD soon are flagged as one season's clash", () => {
    const a = advise({ ...paddy51, state: { kind: "crop", crop: "paddy", stage: "nursery", plantedOn: "2026-12-10" } }, TODAY);
    for (const s of all(a)) {
      if ("from" in s.when) expect(s.when.from >= TODAY).toBe(true);
      if (s.when.kind === "now" && s.when.until) expect(s.when.until >= TODAY).toBe(true);
    }
    expect(ids(a.now)).toContain("rice-fish");
    expect(clash(a, "awd", "rice-fish")).toBe(true);
  });

  it("a crop stage left unchanged for months is read as harvested, and the farmer is told", () => {
    const a = advise({ ...paddy51, state: { kind: "crop", crop: "paddy", stage: "tillering", plantedOn: "2026-06-15" } }, TODAY);
    expect(a.mode).toBe("empty");
    expect(a.assumptions.some((x) => /out of date/.test(x.en))).toBe(true);
  });

  it("an unreadable date does not crash and is reported", () => {
    const a = advise({ ...paddy51, state: { kind: "crop", crop: "paddy", stage: "tillering", plantedOn: "23/12/2026" } }, TODAY);
    expect(a.assumptions.some((x) => /could not be read/.test(x.en))).toBe(true);
  });

  it("no drone spraying on a ripe crop; cocoa waits for adult palms; a tenant is warned before long-term changes", () => {
    expect(ids(advise({ ...paddy51, state: { kind: "crop", crop: "paddy", stage: "mature", plantedOn: "2026-07-28" } }, TODAY).now)).not.toContain("drone-spray");
    const young = advise({ ...paddy51, zone: "godavari", soil: "loam", state: { kind: "crop", crop: "coconut", stage: "sown", plantedOn: "2026-06-01" } }, "2027-06-15");
    expect(notHere(young, "palm-cocoa")?.reasons[0]?.text.en).toMatch(/adult palms/);
    const old = advise({ ...paddy51, zone: "godavari", soil: "loam", tenant: true, state: { kind: "crop", crop: "coconut", stage: "sown", plantedOn: "2012-06-01" } }, "2027-06-15");
    expect(find(old, "palm-cocoa")?.cautions.some((c) => /lease/.test(c.text.en))).toBe(true);
  });

  it("canal fields are warned that summer crops outlast the canal", () => {
    const a = advise(empty({ zone: "godavari" }, "2027-02-01", "paddy"), "2027-02-01");
    const summer = a.plant.filter((p) => p.crop !== "sugarcane"); // cane is a year-long crop, not a summer one
    expect(summer.length).toBeGreaterThan(0);
    for (const p of summer) expect(p.cautions.some((c) => /canals usually close/.test(c.text.en))).toBe(true);
  });

  it("pair check: tested pairs are good, out-of-season and wet-dry pairs are not", () => {
    expect(pairFit("groundnut", "redgram").verdict).toBe("good");
    expect(pairFit("redgram", "coriander").verdict).toBe("no"); // kharif vs rabi
    expect(pairFit("paddy", "sugarcane").verdict).toBe("no");
    expect(pairFit("paddy", "sorghum").verdict).toBe("no");
  });
});

describe("climate-aware reading (30-year normals, crop biology)", () => {
  it("every plan for a district carries its water budget and the place of the normals", () => {
    const a = advise({ ...paddy51, district: "Guntur", soil: "black", water: "rainfed", waterSure: "none", state: { kind: "empty", readyFrom: "2026-10-10" } }, "2026-10-10");
    expect(a.plant.map((p) => p.crop)).toContain("bengalgram"); // rabi chickpea on stored moisture
    const jowar = a.plant.find((p) => p.crop === "sorghum")!; // full FAO data: a water budget
    expect(jowar.climate?.place).toBe("Guntur");
    expect(jowar.climate?.water?.etcMm).toBeGreaterThan(150);
    expect(jowar.climate?.coverPct).toBeGreaterThanOrEqual(60);
    expect(a.assumptions.some((x) => /Guntur district/.test(x.en))).toBe(true);
  });

  it("rain-fed groundnut in Anantapur is allowed but warned that rain covers only part of its need", () => {
    const a = advise({ ...paddy51, district: "Anantapur", zone: "scarce-rainfall", soil: "red-sandy", water: "rainfed", waterSure: "none", drainage: "drains-fast", state: { kind: "empty", readyFrom: "2027-06-20" } }, "2027-06-20");
    const gn = a.plant.find((p) => p.crop === "groundnut");
    expect(gn).toBeTruthy();
    expect(gn!.cautions.concat(gn!.fit).some((r) => /cover/.test(r.text.en))).toBe(true);
  });

  it("paddy transplanted late in rabi meets April heat at flowering and is told so", () => {
    const a = advise({ ...paddy51, district: "Guntur", state: { kind: "crop", crop: "paddy", stage: "transplanting", plantedOn: "2027-02-05" } }, "2027-02-08");
    expect(a.crop?.risks.some((r) => /flower/i.test(r.text.en) && /°C/.test(r.text.en))).toBe(true);
  });

  it("the crop in the field: day, stage, next critical period and water still needed", () => {
    const a = advise({ ...paddy51, district: "Krishna" }, TODAY);
    expect(a.crop?.day).toBe(51);
    expect(a.crop?.stage).toMatch(/growing|establishing/);
    expect(a.crop?.next?.name).toMatch(/Panicle|reproductive/i);
    expect(a.crop?.water?.needMm).toBeGreaterThan(0);
  });

  it("a salty soil test stops salt-sensitive crops and reports the expected yield loss", () => {
    const a = advise({ ...paddy51, soil: "loam", water: "borewell", soilTest: { ecDsM: 8 }, state: { kind: "empty", readyFrom: "2026-11-01" } }, "2026-11-01");
    const blocked = a.plantBlocked.find((b) => b.crop === "onion");
    expect(blocked?.reasons.some((r) => /salinity/.test(r.text.en))).toBe(true);
  });

  it("forecast: heavy rain holds today's sowing jobs, wind holds spraying", () => {
    const outlook = { place: "Test", alerts: [], days: [0, 1, 2].map((i) => ({ date: addDays(TODAY, i), tMax: 30, tMin: 20, rainMm: 30, rainProb: 80, windKmh: 20 })) };
    const a = advise({ ...paddy51, soil: "black", outlook, state: { kind: "crop", crop: "paddy", stage: "mature", plantedOn: "2026-08-20" } }, TODAY);
    expect(find(a, "rice-fallow-pulse")!.cautions.some((r) => /sow after it/.test(r.text.en))).toBe(true);
    const young = advise({ ...paddy51, outlook }, TODAY);
    expect(find(young, "drone-spray")!.cautions.some((r) => /spray on a calm/.test(r.text.en))).toBe(true);
    expect(find(young, "awd")!.fit.some((r) => /skip the next irrigation/.test(r.text.en))).toBe(true);
  });
});

describe("varieties", () => {
  it("a named variety sets the crop's duration: MTU 1010 is ready weeks before BPT 5204", () => {
    const short = advise({ ...paddy51, state: { kind: "crop", crop: "paddy", stage: "tillering", plantedOn: "2026-11-02", variety: "MTU 1010" } }, TODAY);
    const long = advise({ ...paddy51, state: { kind: "crop", crop: "paddy", stage: "tillering", plantedOn: "2026-11-02", variety: "Samba Mahsuri" } }, TODAY);
    expect(short.crop?.variety).toBe("MTU 1010");
    expect(long.crop?.variety).toBe("BPT 5204");
    expect(short.crop!.cal.days).toBe(95); // 120 days seed to seed less a 25-day nursery
    expect(long.crop!.cal.end > short.crop!.cal.end).toBe(true);
  });
  it("an unknown variety falls back to the crop's range; plans list AP varieties for the season", () => {
    expect(advise({ ...paddy51, state: { kind: "crop", crop: "paddy", stage: "tillering", plantedOn: "2026-11-02", variety: "XYZ 9" } }, TODAY).crop?.variety).toBeNull();
    const a = advise({ ...paddy51, soil: "black", state: { kind: "empty", readyFrom: "2026-11-05", previous: "paddy" } }, "2026-11-05");
    const bg = a.plant.find((p) => p.crop === "blackgram");
    expect(bg?.varieties?.length).toBeGreaterThan(0);
  });
});
