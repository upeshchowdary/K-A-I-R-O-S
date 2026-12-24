/** F11: the scheme rules as data. Sources, dates, boundaries, exclusions, and real AP farmers. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import raw from "@/data/schemes/schemes.json";
import rawSources from "@/data/schemes/sources.json";
import { todayIST } from "@/lib/data/grow";
import {
  activeVersion, citesOf, contributionFor, evalRule, evaluate, evaluateAll, factsIn, justClosed, questionQueue, ratesFor, readOn, recheckOn,
  schemeById, SCHEMES, SOURCES, usualDays, type Outcome,
} from "@/lib/schemes/engine";
import { acresToHectares, applies, cleanAnswers, factsFrom, parseAnswer, PRIVATE, QUESTIONS, shareable } from "@/lib/schemes/facts";
import { GAZETTE_COPY, isOfficial } from "@/lib/schemes/links";
import type { Answers, Rule } from "@/lib/schemes/types";

const TODAY = "2026-12-24";
const text = z.strictObject({ en: z.string().min(3) });
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cite = z.strictObject({ source: z.string(), quote: z.string().min(8), page: z.number().int().positive().optional(), where: z.string().optional() });
const rule: z.ZodType<Rule> = z.lazy(() => z.union([
  z.strictObject({ op: z.enum(["AND", "OR"]), args: z.array(rule).min(2) }),
  z.strictObject({ op: z.literal("NOT"), arg: rule }),
  z.strictObject({ op: z.literal("EQ"), fact: z.string(), value: z.union([z.string(), z.number(), z.boolean()]) }),
  z.strictObject({ op: z.literal("IN"), fact: z.string(), values: z.array(z.union([z.string(), z.number(), z.boolean()])).min(1) }),
  z.strictObject({ op: z.enum(["LTE", "GTE"]), fact: z.string(), value: z.number(), unit: z.enum(["ha", "years"]) }),
])) as z.ZodType<Rule>;
const line = z.strictObject({ text, cites: z.array(cite), ended: iso.optional() });
const clause = z.strictObject({ id: z.string(), kind: z.enum(["must", "exclusion"]), text, onlyFor: z.array(z.enum(["OWNER", "TENANT", "MIXED", "FAMILY", "OWN_LET", "NONE"])).min(1).optional(), rule, open: z.strictObject({ when: rule, text }).optional(), cites: z.array(cite).min(1), no: text, fix: text.optional(), reading: text.optional() });
const scheme = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/), mode: z.enum(["checked", "info"]), kind: z.enum(["cash", "loan", "insurance", "equipment", "pension", "papers", "selling"]),
  name: z.string(), title: text, summary: text, runBy: text, gives: z.array(line), rates: z.array(line.extend({ when: rule })).optional(),
  versions: z.array(z.strictObject({ id: z.string(), from: iso, to: iso.nullable(), clauses: z.array(clause).min(1), gives: z.array(line).optional() })),
  why: text.optional(), caution: text.optional(), cautionCite: cite.optional(),
  people: z.array(line.extend({ who: z.string() })), papers: z.array(line), apply: z.array(line).min(1),
  helpline: z.strictObject({ number: z.string(), text, cites: z.array(cite).min(1) }).optional(),
  links: z.array(z.strictObject({ label: text, url: z.string() })), days: z.array(z.strictObject({ season: text, monthDay: z.string().regex(/^\d{2}-\d{2}$/) })), daysCite: cite.optional(),
  unread: z.array(text), unreadCites: z.array(cite).optional(),
  contributionByAge: z.strictObject({ from: z.number(), rupees: z.array(z.number().int().positive()), cite }).optional(),
});
const source = z.strictObject({ title: z.string(), publisher: z.string(), date: z.string().nullable(), kind: z.string(), copy: z.string().optional(), url: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/), readOn: iso });

const checked = SCHEMES.filter((s) => s.mode === "checked");
const outcome = (id: string, a: Answers, today = TODAY, sample?: { acres: number }): Outcome => evaluate(schemeById(id)!, a, today, sample).outcome;
const noFamilyCase: Answers = { income_tax: "none", government_job: "none", high_post: "none", professional: "none", institution: "none", nri: "none", family_pension_10000: false };

/** one farmer per scheme who meets every rule we read */
const FITS: Record<string, Answers> = {
  "pm-kisan": { land_tenure: "OWNER", land_name_since: "BY_FEB_2019", family_already_gets_pmkisan: false, ...noFamilyCase },
  "pm-kmy": { land_tenure: "OWNER", land_name_since: "BY_FEB_2019", own_land_acres: "2.5", farmer_age_years: "30", in_other_pension_scheme: false, ...noFamilyCase },
  "crop-insurance": { land_tenure: "TENANT", has_land_or_lease_paper: true, crop_on_insurance_list: true },
  "kisan-credit-card": { land_tenure: "TENANT" },
  "cultivator-card": { land_tenure: "TENANT", land_owner_agrees: true, rented_land_is_government_or_assigned: false, land_in_scheduled_area: false },
  "drip-sprinkler": { land_tenure: "OWNER", drip_help_same_land_7_years: false },
  "natural-farming": { land_tenure: "OWNER", natural_farming_group_in_village: true, ready_for_natural_farming: true },
  "accident-insurance": { farmer_age_years: "45", has_bank_or_post_account: true },
  "annadata-sukhibhava": { land_tenure: "OWNER", own_land_acres: "2", own_land_not_farmed: false, family_already_gets_annadata: false, adult_child_left_out: false, family_group_d_20000: false, ...noFamilyCase },
};
const ANNADATA_TENANT: Answers = { ...FITS["annadata-sukhibhava"], land_tenure: "TENANT", own_land_acres: undefined, own_land_not_farmed: undefined, crop_booked_epanta: true, has_tenant_card: true, rents_enough_land: true, rented_from_family: false, tenant_family_owns_land: false, land_in_scheduled_area: false };

