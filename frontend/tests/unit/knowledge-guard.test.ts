/** A farming answer may only name what the card names. */
import { describe, expect, it } from "vitest";
import { knowledgeFacts } from "@/lib/assistant/server/knowledge-facts";
import { guardKnowledgeReply, movedTrials, sayPractice, unsupportedWords } from "@/lib/assistant/server/knowledge-guard";

const thrips = knowledgeFacts({ topic: "chilli thrips border crop" }), awd = knowledgeFacts({ id: "kn-awd-irrigation" });
const guard = (reply: string, f = thrips, dose = false, locale: "en" | "te" = "en") => guardKnowledgeReply({ reply, support: JSON.stringify(f), best: f.best, dose, locale });

describe("farming answers", () => {
  it("stops the border crops the model made up", () => {
    const g = guard("Trials in Raichur, Karnataka showed that planting a non-host border such as mustard, coriander or marigold can lower thrips pressure.", thrips, true);
    expect(g.replaced).toBe(true);
    expect(g.reply).not.toMatch(/mustard|coriander|marigold/i);
    expect(g.reply).toMatch(/maize, sorghum or bajra/);
    expect(g.reply).toMatch(/pack label/);
  });
  it("lets through what the card says, also under another name", () => {
    const ok = "Border rows help a little but do not stop thrips alone. Sow 2 to 3 thick rows of maize, jowar or bajra first, and hang blue sticky traps.";
    expect(guard(ok)).toEqual({ reply: ok, replaced: false });
    expect(unsupportedWords("jowar or corn", "sorghum and maize")).toEqual([]);
  });
  it("stops trials that were moved to Andhra Pradesh, and certainty", () => {
    expect(movedTrials("It pools 528 side-by-side comparisons from 56 trials across Andhra Pradesh.", awd.best!)).toBe(true);
    expect(movedTrials("56 trials around the world, and field measurements in Guntur.", awd.best!)).toBe(false);
    expect(guard("So you can safely adopt AWD on this field.", awd).replaced).toBe(true);
  });
  it("stops a pesticide name and a figure that are not on the card", () => {
    expect(guard("Spray fipronil early.").replaced).toBe(true);
    expect(guard("Hang 80 traps an acre.").replaced).toBe(true);
  });
  it("every card can speak for itself without tripping the check", () => {
    for (const f of [thrips, awd, ...["kn-straw", "kn-nano-urea", "kn-pink-bollworm", "kn-hermetic-bags", "kn-cyclone-care"].map((id) => knowledgeFacts({ id }))]) {
      const said = sayPractice(f.best!);
      expect(guard(said, f), f.best!.id).toEqual({ reply: said, replaced: false });
      expect(said).toMatch(/No agronomist has checked/);
    }
  });
});
