import { describe, expect, it, vi } from "vitest";
import { BLANK, grams, judge, MOST_G, readForm, wholePacks, type Around, type Ask, type Form, type Known } from "../../inside/supply/judge";
import { cover, groupNow, lineOf, listed } from "../../inside/supply/data";
import { packOf } from "../../inside/supply/pack";
import { tell, tidy, weight } from "../../inside/supply/say";
import { mark, tabOf } from "../../inside/supply/slipdata";
import { keep, makeSlip, readSupply, useSupply } from "../../inside/supply/store";
import { GROUPS } from "../../lib/demo/decide";
import { checkPurchase, SAMPLE_DOCS } from "../../lib/demo/inputs";
import { PESTICIDE_SAMPLE } from "../../lib/demo/eye";
import { rupees } from "../../lib/format";
import { useDemo } from "../../lib/store";

const known: Known = { found: "yes", rule: "ALLOW" };
const ask: Ask = { packG: 500, packs: 1, price: rupees(300), delivery: rupees(0), mrp: null, expires: null };
const around: Around = { shortG: 700, today: "2026-12-24", offers: [{ shop: "Agri store", perKg: rupees(600) }, { shop: "Online", perKg: rupees(650) }], seen: null };
const seal = (r: ReturnType<typeof judge>, id: string) => r.seals.find((s) => s.id === id)!;
const form = (f: Partial<Form>): Form => ({ ...BLANK, productId: "prd-ins-a", size: "500", unit: "g", price: "300", ...f });

describe("Check a purchase: one answer out of seven", () => {
  it("passes only when all four seals close", () => {
    const r = judge(known, ask, around);
    expect(r.answer).toBe("PASS_CHECKS"); expect(r.perKg).toBe(rupees(600)); expect(r.seals.map((s) => s.state)).toEqual(["good", "good", "good", "good"]);
  });
  it("a blank price never passes, whatever else is right", () => {
    const r = judge(known, { ...ask, price: null }, around);
    expect(r.answer).toBe("INSUFFICIENT_EVIDENCE"); expect(r.perKg).toBeNull(); expect(r.total).toBeNull(); expect(seal(r, "price").state).toBe("open");
  });
  it("a price of ₹0 is no price", () => {
    const r = judge(known, { ...ask, price: rupees(0) }, around);
    expect(r.answer).toBe("INSUFFICIENT_EVIDENCE"); expect(r.perKg).toBeNull(); expect(seal(r, "price").why).toBe("priceless");
  });
  it("a blank delivery cost is not free delivery", () => { expect(judge(known, { ...ask, delivery: null }, around).answer).toBe("INSUFFICIENT_EVIDENCE"); });
  it("a blank or impossible quantity never passes", () => {
    for (const bad of [{ packG: null }, { packs: null }, { packG: 0 }, { packs: 0 }, { packs: -1 }, { packG: NaN }, { packs: 1.5 }]) { const r = judge(known, { ...ask, ...bad }, around); expect(r.answer).not.toBe("PASS_CHECKS"); expect(r.perKg).toBeNull(); expect(r.buyingG).toBeNull(); }
  });
  it("no other shop to compare with is not a fair price", () => { const r = judge(known, ask, { ...around, offers: [] }); expect(r.answer).toBe("INSUFFICIENT_EVIDENCE"); expect(seal(r, "price").why).toBe("lonely"); });
  it("a product or a rule nobody knows stops it first", () => {
    expect(judge({ found: "no", rule: "UNKNOWN" }, ask, around).answer).toBe("UNKNOWN_IDENTITY");
    expect(judge({ found: "yes", rule: "DENY" }, { ...ask, price: rupees(900) }, around).answer).toBe("BLOCKED_RESTRICTION");
    expect(judge({ found: "no", rule: "BANNED" }, ask, around).answer).toBe("BLOCKED_RESTRICTION");
    expect(judge({ found: "yes", rule: "UNKNOWN" }, ask, around).answer).toBe("INSUFFICIENT_EVIDENCE");
    expect(judge({ found: "once", rule: "ALLOW" }, ask, around).answer).toBe("REVIEW_REQUIRED");
  });
  it("an old pack is stopped, one good until this month is not", () => {
    expect(judge(known, { ...ask, expires: "2026-11" }, around).answer).toBe("BLOCKED_RESTRICTION");
    expect(judge(known, { ...ask, expires: "2026-12" }, around).answer).toBe("PASS_CHECKS");
  });
  it("300 g read as 500 g: the dear price shows, with what it costs too much", () => {
    const r = judge(known, { ...ask, packG: 300 }, around);
    expect(r.answer).toBe("PRICE_ALERT"); expect(r.perKg).toBe(rupees(1000)); expect(r.extra).toBe(rupees(120));
  });
  it("5% above the best is the same price; far below it is suspicious; above the MRP is never right", () => {
    expect(judge(known, { ...ask, price: rupees(315) }, around).answer).toBe("PASS_CHECKS");
    expect(judge(known, { ...ask, price: rupees(316) }, around).answer).toBe("PRICE_ALERT");
    expect(judge(known, { ...ask, price: rupees(200) }, around).answer).toBe("REVIEW_REQUIRED");
    const r = judge(known, { ...ask, mrp: rupees(280) }, around); expect(r.answer).toBe("PRICE_ALERT"); expect(seal(r, "price").why).toBe("overMrp");
  });
  it("whole packs may bring a little too much; one pack more than needed is too much", () => {
    expect(judge(known, { ...ask, packs: 2, price: rupees(600) }, around).answer).toBe("PASS_CHECKS");
    expect(judge(known, { ...ask, packs: 3, price: rupees(900) }, around).answer).toBe("REVIEW_REQUIRED");
  });
  it("a full shed or a bill already in the ledger: may be bought already", () => {
    expect(judge(known, ask, { ...around, shortG: 0 }).answer).toBe("POTENTIALLY_DUPLICATE");
    expect(judge(known, ask, { ...around, seen: { what: "Fertiliser", day: "2026-12-04" } }).answer).toBe("POTENTIALLY_DUPLICATE");
    expect(judge(known, ask, { ...around, offers: [], seen: { what: "Fertiliser", day: "2026-12-04" } }).answer).toBe("POTENTIALLY_DUPLICATE"); expect(judge(known, { ...ask, price: null }, { ...around, seen: { what: "Fertiliser", day: "2026-12-04" } }).answer).toBe("POTENTIALLY_DUPLICATE");
    expect(judge(known, ask, { ...around, shortG: null }).answer).toBe("INSUFFICIENT_EVIDENCE");
  });
  it("the assistant's own check has the same guard", () => {
    const doc = SAMPLE_DOCS[0]!;
    for (const price of [null, rupees(0)]) { const r = checkPurchase({ ...doc, price }); expect(r.verdicts).not.toContain("PASS_CHECKS"); expect(r.verdicts).toContain("PRICE_NOT_ASSESSED"); expect(r.perKg).toBeNull(); }
    expect(checkPurchase(doc).verdicts).toContain("PASS_CHECKS");
  });
});