describe("scheme data", () => {
  it("matches the schema, with unique ids", () => {
    const parsed = z.strictObject({ schemes: z.array(scheme) }).safeParse(raw);
    expect(parsed.error?.issues ?? []).toEqual([]);
    const src = z.strictObject({ sources: z.record(z.string(), source) }).safeParse(rawSources);
    expect(src.error?.issues ?? []).toEqual([]);
    expect(new Set(SCHEMES.map((s) => s.id)).size).toBe(SCHEMES.length);
    for (const s of SCHEMES) for (const v of s.versions) expect(new Set(v.clauses.map((c) => c.id)).size).toBe(v.clauses.length);
  });

  it("every quote is short and points to a text we read, on an official domain", () => {
    const used = new Set<string>();
    for (const s of SCHEMES) for (const v of [undefined, ...s.versions]) for (const c of citesOf(s, v)) {
      expect(SOURCES[c.source], `${s.id}: ${c.source}`).toBeDefined();
      expect(c.quote.split(/\s+/).length, c.quote).toBeLessThan(25);
      used.add(c.source);
    }
    for (const s of SCHEMES) if (s.contributionByAge) used.add(s.contributionByAge.cite.source);
    for (const [id, s] of Object.entries(SOURCES)) {
      expect(isOfficial(s.url), s.url).toBe(true);
      expect(used.has(id), `unused source ${id}`).toBe(true);
      // a text read from another office's copy, or from outside government, must say so
      if (/hp\.gov\.in|maharashtra\.gov\.in|nhb\.gov\.in/.test(s.url) || s.url === GAZETTE_COPY) expect(s.copy, id).toBeTruthy();
    }
    for (const s of SCHEMES) for (const l of s.links) expect(isOfficial(l.url), l.url).toBe(true);
  });

  it("refuses look-alike and unsafe links", () => {
    for (const u of ["https://pmkisan.gov.in.example.com/", "http://pmkisan.gov.in/", "https://pmkisan-gov.in/", "https://user@pmkisan.gov.in/", "javascript:alert(1)", "https://faolex.fao.org/other.pdf", "https://x.com/ap_agriculture", "nonsense"]) expect(isOfficial(u), u).toBe(false);
    expect(isOfficial("https://pmkisan.gov.in/")).toBe(true);
  });

  it("rules use only known facts, and every fact can be asked", () => {
    const askable = new Set(QUESTIONS.flatMap((q) => q.facts));
    const used = new Set<string>();
    for (const s of SCHEMES) for (const r of [...s.versions.flatMap((v) => v.clauses.flatMap((c) => [c.rule, ...(c.open ? [c.open.when] : [])])), ...(s.rates ?? []).map((x) => x.when)]) for (const f of factsIn(r)) { expect(askable.has(f), f).toBe(true); used.add(f); }
    for (const q of QUESTIONS) expect(q.facts.some((f) => used.has(f)), `question ${q.id} decides nothing`).toBe(true);
  });

  it("no expired rules shown as current, and no gap or overlap between versions", () => {
    for (const s of checked) {
      expect(activeVersion(s, TODAY), s.id).toBeDefined();
      s.versions.forEach((v, i) => {
        const after = s.versions[i + 1];
        if (!after) return expect(v.to).toBeNull();
        expect(new Date(Date.parse(v.to!) + 86400000).toISOString().slice(0, 10)).toBe(after.from);
      });
    }
    // a benefit whose own text has ended is marked, never listed as if it still held
    const ended = SCHEMES.flatMap((s) => s.gives).filter((g) => g.cites.some((c) => c.source === "rbi-miss-2025-26"));
    expect(ended.length).toBeGreaterThan(0);
    for (const g of ended) expect(g.ended).toBe("2026-03-31");
  });

  it("plain words: no promise, no claim of review, no long dash, no request for numbers", () => {
    const all = JSON.stringify([SCHEMES.map((s) => ({ ...s, name: "", gives: s.gives.map((g) => g.text), versions: s.versions.map((v) => v.clauses.map((c) => [c.text, c.no, c.fix, c.reading, c.open?.text])), people: s.people.map((p) => p.text), papers: s.papers.map((p) => p.text), apply: s.apply.map((p) => p.text), unreadCites: [], daysCite: 0, cautionCite: 0, contributionByAge: 0, rates: s.rates?.map((r) => r.text) })), QUESTIONS]);
    expect(all).not.toMatch(/—|\bverified\b|approved by an expert|guarantee|you are eligible|you will get/i);
    expect(all).not.toMatch(/(type|enter|give us|tell us) your (aadhaar|account)/i);
    expect(all).not.toMatch(/sch-demo/);
  });

  it("evidence on this laptop still matches (skipped where the texts are not kept)", () => {
    let man: Record<string, { sha256: string }> | null = null;
    try { man = JSON.parse(readFileSync("../artifacts/schemes/manifest.json", "utf8")); } catch { /* evidence is git-ignored */ }
    if (man) for (const [id, s] of Object.entries(SOURCES)) expect(man[id]?.sha256, id).toBe(s.sha256);
  });
});

