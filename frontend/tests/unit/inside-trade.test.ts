import { beforeEach, describe, expect, it, vi } from "vitest";

const kept = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });

const { HARVEST_CONTEXT, HARVEST_OPTIONS, netProceeds } = await import("@/lib/demo/markets");
const { LEDGER_SEED } = await import("@/lib/demo/money");
const { useDemo } = await import("@/lib/store");
const sums = await import("@/inside/trade/sums");
const mandi = await import("@/inside/trade/mandi");
const { settle, writeDown, addBill } = await import("@/inside/trade/acts");
const { useTrade, setTrade, resetTrade } = await import("@/inside/trade/store");
import type { LedgerEntry } from "@/lib/demo/types";
import type { Row } from "@/inside/trade/mandi";

const T0 = Date.parse("2026-12-24T06:00:00Z"), ID = sums.newId(T0), TODAY = "2026-12-24", FREE = { due: {}, paid: {} };
const entry = (o: Partial<LedgerEntry>): LedgerEntry => ({ id: ID, seasonId: "ssn-kharif-2026", date: TODAY, kind: "expense", basis: "actual", category: "labour", amount: 100_000, proof: "reported", status: "posted", description: { en: "Weeding (6 people)" }, ...o });

describe("a sale in the farmer's own words", () => {
  it("turns bags into quintals and back without losing weight", () => {
    const s = sums.saleSum(4000, "bag", 185_000, "bag"); // 40 bags at 1,850 a bag
    expect(s.gross).toBe(7_400_000); expect(s.quintal).toBe(3000); expect(s.bags).toBe(4000); expect(s.perQ).toBe(246_667); expect(s.perBag).toBe(185_000);
  });
  it("gives the same money whichever unit the price was said in", () => {
    expect(sums.saleSum(3000, "q", 200_000, "q").gross).toBe(6_000_000);
    expect(sums.saleSum(4000, "bag", 200_000, "q").gross).toBe(6_000_000); // 40 bags are 30 quintal
    expect(sums.saleSum(3000, "q", 150_000, "bag").gross).toBe(6_000_000); // 2,000 a quintal is 1,500 a bag
    expect(sums.saleSum(3000, "q", 6_000_000, "all").perQ).toBe(200_000);
  });
  it("reads a weight only when it is one", () => { expect(sums.hundredths("12.5")).toBe(1250); expect(sums.hundredths("1,200")).toBe(120_000); expect(sums.hundredths("0.05")).toBe(5); for (const x of ["", "abc", "1.234", "-3", "1.2.3"]) expect(sums.hundredths(x)).toBeNull(); });
  it("says an amount the way a cheque does", () => { expect(sums.inWords(1250)).toBe("one thousand two hundred fifty"); expect(sums.inWords(125_000)).toBe("one lakh twenty five thousand"); expect(sums.inWords(10_000_001)).toBe("one crore one"); expect(sums.inWords(19)).toBe("nineteen"); });
});

describe("money drawn in lines", () => {
  it("never loses or invents a line to rounding", () => {
    const blocks = [20_400, 10_300, 6_200, 5_400, 4_700, 33_000].map((value, i) => ({ id: String(i), value }));
    expect(sums.countLines(blocks, 1000).reduce((a, n) => a + n, 0)).toBe(80);
    expect(sums.countLines([{ id: "a", value: 0.333 }, { id: "b", value: 0.333 }, { id: "c", value: 0.334 }], 0.01).reduce((a, n) => a + n, 0)).toBe(100);
  });
  it("shows from where on no sale has paid the costs back", () => {
    const parts = [{ id: "a", value: 100, sure: 100 }, { id: "b", value: 50, sure: 50 }];
    expect(sums.paidBack(parts, 120)).toEqual([{ id: "a", value: 100, sure: 100, look: "gone" }, { id: "b", value: 20, sure: 50, look: "gone" }, { id: "b", value: 30, sure: 50, look: "short" }]);
    expect(sums.paidBack(parts, 0).every((p) => p.look === "gone")).toBe(true);
    expect(sums.paidBack(parts, 500).every((p) => p.look === "gone")).toBe(true);
  });
  it("picks a round worth for a line", () => { expect(sums.lineWorth(8_977)).toBe(200); expect(sums.lineWorth(80_000)).toBe(1000); expect(sums.lineWorth(1_73_100)).toBe(1000); expect(sums.lineWorth(9_00_000)).toBe(5000); expect(sums.lineWorth(4_00_00_000)).toBe(2_00_000); for (const n of [2_00_00_001, 9_99_99_999, 1_00_00_00_000]) expect(n / sums.lineWorth(n)).toBeLessThanOrEqual(200); });
});

