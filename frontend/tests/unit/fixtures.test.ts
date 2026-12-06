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
