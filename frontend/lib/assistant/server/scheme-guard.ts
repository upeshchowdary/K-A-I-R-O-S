/**
 * The last check on what Ask KAIROS says about government schemes. The chat model can add rules and
 * promises from its own memory (seen live on 24 December 2026: "land up to 2 ha, so you qualify" for
 * PM-KISAN, a limit our texts do not have). So a reply about schemes that promises anything, or that
 * holds a figure none of this turn's data holds, is not sent: the page's own words go out instead.
 */
import { en } from "@/lib/i18n/en";
import { evaluate, SCHEMES, type SchemeResult } from "@/lib/schemes/engine";
import { answerKeys, cleanAnswers, PRIVATE, questionFor } from "@/lib/schemes/facts";
import type { AssistantDataCard } from "@/lib/assistant/types";
import { searchPractices, understand } from "@/lib/knowledge/search";
import { withoutDose } from "./knowledge-facts";
import { todayIST } from "./grow-facts";

const T = en.schemes;
const NAMES: [string, RegExp][] = [
  ["pm-kisan", /pm[- ]?kisan(?![- ]?maan)|kisan samman|పీఎం కిసాన్|పిఎం కిసాన్/iu],
  ["pm-kmy", /farmer(?:'s)? pension|pension (?:scheme|for farmers)|pm-?kmy|maan ?dhan|రైతు పెన్షన్|పింఛను పథకం/iu],
  ["crop-insurance", /crop insurance|pmfby|fasal bima|rwbcis|పంట బీమా/iu],
  ["kisan-credit-card", /kisan credit|\bkcc\b|crop loan card|కిసాన్ క్రెడిట్/iu],
  ["cultivator-card", /\bccrc\b|tenant (?:farmer )?card|cultivator (?:rights )?card|కౌలు (?:రైతు )?కార్డు/iu],
  ["drip-sprinkler", /\b(?:drip|sprinkler|micro[- ]irrigation)\b[^.?!]{0,40}(?:help|subsid|scheme|support)|(?:help|subsid|scheme)[^.?!]{0,40}\b(?:drip|sprinkler)\b|apmip/iu],
  ["farm-machinery", /farm machine(?:ry)? (?:help|scheme|subsid)|\bsmam\b|tractor subsid/iu],
  ["natural-farming", /natural farming (?:scheme|mission|group|help)|\bnmnf\b/iu],
  ["soil-health-card", /soil health card/iu],
  ["accident-insurance", /pmsby|suraksha bima|accident insurance/iu],
  ["annadata-sukhibhava", /annada(?:ta|tha) sukhibhava|అన్నదాత సుఖీభవ/iu],
  ["crop-loan-interest", /interest (?:subvention|scheme|help)/iu],
  ["paddy-msp", /\bmsp\b|paddy procurement/iu],
  ["crop-loss-relief", /input subsidy|crop loss (?:relief|money)/iu],
  ["solar-pump", /pm-?kusum|solar pump/iu],
];
export const namedSchemes = (text: string): string[] => NAMES.filter(([, re]) => re.test(text)).map(([id]) => id);

/**
 * What must be looked up before this question is answered. The model sometimes answers from memory
 * (seen live: "plant basil and marigold" for chilli thrips, while the library has a card on it), so
 * the server looks it up itself when the model did not.
 */
/** About the person, not about farming: what it was told to remember answers this. "How do I keep thrips off my variety" is still a question for the library. */
const ABOUT_ME = /\bwho(?:'s| is| are| was)?\s+my\b|\bdo i (?:prefer|like|sell|use|want|trust)\b|\b(?:did|have) i (?:tell|told|say|said|ask)\b|\b(?:do|can) you remember\b|\bremember about me\b|\bknow about me\b|\bwhat(?:'s| is| are|) my (?:\w+ )?(?:name|buyers?|variety|goal|plan|village|preferences?|shop|trader)\b|\bwhich (?:\w+ )?(?:is|are) my\b/i;
const PROBLEM = /\b(?:how|why|stop|control|cure|protect|prevent|disease|pests?|insects?|spray|yellow|spots?|dying)\b/i;
export const aboutMe = (message: string) => ABOUT_ME.test(message.replaceAll("’", "'")) && !PROBLEM.test(message);

export function factsNeeded(message: string): { kind: "knowledge" | "schemes"; topic: string } | null {
  if (namedSchemes(message).length || /\b(?:government|govt|sarkari)\b.{0,40}\b(?:schemes?|help|subsid)|\bschemes?\b.{0,30}\b(?:for me|fit|eligible|apply)\b|పథకాలు|సబ్సిడీ/iu.test(message)) return { kind: "schemes", topic: message };
  if (aboutMe(message)) return null;
  const topic = withoutDose(message);
  // prices, selling and the farm's own money have their own tools; and a bare "stop" is no question
  if (/\b(?:price|rate|sell|selling|mandi|spend|spent|pay|paid|bought|profit|expense|earn(?:ed)?)\b/i.test(message)) return null;
  // "turn on the groundwater layer" is about the map, not about drying chilli off the ground
  if (/\b(?:maps?|layers?|satellite|3d)\b/i.test(message)) return null;
  const u = understand(topic);
  if (!u.words.length || (!u.crops.length && u.words.length < 2)) return null;
  return searchPractices({ q: topic }).length ? { kind: "knowledge", topic } : null;
}

const PROMISE = /\byou(?:'re|\s+are)\s+(?:\w+\s+){0,2}(?:eligible|ineligible|entitled|qualified|approved)\b|\byou(?:'ll|\s+(?:do|don't|do not|would|will|may|can|should))?\s+(?:not\s+)?qualify\b|\byou(?:'ll|\s+(?:can|will|would|should))\s+(?:\w+\s+){0,1}(?:receive|get|be paid)\b[^.?!]{0,60}(?:benefit|money|₹|rs\b|pm-?kisan|payment|instal|pension|subsid|scheme)|\b(?:guaranteed|definitely eligible)\b/i;
const PROMISE_TE = /అర్హుల|అర్హత\s+(?:ఉంది|ఉన్న|లేదు)|మీకు[^.?!।]{0,40}(?:వస్తుంది|వస్తాయి|అందుతుంది|అందుతాయి)/u;

const UNIT: [RegExp, string][] = [
  [/^\s*(?:ha\b|hectares?\b)/i, "ha"], [/^\s*(?:acres?\b|ac\b)/i, "acre"], [/^\s*(?:%|per ?cent\b)/i, "%"],
  [/^\s*years?\b/i, "year"], [/^\s*months?\b/i, "month"], [/^\s*days?\b/i, "day"],
];
/** every figure with its unit: "2 ha" is not supported by a date that has a 2 in it */
export function figures(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
    if (/(?:^|\n)\s*$/.test(before) && /^[.)]\s/.test(after)) continue; // "1." at the start of a line
    if (/^\s*(?:rules?|schemes?|questions?|steps?|sources?)\b/i.test(after)) continue; // a count of ours
    const n = m[0].replace(/,/g, "").replace(/\.0+$/, "");
    out.push(`${n} ${UNIT.find(([re]) => re.test(after))?.[1] ?? ""}`.trim());
  }
  return out;
}

export function unsupportedFigures(reply: string, support: string): string[] {
  const have = new Set(figures(support)), bare = new Set([...have].map((x) => x.split(" ")[0]));
  return figures(reply).filter((f) => (f.includes(" ") ? !have.has(f) : !bare.has(f)));
}

/** still open here only because a private answer (tax, job, pension, caste) was kept on the device */
const heldBack = (r: SchemeResult, known: Record<string, unknown> | undefined) => r.outcome === "ask"
  && r.missing.map(questionFor).some((q) => q && answerKeys(q).some((k) => known?.[k] === PRIVATE));

/** the page's own words for these schemes, with the reason */
export function saySchemes(ids: string[], known: Record<string, unknown> | undefined, today = todayIST()): string {
  const answers = cleanAnswers(known);
  const lines = ids.map((id) => {
    const s = SCHEMES.find((x) => x.id === id)!, r = evaluate(s, answers, today);
    const why = r.outcome === "no" ? r.clauses.filter((c) => c.v === false).map((c) => c.clause.no.en).join(" ")
      : r.outcome === "meets" ? T.groupSub.meets
        : r.outcome === "info" ? s.why!.en
          : r.outcome === "ask" ? r.clauses.filter((c) => c.open).map((c) => c.clause.text.en).join(" ") || T.groupSub.ask : T.groupSub.recheck;
    return heldBack(r, known) ? `${s.title.en}. ${T.privateHere}` : `${s.title.en}. ${T.outcome[r.outcome]}. ${why}`;
  });
  return [...lines, `${T.leadSub.office} Open the scheme to see each rule and the official words.`].join("\n\n");
}

export function schemeCards(ids: string[], known: Record<string, unknown> | undefined, today = todayIST()): AssistantDataCard[] {
  const answers = cleanAnswers(known);
  return ids.map((id) => {
    const s = SCHEMES.find((x) => x.id === id)!, r = evaluate(s, answers, today);
    const no = r.outcome === "no" ? r.clauses.filter((c) => c.v === false).map((c) => c.clause.no.en).join(" ") : "";
    return {
      title: s.title.en, subtitle: T.unreviewed,
      items: [{ label: "By your answers", value: heldBack(r, known) ? T.privateHere : T.outcome[r.outcome] }, ...(no ? [{ label: "Why", value: no }] : [])],
      links: [{ label: "Open the scheme", href: `/app/schemes/${id}`, variant: "primary" as const }],
    };
  });
}

export interface GuardInput {
  reply: string; message: string; locale: "en" | "te" | "hi";
  /** everything this turn's tools returned, and what the farmer wrote */
  support: string;
  /** the scheme rules were looked up this turn */
  looked: boolean;
  known: Record<string, unknown> | undefined; today?: string;
}
export function guardSchemeReply({ reply, message, locale, support, looked, known, today = todayIST() }: GuardInput): { reply: string; ids: string[]; replaced: boolean } {
  const asked = namedSchemes(message), ids = (asked.length ? asked : namedSchemes(reply)).slice(0, 3);
  if (!looked && !ids.length) return { reply, ids: [], replaced: false };
  const bad = PROMISE.test(reply) || PROMISE_TE.test(reply) || unsupportedFigures(reply, support).length > 0;
  if (!bad) return { reply, ids, replaced: false };
  if (!ids.length) return { reply: `${T.leadSub.office} The Schemes page shows what may fit you, with the official words behind each rule.`, ids, replaced: true };
  const text = locale === "te" ? "ఫలితం, దానికి కారణం స్క్రీన్ మీద కార్డులో ఉన్నాయండి. చివరికి తేల్చేది ఆఫీసు వాళ్ళే." : saySchemes(ids, known, today);
  return { reply: text, ids, replaced: true };
}