describe("cash in hand", () => {
  it("starts from the sample count and moves with what is paid from then on", () => {
    expect(sums.cashInHand([], FREE, null, 1_850_000, TODAY)).toBe(1_850_000);
    expect(sums.cashInHand([entry({})], FREE, null, 1_850_000, TODAY)).toBe(1_750_000);
    expect(sums.cashInHand([entry({ kind: "sale", amount: 500_000 })], FREE, null, 1_850_000, TODAY)).toBe(2_350_000);
  });
  it("leaves out an old bill, a bill on credit, a plan and a mistake", () => {
    for (const e of [entry({ date: "2026-10-01" }), entry({ basis: "planned" }), entry({ status: "reversed" })]) expect(sums.cashInHand([e], FREE, null, 1_850_000, TODAY)).toBe(1_850_000);
    expect(sums.cashInHand([entry({})], { due: { [ID]: "2027-01-20" }, paid: {} }, null, 1_850_000, TODAY)).toBe(1_850_000);
  });
  it("moves on the day a debt is settled, not the day it was made", () => {
    const old = entry({ date: "2026-11-01" });
    expect(sums.cashInHand([old], { due: {}, paid: { [ID]: T0 + 3_600_000 } }, null, 1_850_000, TODAY)).toBe(1_750_000);
  });
  it("takes a new count as it is and only adds what comes after", () => {
    const count = { paise: 6_200_000, at: T0 + 60_000 };
    expect(sums.cashInHand([entry({})], FREE, count, 1_850_000, TODAY)).toBe(6_200_000); // written before the count
    expect(sums.cashInHand([entry({ id: sums.newId(T0 + 120_000) })], FREE, count, 1_850_000, TODAY)).toBe(6_100_000);
  });
});

describe("the days ahead", () => {
  const sale = entry({ id: "led-p3", kind: "sale", basis: "planned", date: "2027-01-02", amount: 9_310_000 }), loan = entry({ id: "led-l2", kind: "loan-repayment", basis: "committed", date: "2027-02-02", amount: 5_000_000 }), help = entry({ id: "led-sub", kind: "subsidy", basis: "planned", date: "2027-01-07", amount: 300_000 });
  it("counts promises and plans, never help that was only applied for", () => { expect(sums.moneyAhead([sale, loan, help], FREE, TODAY).map((m) => m.id)).toEqual(["led-p3", "led-l2"]); });
  it("counts a buyer who is already late only when he pays, and a bill that is late at once", () => {
    const buyer = entry({ kind: "sale" }), bill = entry({ id: sums.newId(T0 + 1) }), due = { [ID]: "2026-12-10", [bill.id]: "2026-12-10" };
    expect(sums.moneyAhead([buyer, bill], { due, paid: {} }, TODAY).map((m) => [m.id, m.day, m.paise])).toEqual([[bill.id, TODAY, -100_000]]);
  });
  it("takes off what the buyer cut", () => {
    const main = entry({ kind: "sale", amount: 7_400_000 }), cut = entry({ id: sums.cutOf(ID), amount: 90_000 }), due = { [ID]: "2027-01-23", [cut.id]: "2027-01-23" };
    expect(sums.moneyAhead([main, cut], { due, paid: {} }, TODAY)).toMatchObject([{ paise: 7_310_000 }]);
  });
  it("finds how late the buyer may be", () => {
    const moves = sums.moneyAhead([sale, loan], FREE, TODAY);
    expect(sums.mostLate(1_850_000, moves, "led-p3", 60)).toBe(30); // on the 31st day the loan is due first
    expect(sums.mostLate(6_000_000, moves, "led-p3", 60)).toBe(60);
    expect(sums.mostLate(-1, moves, "led-p3", 60)).toBeNull();
  });
  it("draws the dip inside a day", () => { expect(sums.dayLine(TODAY, 10, [{ day: "2027-01-01", left: -5 }, { day: "2027-01-01", left: 20 }])).toEqual([{ day: TODAY, left: 10 }, { day: "2027-01-01", left: -5 }, { day: "2027-01-01", left: 20 }]); });
});

