import { describe, expect, it } from "vitest";
import { margin, LEDGER_SEED } from "@/lib/demo/money";
import { HARVEST_OPTIONS, netProceeds, priceSeries, forecast } from "@/lib/demo/markets";
import { rupees, paisePerKg, formatMoney, csvCell, divRound, acresToHa, perQuintalToPerKg } from "@/lib/format";

describe("F07 margin reconciles to the master example", () => {
  const m = margin(LEDGER_SEED, "ssn-kharif-2026", "actual");
  it("₹80,000 revenue − ₹45,000 costs = ₹35,000 net", () => {
    expect(m.revenue).toBe(rupees(80000));
    expect(m.costs.inputs).toBe(rupees(20000));
    expect(m.costs.labour).toBe(rupees(10000));
    expect(m.costs.irrigation).toBe(rupees(5000)); // duplicate + reversal cancel exactly
    expect(m.costs.transport).toBe(rupees(6000));
    expect(m.costs.interest).toBe(rupees(4000));
    expect(m.net).toBe(rupees(35000));
  });
  it("loan principal and unreceived subsidy are not income", () => {
    expect(m.revenue).toBe(rupees(80000));
  });
});

describe("F03 delivered unit price", () => {
  it("500 g at ₹300 = ₹600/kg; 1 kg at ₹550 + ₹100 delivery = ₹650/kg", () => {
    expect(paisePerKg(rupees(300), 500)).toBe(rupees(600));
    expect(paisePerKg(rupees(650), 1000)).toBe(rupees(650));
  });
});