describe("the form behind it", () => {
  it("names every mistake and never reads a blank as zero", () => {
    expect(readForm(form({})).wrong).toEqual({});
    expect(readForm(form({ price: "" })).wrong.price).toBe("price"); expect(readForm(form({ price: " " })).ask.price).toBeNull();
    expect(readForm(form({ price: "0" })).wrong.price).toBe("priceZero"); expect(readForm(form({ price: "0.00" })).ask.price).toBeNull(); expect(readForm(form({ price: "3..00" })).wrong.price).toBe("priceBad");
    expect(readForm(form({ delivery: "" })).wrong.delivery).toBe("delivery"); expect(readForm(form({ delivery: "" })).ask.delivery).toBeNull();
    expect(readForm(form({ size: "" })).wrong.size).toBe("size"); expect(readForm(form({ size: "0" })).wrong.size).toBe("sizeBad"); expect(readForm(form({ packs: "" })).wrong.packs).toBe("packs"); expect(readForm(form({ packs: "0" })).ask.packs).toBeNull();
    expect(readForm(form({ productId: "" })).wrong.product).toBe("product"); expect(readForm(form({ productId: "other", other: " " })).wrong.other).toBe("other");
  });
  it("lets a farmer check before the price is known, and the check then stays open", () => {
    const f = readForm(form({ price: "", delivery: "", noPrice: true })); expect(f.wrong).toEqual({}); expect(judge(known, f.ask, around).answer).toBe("INSUFFICIENT_EVIDENCE");
  });
  it("reads weights exactly", () => { expect(grams("1.5", "kg")).toBe(1500); expect(grams("0.25", "l")).toBe(250); expect(grams("500", "g")).toBe(500); for (const bad of ["", "0", ".5", "1.", "1..5", "0.5"]) expect(grams(bad, "g")).toBeNull(); expect(wholePacks("12")).toBe(12); for (const bad of ["", "0", "1.5", "1000"]) expect(wholePacks(bad)).toBeNull(); });
});