describe("three-valued logic", () => {
  const T: Rule = { op: "EQ", fact: "t", value: true }, F: Rule = { op: "EQ", fact: "f", value: true }, U: Rule = { op: "EQ", fact: "u", value: true };
  const f = { t: true, f: false };
  it("follows the Kleene tables", () => {
    const and = (a: Rule, b: Rule) => evalRule({ op: "AND", args: [a, b] }, f), or = (a: Rule, b: Rule) => evalRule({ op: "OR", args: [a, b] }, f);
    expect([and(T, T), and(T, U), and(U, U), and(F, U), and(T, F)]).toEqual([true, null, null, false, false]);
    expect([or(F, F), or(F, U), or(U, U), or(T, U), or(T, F)]).toEqual([false, null, null, true, true]);
    expect([T, F, U].map((x) => evalRule({ op: "NOT", arg: x }, f))).toEqual([false, true, null]);
  });
  it("refuses an operator it does not know", () => {
    expect(() => evalRule({ op: "REGEX", fact: "t" } as unknown as Rule, f)).toThrow(/Unsupported/);
  });
  it("a number that is not a number is unknown", () => {
    expect(evalRule({ op: "LTE", fact: "x", value: 2, unit: "ha" }, { x: Number.NaN })).toBeNull();
    expect(evalRule({ op: "LTE", fact: "x", value: 2, unit: "ha" }, { x: "2" })).toBeNull();
  });
});

