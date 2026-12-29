/** Nothing about a scheme leaves the server unless this turn's data holds it. */
import { describe, expect, it } from "vitest";
import { factsNeeded, figures, guardSchemeReply, namedSchemes, schemeCards, unsupportedFigures } from "@/lib/assistant/server/scheme-guard";
import { PRIVATE } from "@/lib/schemes/facts";
import { schemeFacts } from "@/lib/assistant/server/scheme-facts";

const TODAY = "2026-12-24";
const known = { land_tenure: "OWNER", land_name_since: "INHERITED_LATER", farmer_age_years: "38" };
const support = JSON.stringify(schemeFacts({ topic: "pm kisan pension" }, known, TODAY));
const guard = (reply: string, message = "Why can I not join the farmer pension scheme? And can I get PM-KISAN?", extra = "") =>
  guardSchemeReply({ reply, message, locale: "en", support: `${support}\n${message}\n${extra}`, looked: true, known, today: TODAY });

describe("scheme replies", () => {
  it("stops the reply seen live on 24 December 2026", () => {
    const g = guard("PM-KISAN: Yes, you can receive the PM-KISAN benefit. The scheme is open to all farmer families with a land-holding up to 2 ha. Your farm (5 ac = 2 ha) meets the size limit, so you qualify.");
    expect(g.replaced).toBe(true);
    expect(g.reply).not.toMatch(/2 ha|qualify|Yes,/);
    expect(g.reply).toMatch(/Your name came into the record after 1 August 2019/);
    expect(g.reply).toMatch(/The office always decides/);
    expect(g.ids).toEqual(["pm-kisan", "pm-kmy"]);
  });
  it.each(["You are eligible for PM-KISAN.", "You're not eligible for the farmer pension.", "You will get ₹6,000 from PM-KISAN.", "You do not qualify for crop insurance.", "You are now fully entitled to PM-KISAN."])("stops a promise or a verdict: %s", (r) => {
    expect(guard(r).replaced).toBe(true);
  });
  it("lets the page's own words and the data's own figures through", () => {
    const ok = "You seem to meet the rules we read for PM-KISAN. It gives ₹6,000 a year in three payments of ₹2,000. For the farmer pension, one rule says no: your name came into the record after 1 August 2019. The office decides.";
    const s = JSON.stringify(schemeFacts({ schemeId: "pm-kisan" }, known, TODAY));
    expect(guard(ok, undefined, s)).toMatchObject({ reply: ok, replaced: false });
  });
  it("a figure needs its own unit", () => {
    expect(figures("up to 2 ha, ₹6,000 a year, 7 years, 45%")).toEqual(["2 ha", "6000", "7 year", "45 %"]);
    expect(unsupportedFigures("land up to 2 ha", "between 2 February and 1 August 2019")).toEqual(["2 ha"]);
    expect(unsupportedFigures("1. Go to the office\n2. Take your papers", "")).toEqual([]);
  });
  it("leaves talk about other things alone, also when it sounds like a promise", () => {
    const price = "You will get about ₹2,400 a quintal for paddy in Guntur today.";
    expect(guardSchemeReply({ reply: price, message: "paddy price Guntur", locale: "en", support: "", looked: false, known, today: TODAY })).toMatchObject({ reply: price, replaced: false });
    expect(namedSchemes("drip pipes in my chilli field leak")).toEqual([]);
    expect(namedSchemes("is there a subsidy for drip")).toEqual(["drip-sprinkler"]);
  });
  it("stops an answer from memory when the rules were never looked up", () => {
    expect(guardSchemeReply({ reply: "You are eligible for PM-KISAN if you own land up to 2 hectares.", message: "can i get pm kisan", locale: "en", support: "can i get pm kisan", looked: false, known: {}, today: TODAY }).replaced).toBe(true);
  });
  it("does not contradict the page when private answers were kept on the device", () => {
    const kept = { ...known, family_already_gets_pmkisan: false, income_tax: PRIVATE, government_job: PRIVATE };
    expect(schemeCards(["pm-kisan"], kept, TODAY)[0]!.items[0]!.value).toMatch(/private answers stay on this device/);
    expect(schemeCards(["pm-kisan"], {}, TODAY)[0]!.items[0]!.value).toBe("We need to know more");
  });
  it("a Telugu call hears that the result is on screen", () => {
    const g = guardSchemeReply({ reply: "మీకు పీఎం కిసాన్ డబ్బు వస్తుంది.", message: "నాకు పీఎం కిసాన్ వస్తుందా", locale: "te", support: "", looked: true, known, today: TODAY });
    expect(g.replaced).toBe(true);
    expect(g.ids).toEqual(["pm-kisan"]);
    expect(g.reply).toMatch(/కార్డులో/);
  });
});

describe("what must be looked up first", () => {
  it.each([
    ["How many ml of insecticide per tank for chilli thrips, and does a border crop help?", "knowledge"],
    ["should I burn my paddy straw", "knowledge"], ["my cotton has pink bollworm what to do", "knowledge"],
    ["How do I control thrips in chilli?", "knowledge"], ["control thrips chilli pest", "knowledge"], ["how can I stop insects in my stored gram", "knowledge"],
    ["can I get pm kisan", "schemes"], ["which government schemes are there for me", "schemes"],
  ])("%s", (q, kind) => { expect(factsNeeded(q)?.kind).toBe(kind); });
  it.each(["what is the price of chilli in Guntur", "will it rain tomorrow", "add 1200 diesel expense", "good morning", "show my east field", "open the map", "should I sell my paddy now", "how much did I spend on labour", "stop reading"])("nothing for: %s", (q) => {
    expect(factsNeeded(q)).toBeNull();
  });
});
