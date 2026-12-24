import { describe, expect, it } from "vitest";
import raw from "@/data/supply/outlook.json";
import { SUPPLY_CROP_IDS, supplyCrop, supplyDistrict } from "@/lib/supply/crops";
import { harvestMonth, ownRush, seasonOrder, supplyOutlook } from "@/lib/supply/outlook";
import { monthsText, supplyWords } from "@/lib/supply/words";
import type { SupplyCropId, SupplyData } from "@/lib/supply/types";
import { asksToOpen, guardSupplyReply, supplyFacts, supplyPatch, supplyQuestion, supplyTurn } from "@/lib/assistant/server/supply-facts";
import { executeTool } from "@/lib/assistant/server/tools";

const data = raw as unknown as SupplyData;
const all = SUPPLY_CROP_IDS.flatMap((c) => Array.from({ length: 12 }, (_, m) => {
  const a = supplyOutlook(data, c, "Guntur", m);
  return { a, w: supplyWords(a, data) };
}));
const text = (w: ReturnType<typeof supplyWords>) => [w.lead, w.price, w.source, ...w.where, ...w.why, ...w.right, ...w.now, ...w.unknown].join(" ");

describe("the built record", () => {
  it("only calls a rush what passed the fixed bar", () => {
    for (const [id, r] of Object.entries(data.crops)) {
      const t = r!.tests;
      expect(!!r!.rush, id).toBe(t.arrivals.pass);
      if (t.arrivals.pass) { expect(t.arrivals.years).toBeGreaterThanOrEqual(5); expect(t.arrivals.hit).toBeGreaterThanOrEqual(0.75); expect(t.arrivals.hit - t.arrivals.base).toBeGreaterThanOrEqual(0.25); }
      if (t.price.pass) { expect(t.price.years).toBeGreaterThanOrEqual(8); expect(t.price.hit).toBeGreaterThanOrEqual(0.7); }
      if (r!.share) expect(r!.share.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 1);
    }
  });
  it("the month still running is not in the record", () => {
    expect(data.lastFullMonth < data.builtAt.slice(0, 7)).toBe(true);
  });
});