describe("boundaries, scheme by scheme", () => {
  it("each checked scheme: fits, and with nothing answered asks", () => {
    expect(Object.keys(FITS).sort()).toEqual(checked.map((s) => s.id).sort());
    for (const s of checked) {
      expect(outcome(s.id, FITS[s.id]!), s.id).toBe("meets");
      expect(outcome(s.id, {}), s.id).toBe("ask");
    }
  });

  it("each checked scheme: take away any one answer it needs and the yes goes", () => {
    for (const s of checked) for (const k of Object.keys(FITS[s.id]!)) {
      const without = outcome(s.id, { ...FITS[s.id]!, [k]: undefined });
      // an answer the scheme does not use (NRI for the pension) changes nothing; any other makes it unknown
      const used = s.versions.some((v) => v.clauses.some((c) => factsIn(c.rule).some((x) => QUESTIONS.find((q) => (q.items?.some((i) => i.id === k) ?? false) || q.id === k)?.facts.includes(x))));
      if (without === "meets") expect(["nri", "family_pension_10000"].includes(k) || !used, `${s.id} without ${k}`).toBe(true);
      else expect(without, `${s.id} without ${k}`).toBe("ask");
    }
  });

  it("every exclusion: yes means no, no means fine, unknown stays unknown", () => {
    const flip: Record<string, [string, string | boolean]> = {
      tax: ["income_tax", "self"], govjob: ["government_job", "self"], post: ["high_post", "self"], prof: ["professional", "self"], inst: ["institution", "yes"],
      pension: ["family_pension_10000", true], nri: ["nri", "yes"], "one-per-family": ["family_already_gets_pmkisan", true], "other-pension": ["in_other_pension_scheme", true],
      "private-land": ["rented_land_is_government_or_assigned", true], "seven-years": ["drip_help_same_land_7_years", true],
      "annadata-once": ["family_already_gets_annadata", true], "class-four": ["family_group_d_20000", true], "adult-child": ["adult_child_left_out", true], "still-farmed": ["own_land_not_farmed", true],
    };
    let n = 0;
    for (const s of checked) for (const c of s.versions[0]!.clauses.filter((x) => x.kind === "exclusion")) {
      const [key, bad] = flip[c.id]!;
      const base = FITS[s.id]!;
      const at = (v: string | boolean | undefined) => evaluate(s, { ...base, [key]: v }, TODAY);
      const row = (v: string | boolean | undefined) => { const r = at(v); return [r.clauses.find((x) => x.clause.id === c.id)!.v, r.outcome]; };
      expect(row(bad), `${s.id} ${c.id}`).toEqual([false, "no"]);
      expect(row(base[key]), `${s.id} ${c.id}`).toEqual([true, "meets"]);
      expect(row(undefined), `${s.id} ${c.id}`).toEqual([null, "ask"]);
      expect(row("unsure"), `${s.id} ${c.id}`).toEqual([null, "ask"]);
      n++;
    }
    expect(n).toBe(26);
  });

  it("PM-KISAN: land date, and the family is what counts", () => {
    const f = FITS["pm-kisan"]!;
    for (const since of ["INHERITED_BY_AUG_2019", "INHERITED_LATER"]) expect(outcome("pm-kisan", { ...f, land_name_since: since })).toBe("meets");
    // the five years of the date rule are over and no text says what holds now: never a yes, never a no
    for (const since of ["FEB_AUG_2019", "OTHER_LATER"]) {
      const r = evaluate(schemeById("pm-kisan")!, { ...f, land_name_since: since }, TODAY);
      expect([r.outcome, r.missing]).toEqual(["ask", []]);
      expect(r.clauses.filter((c) => c.open).map((c) => c.clause.text.en).join()).toMatch(/Only the office can tell you/);
      expect(questionQueue({ ...f, land_name_since: since }, TODAY, null, "pm-kisan")).toEqual([]);
    }
    // another rule that clearly says no still wins over an open one
    expect(outcome("pm-kisan", { ...f, land_name_since: "OTHER_LATER", income_tax: "self" })).toBe("no");
    expect(outcome("pm-kisan", { ...f, income_tax: "family" })).toBe("no"); // the wife's income tax also counts
    expect(outcome("pm-kmy", { ...FITS["pm-kmy"]!, income_tax: "family" })).toBe("meets"); // the pension looks only at the farmer
  });

  it("Annadata Sukhibhava, owners: 10 cents, and unmarried adult children count", () => {
    const f = FITS["annadata-sukhibhava"]!, at = (a: Answers) => outcome("annadata-sukhibhava", { ...f, ...a });
    // less than 10 cents in one name is not a no: the order counts the whole family's land
    expect(["0.09", "0.1", "0.11"].map((own_land_acres) => at({ own_land_acres }))).toEqual(["ask", "meets", "meets"]);
    expect(at({ land_name_since: "OTHER_LATER" })).toBe("meets"); // PM-KISAN's 2019 date is not in this order
    expect(at({ adult_child_left_out: true })).toBe("no");
    expect(at({ nri: "yes" })).toBe("meets"); // this order does not name NRI families
    expect(at({ land_tenure: "FAMILY" })).toBe("ask");
    expect(at({ land_tenure: "NONE" })).toBe("no");
    expect(outcome("annadata-sukhibhava", f, "2025-08-01")).not.toBe("meets"); // the order starts on 2 August 2025
  });

  it("Annadata Sukhibhava, landless tenants: booking, size, family land, agency area", () => {
    const at = (a: Answers) => outcome("annadata-sukhibhava", { ...ANNADATA_TENANT, ...a });
    expect(at({})).toBe("meets");
    for (const a of [{ crop_booked_epanta: false }, { rents_enough_land: false }, { rented_from_family: true }, { income_tax: "family" }, { land_in_scheduled_area: true, is_scheduled_tribe: false }] as Answers[])
      expect(at(a), JSON.stringify(a)).toBe("no");
    expect(at({ land_in_scheduled_area: true, is_scheduled_tribe: true })).toBe("meets");
    expect(at({ land_in_scheduled_area: undefined })).toBe("ask");
    // only "card holders who have crop booking" are named for sure: without a card it is neither yes nor no
    expect(at({ has_tenant_card: false })).toBe("ask");
    expect(at({ has_tenant_card: undefined })).toBe("ask");
    expect(evaluate(schemeById("annadata-sukhibhava")!, { ...ANNADATA_TENANT, has_tenant_card: false }, TODAY).missing).toEqual([]);
    // his wife owns land: the family may fit as owners, so no tenant rule may say no; a tax payer in the family still does
    const wifeOwns: Answers = { tenant_family_owns_land: true, crop_booked_epanta: false, has_tenant_card: false, rents_enough_land: false };
    expect(at(wifeOwns)).toBe("ask");
    expect(at({ ...wifeOwns, income_tax: "self" })).toBe("no");
    // land of a temple: the owner is an institution, the tenant is not left out for it
    expect(at({ institution: "yes" })).toBe("meets");
    // the questions about own land are never put to a tenant, nor the other way round
    const ids = (a: Answers) => questionQueue(a, TODAY, null, "annadata-sukhibhava").map((n) => n.question.id);
    expect(ids({ land_tenure: "TENANT" })).not.toContain("own_land_not_farmed");
    expect(ids({ land_tenure: "OWNER" }).filter((x) => /rent|tenant|epanta/.test(x))).toEqual([]);
  });

  it("each farmer sees only the rules about their own kind of land", () => {
    const shown = (a: Answers) => evaluate(schemeById("annadata-sukhibhava")!, a, TODAY).clauses.map((c) => c.clause.id);
    expect(shown(ANNADATA_TENANT)).not.toContain("ten-cents");
    expect(shown(FITS["annadata-sukhibhava"]!)).not.toContain("crop-booked");
    expect(shown({})).toEqual(expect.arrayContaining(["ten-cents", "crop-booked"]));
  });

  it("pension: 18 to 40 years, 4.94 acres in and 4.95 acres out, names by 1 August 2019", () => {
    const f = FITS["pm-kmy"]!;
    expect(["17", "18", "40", "41"].map((a) => outcome("pm-kmy", { ...f, farmer_age_years: a }))).toEqual(["no", "meets", "meets", "no"]);
    expect(["4.94", "4.95"].map((a) => outcome("pm-kmy", { ...f, own_land_acres: a }))).toEqual(["meets", "no"]);
    expect(["INHERITED_BY_AUG_2019", "FEB_AUG_2019", "INHERITED_LATER", "OTHER_LATER"].map((a) => outcome("pm-kmy", { ...f, land_name_since: a }))).toEqual(["meets", "meets", "no", "no"]);
    expect([17, 18, 40, 41].map((a) => contributionFor(schemeById("pm-kmy")!, { farmer_age_years: String(a) }))).toEqual([null, 55, 200, null]);
  });

  it("accident insurance: 18 to 70 and an account, and no yes at 69 and 70, when the cover itself stops", () => {
    const f = FITS["accident-insurance"]!;
    expect(["17", "18", "68", "69", "70", "71"].map((a) => outcome("accident-insurance", { ...f, farmer_age_years: a }))).toEqual(["no", "meets", "meets", "ask", "ask", "no"]);
    expect(outcome("accident-insurance", { ...f, farmer_age_years: "70", has_bank_or_post_account: false })).toBe("no");
    expect(outcome("accident-insurance", { ...f, has_bank_or_post_account: false })).toBe("no");
  });

  it("help rate follows own land, and shows both rates when it is not known", () => {
    const s = schemeById("drip-sprinkler")!;
    const pct = (a: Answers) => ratesFor(s, a).map((r) => r.text.en.match(/\d+%/)![0]);
    expect(pct({ land_tenure: "OWNER", own_land_acres: "4.94" })).toEqual(["55%"]);
    expect(pct({ land_tenure: "OWNER", own_land_acres: "4.95" })).toEqual(["45%"]);
    expect(pct({ land_tenure: "TENANT" })).toEqual(["55%", "45%"]);
  });
});