describe("the ways to sell", () => {
  it("gives exactly today's sums when nothing is changed", () => {
    for (const o of HARVEST_OPTIONS) {
      const n = netProceeds(o), mine = sums.countWay(HARVEST_CONTEXT.expectedQ * 100, { price: o.pricePerQ, transport: o.transport, drying: o.drying, storage: o.storage, grade: -o.gradeAdj, fees: o.fees ? 1 : 0, loss: o.lossPct });
      expect([mine.gross, mine.costs, mine.kept]).toEqual([n.gross, n.costs, n.net]);
    }
  });
  it("finds the price at which waiting breaks even", () => {
    const w = { price: 251_000, transport: 380_000, drying: 90_000, storage: 280_000, grade: 0, fees: 1, loss: 3 }, goal = 8_721_400, need = sums.priceFor(goal, 3800, w)!;
    expect(sums.countWay(3800, { ...w, price: need }).kept).toBeGreaterThanOrEqual(goal);
    expect(sums.countWay(3800, { ...w, price: need - 100 }).kept).toBeLessThan(goal);
  });
  it("counts no bags as kept when the costs are more than the sale", () => { expect(sums.countWay(100, { price: 200_000, transport: 900_000, drying: 0, storage: 0, grade: 0, fees: 0, loss: 0 }).keptBags).toBe(0); });
  it("counts a saving only with the same thing and a bill", () => { expect(sums.savingState({ same: true, bill: true })).toBe("counted"); expect(sums.savingState({ same: true, bill: false })).toBe("noBill"); expect(sums.savingState({ same: false, bill: true })).toBe("notSame"); });
});

describe("the book", () => {
  const all = { show: "all" as const, q: "", from: "2026-01-01", to: "2027-01-01" };
  it("keeps a mistake as one struck line and out of the totals", () => {
    const rows = sums.pickRows(LEDGER_SEED, {}, all);
    expect(rows.some((e) => e.id === "led-e8d")).toBe(true); expect(rows.some((e) => e.id === "led-e8r")).toBe(false);
    expect(sums.inAndOut(rows.filter((e) => e.seasonId === "ssn-kharif-2026" && (e.kind === "sale" || e.kind === "expense")))).toEqual({ in: 8_000_000, out: 4_500_000, open: 0 });
  });
  it("finds by word, name and amount", () => {
    expect(sums.pickRows(LEDGER_SEED, {}, { ...all, q: "diesel" }).length).toBe(2);
    expect(sums.pickRows(LEDGER_SEED, {}, { ...all, q: "₹30,000" }).map((e) => e.id)).toEqual(["led-s2"]);
    expect(sums.pickRows(LEDGER_SEED, {}, { ...all, q: "trader a" }).map((e) => e.id)).toEqual(["led-s1"]);
  });
  it("keeps plans apart from what happened", () => { expect(sums.pickRows(LEDGER_SEED, {}, { ...all, show: "plan" }).every((e) => e.basis !== "actual")).toBe(true); expect(sums.pickRows(LEDGER_SEED, {}, all).every((e) => e.basis === "actual")).toBe(true); });
});

describe("what is saved, and its way back", () => {
  beforeEach(() => { useDemo.getState().reset(); resetTrade(); });
  const ids = () => useDemo.getState().ledger.map((e) => e.id);
  it("writes a sale with its cut and its day, replaces the plan, and undoes all of it", async () => {
    const before = ids().sort();
    const back = await writeDown([entry({ kind: "sale", category: "sale" }), entry({ id: sums.cutOf(ID), amount: 5000 })], { due: "2027-01-20", plan: "led-p3" });
    expect(ids()).toContain(ID); expect(ids()).toContain(sums.cutOf(ID)); expect(ids()).not.toContain("led-p3"); expect(Object.keys(useTrade.getState().due)).toHaveLength(2);
    back();
    expect(ids().sort()).toEqual(before); expect(useTrade.getState().due).toEqual({});
  });
  it("does not write the same entry twice when the button is pressed twice", async () => { await writeDown([entry({})], {}); await writeDown([entry({})], {}); expect(ids().filter((x) => x === ID)).toHaveLength(1); });
  it("settles a sale together with its cut", () => {
    setTrade({ due: { [ID]: "2027-01-20", [sums.cutOf(ID)]: "2027-01-20" } });
    const back = settle(ID);
    expect(useTrade.getState().due).toEqual({}); expect(Object.keys(useTrade.getState().paid)).toHaveLength(2);
    back();
    expect(Object.keys(useTrade.getState().due)).toHaveLength(2); expect(useTrade.getState().paid).toEqual({});
  });
  it("keeps the farmer's figures after a reload, and drops what does not fit", async () => {
    setTrade({ bags: 80, costs: { tenali: { transport: 250_000 } }, unit: "q" });
    const text = kept.get("kairos-trade")!;
    resetTrade(); kept.set("kairos-trade", text); await useTrade.persist.rehydrate();
    expect(useTrade.getState()).toMatchObject({ bags: 80, unit: "q", costs: { tenali: { transport: 250_000 } } });
    resetTrade(); kept.set("kairos-trade", JSON.stringify({ state: { bags: "many", due: 3 }, version: 1 })); await useTrade.persist.rehydrate();
    expect(useTrade.getState()).toMatchObject({ bags: null, due: {}, unit: "bag" });
  });
  it("does not mark a bill as there when the photo could not be kept", async () => {
    await expect(addBill("led-s2", new Blob(["x"], { type: "application/pdf" }))).rejects.toBeTruthy(); // this test has no place to keep photos
    expect(useDemo.getState().ledger.find((e) => e.id === "led-s2")!.proof).toBe("reported");
  });
});