describe("shops, groups and the shed", () => {
  it("counts whole packs and delivery once", () => {
    const small = { packG: 500, price: rupees(300), delivery: rupees(0) }, big = { packG: 1000, price: rupees(550), delivery: rupees(100) };
    expect(cover(small, 700)).toMatchObject({ packs: 2, total: rupees(600), extraG: 300 }); expect(cover(big, 700).total).toBe(rupees(650));
    expect(cover(small, 3000).total).toBe(rupees(1800)); expect(cover(big, 3000).total).toBe(rupees(1750)); // the dearer shop turns cheaper
  });
  it("splits a group's delivery to the paisa and hides totals under five farmers", () => {
    const g = GROUPS[0]!, all = groupNow(g, { joined: true, qtyKg: 90 }, true);
    expect(all).toMatchObject({ mine: 2, farmers: 5, open: true, total: 18, ready: true, cost: 57744 }); // 90 kg in the sample is two bags
    expect(groupNow(g, { joined: true, qtyKg: 3 }, true).mine).toBe(3);
    for (const alone of [groupNow(g, { joined: false, qtyKg: 2 }, true), groupNow(g, { joined: true, qtyKg: 2 }, false), groupNow(GROUPS[1]!, undefined, true)]) expect(alone).toMatchObject({ open: false, total: null, ready: null, share: null, cost: null });
  });
  it("one line is a round weight and a sack never has more than 28", () => { expect(lineOf(1000)).toBe(50); expect(lineOf(135_000)).toBe(5000); for (const n of [40, 700, 9999, 2e6]) expect(n / lineOf(n)).toBeLessThanOrEqual(28); });
});

describe("what a photo may tell the check", () => {
  it("believes a pack only when both readings agree and the list shows paddy", () => {
    expect(packOf(PESTICIDE_SAMPLE, "2026-12-24")).toMatchObject({ found: "once", rule: "ALLOW", mrp: 48000, expires: "2028-03" });
    expect(packOf({ ...PESTICIDE_SAMPLE, compositionConfirmed: true }, "2026-12-24")?.found).toBe("yes");
    expect(packOf({ ...PESTICIDE_SAMPLE, legalStatus: "BANNED" }, "2026-12-24")?.rule).toBe("BANNED");
    expect(packOf({ ...PESTICIDE_SAMPLE, uses: [{ crop: "Cotton", targets: "Aphids" }] }, "2026-12-24")?.rule).toBe("UNKNOWN");
    expect(packOf({ ...PESTICIDE_SAMPLE, legalStatus: "UNKNOWN" }, "2026-12-24")?.rule).toBe("UNKNOWN");
    expect(packOf({ kind: "other" }, "2026-12-24")).toBeNull();
  });
});

describe("how it is said", () => {
  it("weights, shops and sentences", () => {
    const w = (g: number, wet?: boolean) => weight(g, wet).replace("\u00a0", " "); expect(w(700)).toBe("700 g"); expect(w(1500)).toBe("1.5 kg"); expect(w(1000, true)).toBe("1 litre"); expect(w(135_000)).toBe("135 kg");
    expect(tidy("Sample agri store, Kothapalli (synthetic)")).toBe("Agri store, Kothapalli");
    expect(tell("{a} on {day}, {p}", { a: { g: 500 }, day: "2026-12-24", p: { p: 30050 } }).replace("\u00a0", " ")).toBe("500 g on 24 Dec, ₹300.50");
  });
});

describe("slips that wait for a yes", () => {
  it("notes a yes or a no, keeps the history and can be undone", () => {
    const st = () => useDemo.getState().actions["act-input-order"];
    const undo = mark("act-input-order", "APPROVED");
    expect(st()?.state).toBe("APPROVED"); expect(st()?.history.map((h) => h.state)).toEqual(["PREVIEWED", "APPROVED"]); expect(tabOf(st()!.state)).toBe("going");
    mark("act-input-order", "CANCELLED"); expect(st()?.history).toHaveLength(3); expect(tabOf("CANCELLED")).toBe("done");
    undo(); expect(st()).toBeUndefined(); expect(tabOf("PREVIEWED")).toBe("wait"); expect(tabOf("RECONCILIATION_REQUIRED")).toBe("wait");
  });
});
describe("what stays on the phone", () => {
  it("starts clean when the saved copy is broken, and undoes one change", async () => {
    localStorage.setItem("kairos-supply", JSON.stringify({ state: { counts: "nonsense" }, version: 1 })); await useSupply.persist.rehydrate(); expect(useSupply.getState().counts).toEqual({});
    const undo = keep("counts", (o) => ({ ...o, "prd-urea": { haveG: 90_000, needG: 135_000, day: "2026-12-25" } })); expect(useSupply.getState().counts["prd-urea"]?.haveG).toBe(90_000); undo(); expect(useSupply.getState().counts).toEqual({});
  });
});