describe("dates", () => {
  it("crop loan card switches rules at midnight in India on 1 January 2027", () => {
    const s = schemeById("kisan-credit-card")!;
    expect(todayIST(new Date("2026-12-31T18:29:59Z"))).toBe("2026-12-31");
    expect(todayIST(new Date("2026-12-31T18:30:00Z"))).toBe("2027-01-01");
    expect(activeVersion(s, "2026-12-31")!.id).toBe("2017-07-03");
    expect(activeVersion(s, "2027-01-01")!.id).toBe("2026-06-19");
    const before = evaluate(s, { land_tenure: "TENANT" }, "2026-12-31"), after = evaluate(s, { land_tenure: "TENANT" }, "2027-01-01");
    expect([before.outcome, before.next?.from]).toEqual(["meets", "2027-01-01"]);
    expect([after.outcome, after.next]).toEqual(["meets", undefined]);
    expect(JSON.stringify(after.version!.gives)).toMatch(/₹2 lakh/);
    expect(JSON.stringify(before.version!.gives)).not.toMatch(/₹2 lakh/);
  });

  it("no rule text for the day means no yes", () => {
    expect(evaluate(schemeById("pm-kmy")!, FITS["pm-kmy"]!, "2019-01-01").outcome).toBe("not-current");
  });

  it("four months after reading, every yes and no stops until the texts are read again", () => {
    expect(recheckOn("2026-12-24")).toBe("2027-04-24");
    expect(recheckOn("2026-10-31")).toBe("2027-02-28");
    for (const s of checked) {
      const due = recheckOn(readOn(s, activeVersion(s, "2027-04-23")));
      expect(outcome(s.id, FITS[s.id]!, "2027-04-23"), s.id).toBe("meets");
      expect(outcome(s.id, FITS[s.id]!, due), s.id).toBe("recheck");
      expect(outcome(s.id, { land_tenure: "NONE", farmer_age_years: "90" }, due), s.id).toBe("recheck");
    }
  });

  it("crop insurance says the usual Rabi day has passed", () => {
    const s = schemeById("crop-insurance")!;
    expect(usualDays(s, TODAY)).toMatchObject({ last: { date: "2026-12-15" }, next: { date: "2027-02-15" } });
    expect(justClosed(s, TODAY)?.date).toBe("2026-12-15");
    expect(justClosed(s, "2026-12-15")).toBeNull(); // the last day itself is still open
    expect(justClosed(s, "2027-06-10")).toBeNull();
    expect(justClosed(schemeById("pm-kisan")!, TODAY)).toBeNull();
  });
});