describe("the answer", () => {
  it("never claims to know demand, and never promises a price", () => {
    for (const { a, w } of all) {
      expect(a.demand).toBe("DEMAND_UNKNOWN");
      expect(text(w)).not.toMatch(/\bprices? will (?!be lower\.$)(?:fall|drop|rise)|guarantee|oversupply is/i);
      expect(text(w)).not.toMatch(/\{\w+\}|undefined|NaN|null|—/);
      expect(w.unknown[0]).toMatch(/Nobody publishes it/);
    }
  });
  it("a crop that failed the test is not enough proof in every month", () => {
    for (const { a, w } of all) if (!a.record?.tests.arrivals.pass) { expect(a.cls).toBe("INSUFFICIENT_EVIDENCE"); expect(w.lead).toMatch(/Not enough proof/); }
  });
  it("chilli in February is a rush month; in August it is not", () => {
    expect(supplyOutlook(data, "chilli", null, 1).cls).toBe("HIGH_PRESSURE");
    expect(supplyOutlook(data, "chilli", null, 7).cls).toBe("LOW_PRESSURE");
  });
  it("says a price fall is not proven unless the price test passed", () => {
    for (const { a, w } of all) if (a.price.startsWith("not-") && !a.record!.tests.price.pass) expect(w.price).toMatch(/[Nn]ot (?:enough proof|proven)/);
  });
  it("tells a farmer when no mandi in the district has a record, and when the record is old", () => {
    const far = supplyWords(supplyOutlook(data, "chilli", "Srikakulam", 1), data);
    expect(far.where.join(" ")).toMatch(/No mandi in Srikakulam/);
    const old = supplyWords(supplyOutlook(data, "paddy", null, 11), data);
    expect(old.why.join(" ")).toMatch(/stop at the 201\d crop year/);
    expect(old.unknown.join(" ")).toMatch(/government centres/);
  });
  it("one mandi is not called the state", () => {
    const r = data.crops.redgram!;
    if (r.mandis.length === 1) expect(supplyWords(supplyOutlook(data, "redgram", null, 0), data).where).toEqual(["This comes from Kurnool only, not the whole state. Yours may differ."]);
  });
  it("another district's pattern is never given as the farmer's own", () => {
    // Srikakulam grows red gram, but only Kurnool has a record: said beside the answer, not further down
    const w = supplyWords(supplyOutlook(data, "redgram", "Srikakulam", 0), data);
    expect(w.where).toEqual(["This comes from Kurnool. No mandi in Srikakulam has a long enough red gram record, so yours may fill up at another time."]);
    expect(supplyFacts({ crop: "red gram", district: "Srikakulam", harvest_month: "January" }).say).toMatch(/No mandi in Srikakulam/);
  });
  it("the farmer's own mandi outweighs the average of the others", () => {
    // Bengal gram: February is Kurnool's rush, while Banaganapalli in Nandyal gets about 7% then
    const a = supplyOutlook(data, "bengalgram", "Nandyal", 1), w = supplyWords(a, data);
    expect([a.differs, a.cls]).toEqual([true, "INSUFFICIENT_EVIDENCE"]);
    expect(w.lead).toMatch(/do not agree about Bengal gram in February/);
    expect(w.where[0]).toMatch(/^At Banaganapalli in your district, February brought about 7%/);
    const same = supplyOutlook(data, "bengalgram", "Kurnool", 1);
    expect([same.differs, same.cls]).toEqual([false, "HIGH_PRESSURE"]);
  });
  it("a month just outside the busy run is not called quiet", () => {
    // January brings 14% of the dry chilli and April 15%: one is in the run of three, the other is not
    const a = supplyOutlook(data, "chilli", null, 0);
    expect(a.edge).toBe(true);
    expect(supplyWords(a, data).lead).toMatch(/^Nearly\. January/);
  });
  it("paddy lost its pass when years with months the site lost were left out", () => {
    const t = data.crops.paddy!.tests.arrivals;
    expect([t.right, t.years, t.pass]).toEqual([8, 11, false]);
    expect(supplyWords(supplyOutlook(data, "paddy", "Dr. B.R. Ambedkar Konaseema", 4), data).lead).toMatch(/Not enough proof/);
  });
  it("a mandi's own busiest months go round the year", () => {
    expect(ownRush([0.4, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.4])).toEqual([11, 0]);
    expect(ownRush(Array(12).fill(1 / 12))).toBeNull();
  });
  it("a crop is stored only when dry, and a short month carries its caution", () => {
    const w = supplyWords(supplyOutlook(data, "onion", null, 10), data);
    expect(w.now.join(" ")).not.toMatch(/67%/); // two months Kurnool never sent in 2024 once made this "67% more"
    const lighter = { ...data, crops: { ...data.crops, onion: { ...data.crops.onion!, mandis: data.crops.onion!.mandis.map((m) => ({ ...m, now: { ratio: 0.6, years: [2022, 2023, 2025], months: 3, side: "lighter" as const } })) } } };
    expect(supplyWords(supplyOutlook(lighter, "onion", null, 10), lighter).now.join(" ")).toMatch(/40% less.*come late/);
  });
  it("a crop that rots is never told to be stored", () => {
    for (const c of ["tomato", "banana", "mango"] as SupplyCropId[]) for (let m = 0; m < 12; m++) expect(supplyOutlook(data, c, null, m).options).not.toContain("store");
    expect(supplyOutlook(data, "paddy", null, 10).options[0]).toBe("support");
  });
  it("a crop sold all year is not called short of data, and an untested link is not called tested", () => {
    const w = supplyWords(supplyOutlook(data, "tomato", null, 6), data);
    expect(w.price).toMatch(/^Tomato is sold all year/);
    expect(w.now.join(" ")).not.toMatch(/did not go with the price/);
  });
  it("every sentence starts with a capital or a figure", () => {
    for (const { w } of all) for (const s of [w.lead, w.price, ...w.where, ...w.why, ...w.right, ...w.now, ...w.unknown]) expect(s).toMatch(/^[A-Z0-9]/);
  });
  it("with no record at all it still answers honestly", () => {
    const a = supplyOutlook({ ...data, crops: {} }, "mango", "Eluru", 4);
    expect(a.cls).toBe("INSUFFICIENT_EVIDENCE");
    expect(text(supplyWords(a, { ...data, crops: {} }))).toMatch(/Too few mandis/);
  });
});