describe("format", () => {
  it("Indian grouping, sign and paise", () => {
    expect(formatMoney(rupees(35000))).toBe("₹35,000");
    expect(formatMoney(rupees(1234567.5))).toBe("₹12,34,567.50");
    expect(formatMoney(rupees(-150))).toBe("−₹150");
  });
  it("round-half-up integer division", () => {
    expect(divRound(5, 2)).toBe(3); expect(divRound(-5, 2)).toBe(-3); expect(divRound(4, 3)).toBe(1);
  });
  it("units", () => { expect(acresToHa(1)).toBe(0.405); expect(perQuintalToPerKg(rupees(2500))).toBe(rupees(25)); });
  it("csv formula injection guard", () => { expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)"); expect(csvCell(-500)).toBe("-500"); });
});

describe("F04 harvest options", () => {
  const byId = Object.fromEntries(HARVEST_OPTIONS.map((o) => [o.id, { o, ...netProceeds(o) }]));
  it("option A has the higher gross but the lower net than B", () => {
    expect(byId["ho-a"]!.gross).toBeGreaterThan(byId["ho-b"]!.gross);
    expect(byId["ho-a"]!.net).toBeLessThan(byId["ho-b"]!.net);
  });
  it("blocked options are never feasible", () => {
    expect(HARVEST_OPTIONS.filter((o) => !o.feasible).every((o) => o.blockedReason)).toBe(true);
  });
  it("closures and unreported days are not zero prices", () => {
    const s = priceSeries("mkt-guntur");
    expect(s.some((p) => p.status === "closed")).toBe(true);
    expect(s.filter((p) => p.status !== "reported").every((p) => p.modal === undefined)).toBe(true);
    expect(priceSeries("mkt-bapatla").some((p) => p.status === "not-reported")).toBe(true);
  });
  it("probe", () => {
    const f = forecast("mkt-guntur").points.slice(0, 9).map((p) => `${p.date}:${p.p50 / 100}`);
    const t = forecast("mkt-tenali").points.slice(0, 9).map((p) => `${p.date}:${p.p50 / 100}`);
    console.log("GUNTUR", f.join(" "), "\nTENALI", t.join(" "));
    for (const [id, v] of Object.entries(byId)) console.log(id, v.o.pricePerQ / 100, v.gross / 100, v.net / 100);
  });
});

import { parseRupees } from "@/lib/format";
describe("parseRupees (exact)", () => {
  it("parses without float error", () => {
    expect(parseRupees("1,250.5")).toBe(125050);
    expect(parseRupees("0.1")).toBe(10);
    expect(parseRupees("₹ 35,000")).toBe(3500000);
    expect(parseRupees("12.345")).toBeNull();
    expect(parseRupees("-5")).toBeNull();
    expect(parseRupees("abc")).toBeNull();
  });
});

import { checkPurchase, SAMPLE_DOCS, QUOTES, deliveredPerKg, additionalNeedG, INVENTORY } from "@/lib/demo/inputs";
describe("F03 purchase check", () => {
  const doc = (id: string) => SAMPLE_DOCS.find((x) => x.id === id)!;
  it("500 g at ₹300 = ₹600/kg passes; best comparable valid quote is ₹600/kg (1 kg + ₹100 = ₹650/kg)", () => {
    const r = checkPurchase(doc("doc-ins-500"));
    expect(r.perKg).toBe(60000); expect(r.verdicts).toContain("PASS_CHECKS"); expect(r.verdicts).not.toContain("PRICE_ALERT");
    expect(deliveredPerKg(QUOTES.find((q) => q.id === "qt-2")!)).toBe(65000);
  });
  it("if the smudged weight is really 300 g → ₹1,000/kg price alert", () => {
    const r = checkPurchase({ ...doc("doc-ins-500"), packG: 300 });
    expect(r.perKg).toBe(100000); expect(r.verdicts).toContain("PRICE_ALERT");
  });
  it("unknown identity and denied rule fail closed (no PASS)", () => {
    expect(checkPurchase(doc("doc-unknown")).verdicts).not.toContain("PASS_CHECKS");
    expect(checkPurchase(doc("doc-herb-y")).verdicts).toContain("BLOCKED_RESTRICTION");
    expect(checkPurchase(doc("doc-herb-y")).verdicts).not.toContain("PASS_CHECKS");
  });
  it("duplicate is flagged and not passed", () => {
    const r = checkPurchase(doc("doc-urea-dup"));
    expect(r.verdicts).toContain("POSSIBLE_DUPLICATE"); expect(r.verdicts).not.toContain("PASS_CHECKS");
  });
  it("need = max(0, required − on hand − committed)", () => {
    expect(additionalNeedG(INVENTORY[0]!)).toBe(700); expect(additionalNeedG(INVENTORY[1]!)).toBe(0);
  });
});

import { allocate, evalRule, GROUPS, myGroupCost, ACTIONS } from "@/lib/demo/decide";
describe("F05 allocation (exact paise)", () => {
  it("shares sum exactly to the group invoice", () => {
    const parts = allocate(40000 as never, [2, 3, 4, 4, 5]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(40000);
    expect(parts[0]).toBe(4444);
  });
  it("my urea cost = 2 × ₹266.50 + ₹44.44 = ₹577.44 and matches the committed ledger + action", () => {
    const c = myGroupCost(GROUPS[0]!);
    expect(c.total).toBe(57744);
    expect(ACTIONS.find((a) => a.id === "act-group-allocation")!.terms.total).toBe(57744);
  });
  it("seed group: 10+20+30 ≥ 50; withdrawing 30 leaves 30 < 50", () => {
    const g = GROUPS[1]!;
    expect(g.myQty + g.others.reduce((a, b) => a + b, 0)).toBe(60);
    expect(g.others.reduce((a, b) => a + b, 0)).toBeLessThan(g.minOrder);
  });
});
describe("F11 Kleene rules", () => {
  const A = { op: "EQ", fact: "a", value: true } as const, B = { op: "EQ", fact: "b", value: true } as const;
  it("AND: false dominates, unknown otherwise", () => {
    expect(evalRule({ op: "AND", args: [A, B] }, { a: false })).toBe(false);
    expect(evalRule({ op: "AND", args: [A, B] }, { a: true })).toBeNull();
    expect(evalRule({ op: "AND", args: [A, B] }, { a: true, b: true })).toBe(true);
  });
  it("OR: true dominates; NOT unknown = unknown", () => {
    expect(evalRule({ op: "OR", args: [A, B] }, { b: true })).toBe(true);
    expect(evalRule({ op: "OR", args: [A, B] }, { a: false })).toBeNull();
    expect(evalRule({ op: "NOT", arg: A }, {})).toBeNull();
  });
});