describe("real farmers", () => {
  it("a tenant with no papers: no to the owner schemes, and a way forward", () => {
    const a: Answers = { land_tenure: "TENANT", has_land_or_lease_paper: false, lease_7_years: false };
    expect(outcome("pm-kisan", a)).toBe("no");
    expect(outcome("drip-sprinkler", a)).toBe("no");
    expect(outcome("kisan-credit-card", a)).toBe("meets");
    const ins = evaluate(schemeById("crop-insurance")!, a, TODAY);
    expect(ins.outcome).toBe("no");
    expect(ins.clauses.find((c) => c.v === false)!.clause.fix!.en).toMatch(/Crop Cultivator Rights Card/);
    expect(outcome("cultivator-card", a)).toBe("ask");
  });
  it("tenant on assigned land, and in an agency area", () => {
    const f = FITS["cultivator-card"]!;
    expect(outcome("cultivator-card", { ...f, rented_land_is_government_or_assigned: true })).toBe("no");
    expect(outcome("cultivator-card", { ...f, land_in_scheduled_area: true })).toBe("ask");
    expect(outcome("cultivator-card", { ...f, land_in_scheduled_area: true, is_scheduled_tribe: true })).toBe("meets");
    expect(outcome("cultivator-card", { ...f, land_in_scheduled_area: true, is_scheduled_tribe: false })).toBe("no");
  });
  it("a son farming land still in his father's name", () => {
    const a: Answers = { land_tenure: "FAMILY" };
    expect(outcome("pm-kisan", a)).toBe("no");
    expect(outcome("kisan-credit-card", a)).toBe("ask"); // animals or fish could still open it
    expect(outcome("kisan-credit-card", { ...a, rears_animals_or_fish: true })).toBe("meets");
    // the bank rules do not name him, and do not leave him out: the bank decides
    const loan = evaluate(schemeById("kisan-credit-card")!, { ...a, rears_animals_or_fish: false }, TODAY);
    expect([loan.outcome, loan.missing, loan.clauses[0]!.open]).toEqual(["ask", [], true]);
    expect(outcome("crop-insurance", a)).toBe("ask");
  });
  it("a landless farm worker is not told he can insure a crop, but can join the accident cover", () => {
    const a: Answers = { land_tenure: "NONE", farmer_age_years: "52", has_bank_or_post_account: true };
    expect(outcome("crop-insurance", a)).toBe("no");
    expect(outcome("accident-insurance", a)).toBe("meets");
  });
  it("an owner whose land is farmed by a tenant: the owner schemes stay open, the farmer schemes do not", () => {
    for (const id of ["pm-kisan", "pm-kmy"]) expect(outcome(id, { ...FITS[id]!, land_tenure: "OWN_LET" }), id).toBe("meets");
    for (const id of ["crop-insurance", "natural-farming", "cultivator-card"]) expect(outcome(id, { ...FITS[id]!, land_tenure: "OWN_LET" }), id).toBe("no");
    expect(outcome("kisan-credit-card", { land_tenure: "OWN_LET", rears_animals_or_fish: false })).toBe("no");
  });
  it("a tenant with a tenant card: insurance and loan open, drip closed because the card runs 11 months", () => {
    const a: Answers = { land_tenure: "TENANT", has_land_or_lease_paper: true, crop_on_insurance_list: true, lease_7_years: false };
    expect(["crop-insurance", "kisan-credit-card", "drip-sprinkler", "pm-kisan"].map((id) => outcome(id, a))).toEqual(["meets", "meets", "no", "no"]);
    expect(outcome("crop-insurance", { ...a, crop_on_insurance_list: false })).toBe("no"); // not on the list, or the last day has passed
  });
  it("land size left over from an earlier answer is not used once the farmer is a tenant", () => {
    const a: Answers = { land_tenure: "TENANT", own_land_acres: "2" };
    expect(factsFrom(a).facts.cultivable_land_area).toBeUndefined();
    expect(ratesFor(schemeById("drip-sprinkler")!, a)).toHaveLength(2);
  });
  it("one word in a text is not a rule: machines and soil tests give no yes", () => {
    for (const id of ["farm-machinery", "soil-health-card"]) expect(outcome(id, { land_tenure: "OWNER" }), id).toBe("info");
  });
  it("both own and rented land: own-land schemes and the tenant card stay open", () => {
    const a: Answers = { land_tenure: "MIXED" };
    for (const id of ["pm-kisan", "pm-kmy", "cultivator-card", "drip-sprinkler"]) expect(outcome(id, a), id).toBe("ask");
  });
  it("the sample farm's land never turns into the farmer's yes or no", () => {
    const rest: Answers = { ...FITS["pm-kmy"]!, own_land_acres: undefined };
    for (const acres of [3.1, 9]) {
      const r = evaluate(schemeById("pm-kmy")!, rest, TODAY, { acres });
      expect(r.outcome).toBe("ask");
      expect(r.missing).toEqual(["cultivable_land_area"]);
      expect(r.clauses.find((c) => c.clause.id === "own-small")!.sample).toBe(true);
      expect(questionQueue(rest, TODAY, { acres }, "pm-kmy")[0]!.question.id).toBe("own_land_acres");
    }
  });
  it("switching from tenant to owner forgets what was said about rented land", () => {
    expect(outcome("cultivator-card", { ...FITS["cultivator-card"]!, land_tenure: "OWNER" })).toBe("no");
    expect(factsFrom({ land_tenure: "OWNER", land_owner_agrees: true }).facts.land_owner_agrees).toBeUndefined();
  });
  it("acres and cents convert to hectares without drift", () => {
    expect(acresToHectares(1)).toBe(0.40468564224);
    expect(acresToHectares(2.5)).toBeCloseTo(1.0117141056, 12);
    expect(acresToHectares(4.94)).toBeLessThan(2);
    expect(acresToHectares(4.95)).toBeGreaterThan(2);
  });
});

