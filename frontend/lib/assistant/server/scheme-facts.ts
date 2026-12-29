/**
 * What the assistant may say about schemes: the page's own result words, the official lines and
 * their sources. It never decides anything itself, and it never says anyone is eligible or approved.
 */
import { en } from "@/lib/i18n/en";
import { lt } from "@/lib/demo/types";
import { evaluate, justClosed, questionQueue, ratesFor, SCHEMES, SOURCES } from "@/lib/schemes/engine";
import { cleanAnswers, isUnsure, PRIVATE, questionFor, QUESTIONS, answerKeys } from "@/lib/schemes/facts";
import type { Line, Scheme } from "@/lib/schemes/types";
import { todayIST } from "./grow-facts";

const T = en.schemes;
const source = (l: Line) => { const c = l.cites[0]; return c ? `${SOURCES[c.source]!.title}${c.page ? `, page ${c.page}` : ""}` : "KAIROS advice, not an official text"; };

const ALIASES: Record<string, string> = {
  "pm-kisan": "kisan samman nidhi pmkisan pm kisan 6000", "pm-kmy": "pension maandhan maan dhan kmy old age", "crop-insurance": "insurance bima fasal pmfby rwbcis premium",
  "kisan-credit-card": "kcc credit card crop loan bank loan", "cultivator-card": "tenant ccrc cultivator card kaulu lease rent", "drip-sprinkler": "drip sprinkler micro irrigation apmip pipes",
  "farm-machinery": "machine tractor sprayer mechanisation smam equipment", "natural-farming": "natural farming nmnf organic", "soil-health-card": "soil test health card", "accident-insurance": "accident suraksha pmsby",
  "annadata-sukhibhava": "annadata sukhibhava 20000 rythu bharosa", "crop-loan-interest": "interest vaddi subvention sunna", "paddy-msp": "msp paddy procurement support price sell", "crop-loss-relief": "input subsidy crop loss cyclone flood drought compensation relief", "solar-pump": "solar pump kusum",
};
const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 2 && !["the", "for", "and", "scheme", "schemes", "help", "farmer", "farmers", "government", "get", "can", "what", "which"].includes(w)) ?? [];

/** schemes the farmer named, best match first; none named means all */
function pick(id: string, topic: string): Scheme[] {
  const exact = SCHEMES.find((s) => s.id === id);
  if (exact) return [exact];
  const q = words(`${topic} ${id.replace(/-/g, " ")}`);
  if (!q.length) return SCHEMES;
  const score = (s: Scheme) => { const have = new Set(words(`${s.id.replace(/-/g, " ")} ${s.name} ${s.title.en} ${ALIASES[s.id] ?? ""}`)); return q.filter((w) => have.has(w)).length; };
  const hits = SCHEMES.map((s) => ({ s, n: score(s) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  return hits.length ? hits.filter((x) => x.n === hits[0]!.n).map((x) => x.s) : SCHEMES;
}

export function schemeFacts(args: { schemeId?: string; topic?: string }, known: Record<string, unknown> | undefined, today = todayIST()) {
  const answers = cleanAnswers(known);
  // answered on the phone but not sent here: say so, and never ask for it in the chat
  const hidden = QUESTIONS.filter((q) => answerKeys(q).some((k) => known?.[k] === PRIVATE));
  const chosen = pick(args.schemeId ?? "", args.topic ?? "");
  const brief = chosen.length > 3;
  const schemes = chosen.map((s) => {
    const r = evaluate(s, answers, today);
    const closed = r.outcome === "no" ? null : justClosed(s, today);
    const needs = r.missing.map(questionFor).filter((q) => q !== undefined);
    const next = questionQueue(answers, today, null, s.id).map((n) => n.question).find((q) => !hidden.includes(q) && !q.sensitive && q.kind !== "rare");
    const head = {
      id: s.id, title: s.title.en, page: `/app/schemes/${s.id}`,
      result: r.outcome === "recheck" || r.outcome === "not-current" ? T.outcome.recheck : T.outcome[r.outcome],
      ...(closed ? { lastDay: T.closedShort.replace("{season}", closed.season.en).replace("{date}", closed.date) } : {}),
    };
    // the reason always goes with the result, in long lists too: without it the model made one up
    const why = r.outcome === "info" ? s.why!.en : r.outcome === "recheck" ? T.groupSub.recheck
      : r.clauses.filter((c) => c.v === false || c.open).map((c) => c.open ? c.clause.text.en : [c.clause.no.en, c.clause.fix?.en].filter(Boolean).join(" "));
    if (brief) return { ...head, ...(r.outcome === "no" || r.clauses.some((c) => c.open) ? { why } : {}) };
    const answer = {
      ...head,
      why,
      stillToAsk: next ? { factKey: next.id, question: next.ask.en } : null,
      answeredPrivatelyOnThePage: needs.some((q) => hidden.includes(q) || q.sensitive || q.kind === "rare"),
      notSure: needs.filter((q) => isUnsure(q, answers)).map((q) => q.ask.en),
    };
    if (chosen.length > 1) return answer; // enough to compare; naming one scheme brings the rest
    return {
      ...answer, officialName: s.name, runBy: lt(s.runBy, "en"),
      gives: [...s.gives, ...(r.version?.gives ?? []), ...ratesFor(s, answers)].map((g) => ({ text: g.text.en, ...(g.ended ? { ended: T.ended.replace("{date}", g.ended) } : {}), source: source(g) })),
      rules: r.clauses.map((c) => `${T.ruleResult[String(c.v) as "true"]}: ${c.clause.text.en}`),
      ...(r.next ? { newRulesFrom: r.next.from } : {}), ...(s.caution ? { caution: s.caution.en } : {}),
      people: s.people.map((p) => p.text.en), papers: s.papers.map((p) => p.text.en), whereToGo: s.apply.map((p) => p.text.en),
      ...(s.helpline ? { helpline: s.helpline.number } : {}), notFound: s.unread.map((u) => u.en), readOn: r.readOn,
    };
  });
  return {
    schemes,
    schemeRules: "Use the result words as they are. Give a reason only if it stands in why; if there is none, say the page shows it and never guess one. Never say the farmer is eligible, approved or will be paid. Say what is not known. Give amounts and dates only from this data, with the source. The office decides. Never ask for Aadhaar or bank numbers. For tax, government job, pension or caste questions, open the page instead of asking.",
    reviewed: T.unreviewed,
  };
}
export type SchemeFacts = ReturnType<typeof schemeFacts>;
