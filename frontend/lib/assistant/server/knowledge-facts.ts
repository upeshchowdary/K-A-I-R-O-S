/**
 * The knowledge part of Ask KAIROS: finds the practice cards for a question and shrinks them to
 * what the chat model needs: the answer, how strong the proof is, where it was tested, the steps,
 * the limits and the sources. It never carries a pesticide name or amount.
 */
import { rung } from "@/lib/knowledge/ladder";
import { practiceById, sourcesOf } from "@/lib/knowledge/library";
import { searchPractices } from "@/lib/knowledge/search";
import type { Practice, Strength, TestedIn, Verdict } from "@/lib/knowledge/types";

export const KNOWLEDGE_PAGE = "/app/knowledge";
const PROOF: Record<Strength, string> = {
  "many-trials": "many trials pooled together", "field-trials": "a few planned field trials", "farm-comparisons": "comparisons on farms, not strict trials",
  "expert-guidance": "expert or official advice only, no trial found", "farmer-reports": "farmers' reports only",
};
const VERDICT: Record<Verdict, string> = { works: "works", depends: "works in some conditions", weak: "popular claim the proof does not support" };
const TESTED: Record<TestedIn, string> = { ap: "in Andhra Pradesh", similar: "in similar places, not in Andhra Pradesh itself", elsewhere: "only far from Andhra Pradesh" };

/** a question about how much or which chemical: the cards cannot answer it and must not seem to */
const DOSE = /\b(dose|dosage|how much|how many (ml|grams?|litres?)|ml|quantity|mix(ing)? (rate|ratio)|which (medicine|pesticide|insecticide|fungicide|chemical|spray|mandu)|per (acre|tank|litre|pump))\b/i;
const CHEMICAL = /\b(pesticides?|insecticides?|fungicides?|weedicides?|herbicides?|spray(ing)?|medicine|mandu|chemical)\b/i;
/** the question with the chemical part taken out, so "how many ml for thrips, and does a border crop help" still finds its card */
export const withoutDose = (q: string) => q.replace(new RegExp(DOSE.source, "gi"), " ").replace(new RegExp(CHEMICAL.source, "gi"), " ").replace(/\s+/g, " ").trim();
export const asksForDose = (q: string) => DOSE.test(q) && CHEMICAL.test(q);

const brief = (p: Practice) => ({
  id: p.id, title: p.title, verdict: VERDICT[p.verdict], answer: p.answer.t, proof: `${PROOF[p.strength]} (step ${rung(p.strength)} of 5)`, tested: TESTED[p.tested.in],
  page: `${KNOWLEDGE_PAGE}/${p.id}`,
});
const full = (p: Practice) => ({
  // each result starts with its own place: the model once moved 56 worldwide trials to Andhra Pradesh
  ...brief(p), testedWhere: p.tested.note.t, whyThisStrength: p.why.t,
  results: p.findings.slice(0, 3).map((f) => ({ place: f.where, size: f.size, when: f.when, result: f.t })),
  steps: p.steps.slice(0, 5).map((s) => `${s.when}: ${s.t}`),
  whenNotTo: p.dont.map((x) => x.t), notKnown: p.unknown[0]!.t,
  ...(p.amount ? { officialAmount: `${p.amount.t} ${p.amount.place}` } : {}),
  sources: sourcesOf(p).slice(0, 3).map((s) => ({ title: s.title, year: s.year, url: s.url })),
});

export interface KnowledgeArgs { topic?: string; id?: string }
export function knowledgeFacts({ topic = "", id }: KnowledgeArgs) {
  const one = id ? practiceById(id) : undefined;
  const rows = one ? [one] : searchPractices({ q: topic });
  const rule = "Say how strong the proof is and where it was tested. Name only the plants, products and places written here. Every result belongs only to the place written with it: a pooled study with place World was not done in Andhra Pradesh. If a result shows a lower yield, say so. Never call it safe, certain or guaranteed. Never give a pesticide name, amount or mixing rate: the pack label and the local extension officer decide those. Never promise a yield.";
  return {
    status: "Collected from the listed sources on 24 December 2026. Not yet checked by an agronomist: say so if the farmer will spend money on it.",
    best: rows[0] ? full(rows[0]) : null,
    // without a topic the first card is only the strongest proof, so more titles are offered
    others: rows.slice(1, topic || one ? 3 : 7).map((p) => ({ title: p.title, answer: p.answer.t, page: `${KNOWLEDGE_PAGE}/${p.id}` })),
    ...(rows.length ? {} : { nothingFound: "The library has no card on this. Say that plainly; do not answer from memory as if it were in the library." }),
    ...(asksForDose(topic) ? { doseQuestion: "The farmer asks for a chemical or its amount. Do not give one. Send them to the pack label and the extension officer (Rythu Seva Kendra)." } : {}),
    rule,
  };
}