describe("questions", () => {
  it("asks whose land first: it settles the most", () => {
    const [first] = questionQueue({}, TODAY);
    expect(first!.question.id).toBe("land_tenure");
    expect(first!.settles.length).toBeGreaterThanOrEqual(6);
  });
  it("asks only what can still change something, and never twice", () => {
    const a: Answers = { land_tenure: "TENANT" };
    const ids = questionQueue(a, TODAY).map((n) => n.question.id);
    expect(ids).toContain("income_tax"); // a tenant is out of PM-KISAN, but Annadata Sukhibhava asks too
    expect(ids).not.toContain("own_land_acres");
    expect(questionQueue({ ...a, land_owner_agrees: "unsure" }, TODAY).map((n) => n.question.id)).not.toContain("land_owner_agrees");
  });
  it("private questions wait until plainer ones are done", () => {
    const q = questionQueue({ land_tenure: "OWNER" }, TODAY).map((n) => !!n.question.sensitive);
    expect(q.indexOf(true)).toBeGreaterThan(q.lastIndexOf(false));
  });
  it("following the questions always ends, whatever is answered", () => {
    for (const pick of [0, 1]) {
      let a: Answers = {}, n = 0;
      for (let q = questionQueue(a, TODAY)[0]; q; q = questionQueue(a, TODAY)[0]) {
        const k = q.question;
        const v = k.kind === "yesno" ? pick === 0 : k.kind === "choice" ? k.options![pick]!.value : k.kind === "number" ? (k.unit === "years" ? "35" : "2") : ["none", "self"][pick]!;
        a = k.kind === "rare" ? { ...a, high_post: "none", professional: "none", institution: "none", nri: "none" } : { ...a, [k.id]: v };
        expect(++n).toBeLessThan(30);
      }
      expect(evaluateAll(a, TODAY).filter((r) => r.outcome === "ask")).toEqual([]);
    }
  });
  it("a follow-up question waits for its parent", () => {
    const st = QUESTIONS.find((q) => q.id === "is_scheduled_tribe")!;
    expect(applies(st, {})).toBe(false);
    expect(applies(st, { land_in_scheduled_area: true })).toBe(true);
  });
});