describe("what a farmer types", () => {
  it("knows one crop under its many names, but not fresh chilli", () => {
    expect([supplyCrop("Red Chillies"), supplyCrop("mirchi"), supplyCrop("tur"), supplyCrop("Bengal gram"), supplyCrop("rice"), supplyCrop("tomatoes")]).toEqual(["chilli", "chilli", "redgram", "bengalgram", "paddy", "tomato"]);
    expect(supplyCrop("green chilli")).toBeNull();
    expect([supplyCrop(""), supplyCrop("horse gram"), supplyCrop("sweet corn")]).toEqual([null, null, null]);
  });
  it("matches both spellings of a district", () => {
    expect([supplyDistrict("Chittor"), supplyDistrict("guntur district"), supplyDistrict("SPSR Nellore"), supplyDistrict("Hyderabad")]).toEqual(["Chittoor", "Guntur", "Sri Potti Sriramulu Nellore", null]);
  });
  it("a wrong date is refused, not guessed", () => {
    expect([harvestMonth("2027-02"), harvestMonth("2027-02-31"), harvestMonth("2027-13"), harvestMonth("mid February"), harvestMonth(""), harvestMonth("soon")]).toEqual([1, null, null, 1, null, null]);
    expect([harvestMonth("after market day"), harvestMonth("late December to January")]).toEqual([null, 11]);
  });
  it("reads months over New Year in order", () => {
    expect(monthsText([10, 11, 0])).toBe("November to January");
    expect(seasonOrder(data.crops.paddy!)[0]).toBe(9);
  });
});