describe("figures nobody means", () => {
  it("a slip of the finger is named, not judged", () => {
    expect(readForm(form({ size: "999999", unit: "kg", packs: "999" })).wrong.size).toBe("tooMuch");
    expect(readForm(form({ price: "99999999" })).wrong.price).toBe("priceBig"); expect(readForm(form({ delivery: "99999999" })).wrong.delivery).toBe("priceBig"); expect(readForm(form({ mrp: "99999999" })).wrong.mrp).toBe("priceBig");
    expect(readForm(form({ need: "999999999" })).wrong.need).toBe("sizeBad"); expect(readForm(form({ size: "100000", unit: "kg" })).wrong.size).toBeUndefined(); expect(grams("100000", "kg")).toBe(MOST_G);
  });
  it("a powder in litres and a liquid in kilos are not compared", () => {
    expect(readForm(form({ unit: "ml" }), false).wrong.size).toBe("kilos"); expect(readForm(form({ unit: "g" }), true).wrong.size).toBe("litres"); expect(readForm(form({ size: "", unit: "ml" }), false).wrong.size).toBe("size");
    expect(readForm(form({ unit: "ml" })).wrong.size).toBeUndefined(); // nobody knows what it is: a pack read from a photo, or "something else"
  });
});

describe("what is kept", () => {
  it("one line that does not fit never takes the rest with it", () => {
    const own = { id: "own-1", name: "DAP", kind: "sack", wet: false, haveG: 5000, needG: 9000, day: "2026-12-29" }, quote = { id: "q", productId: "own-1", shop: "Sai", packG: 50_000, price: 135_000, delivery: 0, until: null, sealed: true, credit: false, day: "2026-12-29" };
    const back = readSupply({ counts: { "prd-urea": { haveG: 1, needG: 2, day: "2026-12-29" }, bad: { haveG: -1 } }, own: [own, { ...own, haveG: "much" }], quotes: [quote, { ...quote, price: 1e20 }], draft: { productId: 7 }, checks: "none" });
    expect(back.counts).toEqual({ "prd-urea": { haveG: 1, needG: 2, day: "2026-12-29" } }); expect(back.own).toEqual([own]); expect(back.quotes).toEqual([quote]); expect(back.draft).toBeNull(); expect(back.checks).toEqual([]);
    expect(readSupply(null)).toMatchObject({ own: [], pack: null });
  });
  it("a bill's line as long as it can be typed fits into a draft", () => { const f = form({ packs: "1".repeat(80), invoice: "9".repeat(80), price: "3".repeat(80) }); expect(readSupply({ draft: f }).draft).toEqual(f); });
});

describe("a double tap", () => {
  it("makes one slip; the same slip made later is a second one", () => {
    vi.useFakeTimers({ toFake: ["Date"] }); useSupply.setState({ slips: [] });
    const x = { day: "2026-12-29", from: "quote" as const, href: "/app/inputs/quotes", productId: "prd-urea", name: "Urea", wet: false, shop: "Sai", packG: 45_000, packs: 2, goods: 53_300, delivery: 0, until: null, credit: false, terms: "", open: [] };
    const id = makeSlip(x); expect(makeSlip({ ...x })).toBe(id); expect(makeSlip({ ...x, packs: 3 })).not.toBe(id); expect(useSupply.getState().slips).toHaveLength(2);
    vi.advanceTimersByTime(5000); makeSlip({ ...x, packs: 3 }); expect(useSupply.getState().slips).toHaveLength(3); vi.useRealTimers();
  });
});

describe("the farmer's own words", () => {
  const names = { "prd-urea": "Urea", "shelf-potash": "Potash", "shelf-zinc": "Zinc sulphate", "prd-ins-a": "Insecticide A" };
  it("urea written into the shed is the urea on the list; a like-sounding name, a spray or a can is not", () => {
    expect(listed({ name: " urea ", kind: "sack" }, names)).toBe("prd-urea");
    for (const x of [{ name: "Urea plus", kind: "sack" }, { name: "Insecticide A", kind: "pouch" }, { name: "Urea", kind: "can" }] as const) expect(listed(x, names)).toBeUndefined();
  });
});