describe("the government's mandi report", () => {
  const row = (o: Partial<Row>): Row => ({ district: "Bapatla", market: "Bapatla APMC", id: "IN-AP.mkt.bapatla-apmc", crop: "paddy-common", variety: "paddy-common.mtu-1010", grade: "faq", min: "2400", modal: "2450.0", max: "2500", reportedDay: "2026-12-24", ...o });
  const near = { place: "near", crop: "paddy", variety: "", grade: "" };
  it("gives one line a mandi: the newest day, then the best price", () => {
    const got = mandi.mandisFrom([row({ modal: "2900", max: "3000", reportedDay: "2026-12-22" }), row({}), row({ modal: "2600", max: "2600" })], "2026-12-24");
    expect(got).toHaveLength(1); expect(got[0]).toMatchObject({ now: 2600, day: "2026-12-24", of: 3, name: "Bapatla" });
  });
  it("leaves out rows without a clean price and never lets the lowest stand above the usual price", () => { expect(mandi.mandisFrom([row({ modal: "0" })], "2026-12-24")).toEqual([]); expect(mandi.mandisFrom([row({ min: "2500", modal: "2450", max: null })], "2026-12-24")[0]).toMatchObject({ low: 2450, now: 2450, high: 2450 }); });
  it("understands the assistant's words and the report's own", () => {
    for (const variety of ["mtu 1010", "MTU-1010", "paddy-common.mtu-1010"]) expect(mandi.wanted(row({}), { ...near, variety })).toBe(true);
    expect(mandi.wanted(row({}), { ...near, variety: "BPT" })).toBe(false); expect(mandi.wanted(row({ variety: "paddy-common.b-p-t" }), { ...near, variety: "BPT" })).toBe(true);
    expect(mandi.wanted(row({ district: "Kurnool" }), near)).toBe(false); expect(mandi.wanted(row({ district: "Kurnool" }), { ...near, place: "all" })).toBe(true);
    expect(mandi.wanted(row({ district: "Anakapalli" }), { ...near, place: "Anakapally" })).toBe(true); expect(mandi.wanted(row({ crop: "maize", variety: null }), near)).toBe(false); expect(mandi.wanted(row({ crop: "dry-chillies", variety: null }), { ...near, crop: "Dry chilli" })).toBe(true);
  });
  it("does not let a price for a kilo lead or stretch the field", () => {
    const all = mandi.mandisFrom([2400, 2450, 2500, 24].map((v, i) => row({ id: `m${i}`, min: String(v), modal: String(v), max: String(v) })), "2026-12-24"), { good, odd } = mandi.splitOdd(all);
    expect(good).toHaveLength(3); expect(odd.map((m) => m.now)).toEqual([24]);
  });
  it("says names the way people do", () => { expect(mandi.nameOf("paddy-common.mtu-1010", "paddy-common")).toBe("MTU 1010"); expect(mandi.nameOf("paddy-common.paddy", "paddy-common")).toBeNull(); expect(mandi.nameOf("non-faq")).toBe("Below FAQ"); expect(mandi.nameOf(null)).toBeNull(); expect(mandi.middle([3, 1, 2])).toBe(2); expect(mandi.middle([])).toBeNull(); });
});

