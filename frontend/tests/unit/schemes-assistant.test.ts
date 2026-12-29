/** What the assistant may say about schemes: the page's words, never more. */
import { describe, expect, it } from "vitest";
import { schemeFacts } from "@/lib/assistant/server/scheme-facts";
import { PRIVATE } from "@/lib/schemes/facts";
import { SCHEMES } from "@/lib/schemes/engine";
import { en } from "@/lib/i18n/en";

const TODAY = "2026-12-24";
const one = (id: string, known: Record<string, unknown> = {}, today = TODAY) => schemeFacts({ schemeId: id }, known, today).schemes[0] as Record<string, unknown>;
const text = (x: unknown) => JSON.stringify(x);

describe("assistant scheme facts", () => {
  it("finds the scheme a farmer names", () => {
    const pick = (topic: string) => schemeFacts({ topic }, {}, TODAY).schemes.map((s) => s.id);
    expect(pick("pm kisan")).toContain("pm-kisan");
    expect(pick("crop insurance")).toEqual(["crop-insurance"]);
    expect(pick("tenant card")).toEqual(["cultivator-card"]);
    expect(pick("drip")).toEqual(["drip-sprinkler"]);
    expect(pick("old age pension")).toEqual(["pm-kmy"]);
    expect(pick("")).toHaveLength(SCHEMES.length);
    expect(pick("something else entirely")).toHaveLength(SCHEMES.length);
  });

  it("uses the page's result words and never claims more", () => {
    const yes = one("kisan-credit-card", { land_tenure: "TENANT" });
    expect(yes.result).toBe(en.schemes.outcome.meets);
    expect(one("pm-kisan", { land_tenure: "TENANT" }).result).toBe(en.schemes.outcome.no);
    expect(one("pm-kisan").result).toBe(en.schemes.outcome.ask);
    expect(one("annadata-sukhibhava", { land_tenure: "OWNER" }).result).toBe(en.schemes.outcome.ask);
    expect(one("paddy-msp", { land_tenure: "OWNER" }).result).toBe(en.schemes.outcome.info);
    for (const s of SCHEMES) for (const known of [{}, { land_tenure: "OWNER" }, { land_tenure: "TENANT" }]) {
      const { schemes } = schemeFacts({ schemeId: s.id }, known, TODAY);
      expect(text(schemes)).not.toMatch(/you are eligible|likely.eligible|approved for|you will get|guarantee/i);
    }
  });

  it("a no comes with its real reason, also when many schemes are listed at once", () => {
    // seen live on 24 Dec 2026: with no reason given, the model blamed "age or service years" for the pension
    const known = { land_tenure: "OWNER", land_name_since: "INHERITED_LATER", farmer_age_years: "38" };
    const all = schemeFacts({ topic: "" }, known, TODAY);
    const nos = all.schemes.filter((s) => s.result === en.schemes.outcome.no) as { id: string; why?: string[] }[];
    expect(nos.map((s) => s.id)).toContain("pm-kmy");
    for (const s of nos) expect(s.why?.length, s.id).toBeGreaterThan(0);
    expect(text(nos.find((s) => s.id === "pm-kmy"))).toMatch(/after 1 August 2019/);
    expect(all.schemeRules).toMatch(/never guess/);
    expect(text(all).length).toBeLessThan(9000);
  });

  it("asks one plain question, and never a private one", () => {
    expect((one("pm-kisan").stillToAsk as { factKey: string }).factKey).toBe("land_tenure");
    const left = one("pm-kisan", { land_tenure: "OWNER", land_name_since: "BY_FEB_2019", family_already_gets_pmkisan: false });
    expect(left.stillToAsk).toBeNull();
    expect(left.answeredPrivatelyOnThePage).toBe(true);
  });

  it("a private answer arrives only as a marker and is not read as yes or no", () => {
    const r = one("pm-kisan", { land_tenure: "OWNER", land_name_since: "BY_FEB_2019", family_already_gets_pmkisan: false, income_tax: PRIVATE, government_job: PRIVATE });
    expect(r.result).toBe(en.schemes.outcome.ask);
    expect(text(r)).not.toContain(PRIVATE);
  });

  it("says the Rabi insurance day has passed, and stops giving results when the rules are old", () => {
    expect(one("crop-insurance").lastDay).toMatch(/15/);
    const old = one("kisan-credit-card", { land_tenure: "TENANT" }, "2027-05-01");
    expect(old.result).toBe(en.schemes.outcome.recheck);
  });

  it("the crop loan answer changes with the new rules on 1 January 2027", () => {
    expect(text(one("kisan-credit-card", {}, "2026-12-31").gives)).not.toMatch(/₹2 lakh/);
    expect(text(one("kisan-credit-card", {}, "2027-01-01").gives)).toMatch(/₹2 lakh/);
  });

  it("amounts carry a source, and answers stay short enough for the model", () => {
    for (const s of SCHEMES) {
      const r = one(s.id);
      for (const g of r.gives as { text: string; source: string }[]) expect(g.source.length).toBeGreaterThan(5);
      expect(text(r).length, s.id).toBeLessThan(6500);
    }
    expect(text(schemeFacts({}, {}, TODAY)).length).toBeLessThan(5000);
  });
});