describe("information only", () => {
  it("never says yes or no, says why, and says what was not read", () => {
    for (const s of SCHEMES.filter((x) => x.mode === "info")) {
      expect(s.versions).toEqual([]);
      expect(s.why, s.id).toBeDefined();
      expect(s.unread.length, s.id).toBeGreaterThan(0);
      for (const a of Object.values(FITS)) expect(outcome(s.id, a)).toBe("info");
    }
  });
});

describe("answers kept on the phone", () => {
  it("drops junk and old saved keys", () => {
    expect(cleanAnswers({ landAcres: "3", cropNotified: true, land_tenure: "KING", farmer_age_years: "-4", own_land_acres: "abc", has_bank_or_post_account: true, nri: "self" })).toEqual({ has_bank_or_post_account: true });
    expect(cleanAnswers(undefined)).toEqual({});
  });
  it("reads an answer from outside strictly", () => {
    expect(parseAnswer("own_land_acres", "2.499")).toEqual({ key: "own_land_acres", value: "2.5" });
    expect(parseAnswer("has_bank_or_post_account", "maybe")).toBeNull();
    expect(parseAnswer("aadhaar_number", "123412341234")).toBeNull();
    expect(parseAnswer("income_tax", "family")).toEqual({ key: "income_tax", value: "family" });
  });
  it("private answers never leave the phone", () => {
    const out = shareable({ land_tenure: "OWNER", income_tax: "self", government_job: "none", family_pension_10000: true, is_scheduled_tribe: true, nri: "yes", high_post: "self" });
    expect(out).toEqual({ land_tenure: "OWNER", income_tax: PRIVATE, government_job: PRIVATE, family_pension_10000: PRIVATE, is_scheduled_tribe: PRIVATE, nri: PRIVATE, high_post: PRIVATE });
    expect(cleanAnswers(out)).toEqual({ land_tenure: "OWNER" }); // and the server cannot mistake the marker for an answer
  });
});