describe("typed slips and odd weights", () => {
  it("never writes minus nothing", async () => { const { rupee } = await import("@/inside/words"); expect([rupee(-0.01), rupee(0), rupee(-0.6), rupee(-1234.5)]).toEqual(["₹0", "₹0", "−₹1", "−₹1,234"]); });
  it("knows when a sale is too much to be summed exactly, and sums everything below it", () => {
    expect(sums.fits(99_999_999, 99_999_999_900, "bag")).toBe(false); expect(sums.fits(300_000, 1_000_000, "q")).toBe(true);
    expect(sums.fits(99_999_999, 99_999_999_900, "all")).toBe(true); expect(sums.saleSum(99_999_999, "bag", 99_999_999_900, "all").gross).toBe(99_999_999_900);
    expect(() => sums.saleSum(300_000, "bag", 1_000_000, "q")).not.toThrow();
  });
  it("keeps half a bag as half a bag", () => {
    const q = sums.quintals(4550, "bag"); // 45.5 bags
    expect(q).toBe(34.125); expect(Math.round((q * 400) / 3 * 100) / 100).toBe(45.5 * 100);
    expect(sums.asTyped(q)).toEqual({ qty: "45.5", unit: "bag" }); expect(sums.asTyped(20)).toEqual({ qty: "20", unit: "q" }); expect(sums.asTyped(sums.quintals(1234, "q"))).toEqual({ qty: "12.34", unit: "q" });
  });
  it("says a difference as the difference of the two figures on the page", () => {
    const bag = (v: number) => v * 0.75;
    expect(mandi.gapOf(2475, 2441, bag)).toBe(25); // 1,856 against 1,831
    expect(mandi.gapOf(2441, 2441, bag)).toBe(0); expect(mandi.gapOf(2400, 2441, (v) => v)).toBe(-41);
  });
});

describe("what is near a farm", () => {
  it("is the district of its fields and those beside it", () => {
    expect(mandi.around(["Srikakulam"])!.sort()).toEqual(["Parvathipuram Manyam", "Srikakulam", "Vizianagaram"]);
    expect(mandi.around(["Anantapur"])).toContain("Ananthapuramu"); expect(mandi.around(["Srikakulam"])).not.toContain("Guntur");
  });
  it("is unknown while no field has said where it lies", () => { expect(mandi.around([])).toBeNull(); expect(mandi.around([null, undefined, "Chennai"])).toBeNull(); });
});

describe("the book after a slip", () => {
  beforeEach(() => { useDemo.getState().reset(); resetTrade(); });
  it("keeps an own plan ahead when its day has passed, and drops a sample one", () => {
    const old = { basis: "planned" as const, date: "2026-12-20", amount: 500_000 };
    expect(sums.moneyAhead([entry({ ...old, id: "plan-sale", kind: "sale" }), entry({ ...old, id: "led-p3", kind: "sale" })], FREE, TODAY).map((m) => [m.id, m.day])).toEqual([["plan-sale", TODAY]]);
  });
  it("says how much of what is shown has not been paid", () => {
    const rows = [entry({ kind: "sale", amount: 7_400_000 }), entry({ id: sums.cutOf(ID), amount: 90_000 }), entry({ id: "x", amount: 10_000 })];
    expect(sums.inAndOut(rows, { [ID]: "2027-01-20", [sums.cutOf(ID)]: "2027-01-20" })).toEqual({ in: 7_400_000, out: 100_000, open: 7_310_000 });
  });
  it("counts help that was only applied for nowhere", () => { expect(sums.inAndOut(LEDGER_SEED.filter((e) => e.basis !== "actual")).in).toBe(9_310_000); });
  it("opens an own farm on the season last written in, so a cost the assistant noted is seen", () => {
    const rows = [entry({ seasonId: "ssn-kharif-2026", date: "2026-11-02" }), entry({ id: "b", seasonId: "ssn-rabi-2026", date: "2026-12-28" }), entry({ id: "c", seasonId: "ssn-kharif-2026", date: "2027-01-05", basis: "planned" })];
    expect(sums.lastSeason(rows, true)).toBe("ssn-rabi-2026"); expect(sums.lastSeason(rows, false)).toBeUndefined(); expect(sums.lastSeason([], true)).toBeUndefined();
  });
  it("does not lose the whole book to its two thousand and first entry", async () => {
    const state = { ...JSON.parse(kept.get("kairos-demo")!).state, farmId: "farm-empty", ledger: Array.from({ length: 2001 }, (_, i) => entry({ id: `led-own-${i}` })) };
    kept.set("kairos-demo", JSON.stringify({ state, version: 4 })); await useDemo.persist.rehydrate();
    expect(useDemo.getState().farmId).toBe("farm-empty"); expect(useDemo.getState().ledger).toHaveLength(2001);
  });
  it("does not lose the whole book to one damaged entry", async () => {
    const state = { ...JSON.parse(kept.get("kairos-demo")!).state, farmId: "farm-empty", ledger: [entry({ amount: 110.00000000000001 }), { id: "broken", amount: "many" }, entry({ id: "led-own-b" })] };
    kept.set("kairos-demo", JSON.stringify({ state, version: 4 })); await useDemo.persist.rehydrate();
    expect(useDemo.getState().farmId).toBe("farm-empty"); expect(useDemo.getState().ledger.map((e) => [e.id, e.amount])).toEqual([[ID, 110], ["led-own-b", 100_000]]);
  });
});