describe("Ask KAIROS", () => {
  const f = supplyFacts({ crop: "chilli", district: "Guntur", harvest_month: "2027-02" }, "2026-12-24");
  const support = JSON.stringify(f);
  it("returns ready sentences", () => {
    expect(f.known && f.class).toBe("HIGH_PRESSURE");
    expect(f.say).toMatch(/usually crowds the mandis/);
    expect(guardSupplyReply(f.say, support, f, "en").replaced).toBe(false);
  });
  it("replaces a promise, an invented figure and an invented place", () => {
    for (const bad of ["Prices will fall in February, so sell now.", "The market will crash.", "Demand is strong this year.", "About 83% of farmers sell then.", "Khammam also gets crowded."])
      expect(guardSupplyReply(bad, support, f, "en"), bad).toEqual({ reply: f.say, replaced: true });
  });
  it("does not let a count of past falls stand without the verdict", () => {
    const n = supplyFacts({ crop: "red gram", harvest_month: "January" }, "2026-12-24");
    if (!n.known || n.priceProof === "usual") return;
    const s = JSON.stringify(n), count = /(\d+) of (\d+) past years/.exec(n.say)![0];
    expect(guardSupplyReply(`In ${count}, prices were 3% or more below the months around them.`, s, n, "en").replaced).toBe(true);
    expect(guardSupplyReply(`A price fall is not proven: it happened in ${count}.`, s, n, "en").replaced).toBe(false);
  });
  it("opens the page on what was asked", () => {
    expect(supplyPatch(f)).toEqual({ crop: "chilli", harvestMonth: "February", district: "Guntur" });
    expect([asksToOpen("Open the supply outlook for red gram"), asksToOpen("Will there be oversupply?")]).toEqual([true, false]);
    expect([supplyCrop("chilli"), harvestMonth("February")]).toEqual(["chilli", 1]);
  });
  it("keeps an honest refusal", () => {
    expect(guardSupplyReply("Nobody can say whether prices will fall.", support, f, "en").replaced).toBe(false);
    expect(guardSupplyReply("Any reply.", "", null, "en").replaced).toBe(false);
  });
  it("a question about this year hears this season's sign", () => {
    expect(supplyFacts({ crop: "groundnut", harvest_month: "October" }).say).toMatch(/38% of normal, before sowing ended/);
  });
  it("spots a mandi-timing question the model answered from memory", () => {
    expect(supplyQuestion("When do most farmers bring paddy to the mandi?")).toEqual({ crop: "paddy" });
    expect(supplyQuestion("Is there a glut of red gram coming in January in Kurnool?")).toMatchObject({ harvest_month: "January", district: "Kurnool" });
    expect(supplyQuestion("Too much chilli at the market, prices may fall?")).not.toHaveProperty("harvest_month");
    for (const no of ["What is the paddy price today?", "Too much water in my paddy field", "When should I sow paddy?", "Is there a glut of green chilli?"]) expect(supplyQuestion(no), no).toBeNull();
    expect(supplyQuestion("When does chilli come in market?")).toEqual({ crop: "chilli" }); // not March
    expect(supplyQuestion("Which month is the peak arrival of red gram at the mandi?")).toEqual({ crop: "red gram" });
    expect(supplyQuestion("Is there a glut of horse gram?")).toBeNull();
    // no month was named, so no "Yes" about the month we happen to be in
    expect(supplyFacts({ crop: "chilli" }, "2026-12-24").say).toMatch(/^In past years at Kurnool, Guntur and Hindupur \(Sri Sathya Sai\), February to April brought about .*Tell me your harvest month/);
  });
  it("asks for the month when none was given, and says so for a crop it does not cover", () => {
    expect(JSON.stringify(supplyFacts({ crop: "tomato" }, "2026-12-24"))).toMatch(/Ask which month/);
    expect(supplyFacts({ crop: "cocoa" }).say).toMatch(/does not cover/);
  });
  it("runs through the tool registry and no longer serves invented regions", async () => {
    const ctx = { steps: [], cards: [], uiActions: [], contextPatch: {}, confirmations: [], context: {}, session: {} } as unknown as Parameters<typeof executeTool>[2];
    const out = JSON.parse(await executeTool("supply_outlook", JSON.stringify({ crop: "chilli", harvest_month: "February" }), ctx));
    expect(out.supplyOutlook).toBe(true);
    expect(ctx.cards).toHaveLength(1);
    const old = await executeTool("query_markets", JSON.stringify({ mode: "supply" }), ctx);
    expect(old).not.toMatch(/reg-krishna|productionT/);
  });
  it("stops months, falls, advice and hidden places in the model's own words", () => {
    const seen = JSON.stringify(f);
    for (const bad of ["Sell now.", "Wait until May to sell for a better price.", "Prices usually rise after April.", "Prices are likely to go down.", "Prices will not fall.",
      "Nobody knows demand, but prices will fall.", "Don't worry, prices will rise.", "Dry chilli crowds the mandis in June.", "December is the busiest month.", "February is a quiet month for chilli.",
      "It will be cheaper in February.", "You will earn less in February.", "Harvest early to beat the rush.", "The best time to sell is May.", "There is high demand from exporters.",
      "Hold your chilli.", "Better wait for summer.", "I would sell half in January.", "Prices collapse at harvest.", "Expect lower returns in February.", "Offload your stock this week."])
      expect(guardSupplyReply(bad, seen, f, "en").replaced, bad).toBe(true);
    for (const good of ["February to April are the busy months for dry chilli.", "It is not proven that prices fall then.", "Nobody can say if prices will go up or down.", "June is not a busy month.", "February is the main rush. Dry it well and store part of it."])
      expect(guardSupplyReply(good, seen, f, "en"), good).toEqual({ reply: good, replaced: false });
    const far = supplyFacts({ crop: "red gram", district: "Srikakulam", harvest_month: "January" }), held = `Srikakulam ${JSON.stringify(far)}`;
    expect(guardSupplyReply("In Srikakulam, red gram crowds the mandis in January.", held, far, "en").replaced).toBe(true);
    expect(guardSupplyReply("Red gram crowds the mandis in January at Kurnool. No mandi in Srikakulam has a record.", held, far, "en").replaced).toBe(false);
  });
  it("stops the same in Telugu", () => {
    for (const bad of ["ఫిబ్రవరిలో ధర తగ్గుతుంది.", "ఇప్పుడే అమ్మండి.", "జూన్ లో మిర్చి ఎక్కువ వస్తుంది."]) expect(guardSupplyReply(bad, support, f, "te").replaced, bad).toBe(true);
    expect(guardSupplyReply("ధర తగ్గుతుందో లేదో చెప్పలేం.", support, f, "te").replaced).toBe(false);
  });
  it("a mixed question keeps the other feature's answer, and the record's words stay apart from it", () => {
    const scheme = "Crop insurance covers loss from a cyclone.", price = "Chilli was reported at ₹18,000 a quintal today.";
    const turn = (reply: string, tools: string[], force = false) => supplyTurn({ reply, support: `${support} ₹18,000`, facts: f, locale: "en", tools, force });
    expect(turn(`Prices will fall in February. ${scheme}`, ["supply_outlook", "query_knowledge_and_schemes"])).toEqual({ fixed: f.say, rest: scheme });
    expect(turn(`${price} Sell now.`, ["supply_outlook", "reported_market_prices"])).toEqual({ fixed: f.say, rest: price });
    expect(turn("Prices will fall. Be careful.", ["supply_outlook"])).toEqual({ fixed: f.say, rest: "" });
    const msp = "The support price is fixed by the government.";
    expect(turn(`Hold your chilli. ${msp}`, ["supply_outlook", "query_knowledge_and_schemes"]).rest).toBe(msp);
    expect(turn(`${price} Rain will fall tomorrow.`, ["supply_outlook", "get_weather_forecast"]).fixed).toBe("");
  });
});
