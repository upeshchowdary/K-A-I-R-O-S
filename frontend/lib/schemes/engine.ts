/**
 * Three-valued scheme rules (Kleene logic): a missing fact is never a yes and never a no.
 * Pure functions: the pages, the assistant and the tests all use these.
 */
import data from "@/data/schemes/schemes.json";
import sourceData from "@/data/schemes/sources.json";
import { applies, factsFrom, isAnswered, possibleAnswers, QUESTIONS, type SampleLand } from "@/lib/schemes/facts";
import type { Answers, Cite, Clause, Facts, Line, Question, Rate, Rule, RuleVersion, Scheme, Source, Tri } from "@/lib/schemes/types";

export const SCHEMES = data.schemes as unknown as Scheme[];
export const SOURCES = sourceData.sources as unknown as Record<string, Source>;
export const schemeById = (id: string): Scheme | undefined => SCHEMES.find((s) => s.id === id);

export function evalRule(r: Rule, f: Facts): Tri {
  switch (r.op) {
    case "AND": { const v = r.args.map((x) => evalRule(x, f)); return v.includes(false) ? false : v.includes(null) ? null : true; }
    case "OR": { const v = r.args.map((x) => evalRule(x, f)); return v.includes(true) ? true : v.includes(null) ? null : false; }
    case "NOT": { const v = evalRule(r.arg, f); return v === null ? null : !v; }
    case "EQ": { const v = f[r.fact]; return v === undefined ? null : v === r.value; }
    case "IN": { const v = f[r.fact]; return v === undefined ? null : r.values.includes(v); }
    case "LTE": case "GTE": {
      const v = f[r.fact];
      return typeof v !== "number" || Number.isNaN(v) ? null : r.op === "LTE" ? v <= r.value : v >= r.value;
    }
    default: throw new Error(`Unsupported rule: ${(r as { op: string }).op}`);
  }
}

export function factsIn(r: Rule): string[] {
  if ("args" in r) return [...new Set(r.args.flatMap(factsIn))];
  if ("arg" in r) return factsIn(r.arg);
  return [r.fact];
}

// ---------------------------------------------------------------- dates
/**
 * Months after which a rule must be read again. Four: farm orders are issued season by season, and
 * texts read in one season must not still be giving a yes when the next season's orders are out.
 */
export const RECHECK_MONTHS = 4;
export function recheckOn(readOn: string): string {
  const [y, m, d] = readOn.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + RECHECK_MONTHS + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + RECHECK_MONTHS, Math.min(d, last))).toISOString().slice(0, 10);
}
export const activeVersion = (s: Scheme, today: string): RuleVersion | undefined =>
  s.versions.find((v) => v.from <= today && (v.to === null || today <= v.to));
export const nextVersion = (s: Scheme, today: string): RuleVersion | undefined => s.versions.find((v) => v.from > today);

export function citesOf(s: Scheme, v?: RuleVersion): Cite[] {
  const lines: Line[] = [...s.gives, ...(v?.gives ?? []), ...(s.rates ?? []), ...s.people, ...s.papers, ...s.apply];
  return [...(v?.clauses.flatMap((c) => c.cites) ?? []), ...lines.flatMap((l) => l.cites), ...(s.helpline?.cites ?? []), ...(s.daysCite ? [s.daysCite] : []), ...(s.cautionCite ? [s.cautionCite] : []), ...(s.unreadCites ?? [])];
}
/** the oldest day any text behind this scheme was read */
export function readOn(s: Scheme, v?: RuleVersion): string {
  return citesOf(s, v).map((c) => SOURCES[c.source]!.readOn).sort()[0]!;
}

/** usual yearly last days: the one just gone and the one coming */
export function usualDays(s: Scheme, today: string): { last: { season: Scheme["days"][number]["season"]; date: string }; next: { season: Scheme["days"][number]["season"]; date: string } } | null {
  if (!s.days.length) return null;
  const y = Number(today.slice(0, 4));
  const all = [y - 1, y, y + 1].flatMap((yy) => s.days.map((d) => ({ season: d.season, date: `${yy}-${d.monthDay}` }))).sort((a, b) => a.date.localeCompare(b.date));
  return { last: all.filter((d) => d.date < today).at(-1)!, next: all.find((d) => d.date >= today)! };
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
/** a usual last day that passed within the last 45 days: joining may already be closed, so say so next to a yes */
export function justClosed(s: Scheme, today: string) {
  const d = usualDays(s, today);
  return d && daysBetween(d.last.date, today) <= 45 ? d.last : null;
}

// ---------------------------------------------------------------- results
/**
 * meets: every rule we read is met · no: at least one rule says no · ask: something is not known ·
 * recheck: the texts were read too long ago · not-current: no rule text covers today · info: nothing to check
 */
export type Outcome = "meets" | "no" | "ask" | "recheck" | "not-current" | "info";
export interface ClauseResult {
  clause: Clause; v: Tri; missing: string[];
  /** v came from the sample farm's land: shown as a guess, never counted as a yes or a no */
  sample: boolean;
  /** the farmer has answered, but the text leaves this case to the office: `clause.text` then says so */
  open: boolean;
}
export interface SchemeResult {
  scheme: Scheme; outcome: Outcome; version?: RuleVersion; next?: RuleVersion; clauses: ClauseResult[];
  /** facts that can still change the result */
  missing: string[];
  readOn: string; recheckOn: string;
}

export function evaluate(s: Scheme, answers: Answers, today: string, sample?: SampleLand | null): SchemeResult {
  const { facts, sampleFacts } = factsFrom(answers, sample);
  const version = activeVersion(s, today);
  const read = readOn(s, version);
  const base = { scheme: s, version, next: nextVersion(s, today), readOn: read, recheckOn: recheckOn(read) };
  // a tenant is not told that a rule for owners is "met", and the count of rules is their own
  const tenure = facts.land_tenure;
  const clauses = (version?.clauses ?? []).filter((c) => !c.onlyFor || tenure === undefined || c.onlyFor.includes(String(tenure))).map((written) => {
    const open = !!written.open && evalRule(written.open.when, facts) === true;
    const clause = open ? { ...written, text: written.open!.text } : written;
    const v = open ? null : evalRule(clause.rule, facts);
    const used = factsIn(clause.rule);
    const sample = v !== null && used.some((k) => sampleFacts.includes(k));
    // nothing more to ask about an open case, even where another answer in the rule is missing
    return { clause, v, sample, open, missing: open ? [] : v === null || sample ? used.filter((k) => facts[k] === undefined || sampleFacts.includes(k)) : [] };
  });
  const counted = clauses.map((c) => (c.sample ? null : c.v));
  const overall: Tri = counted.includes(false) ? false : counted.includes(null) ? null : true;
  let outcome: Outcome;
  if (today >= base.recheckOn) outcome = "recheck";
  else if (s.mode === "info") outcome = "info";
  else if (!version) outcome = "not-current";
  else outcome = overall === true ? "meets" : overall === false ? "no" : "ask";
  return { ...base, clauses, outcome, missing: outcome === "ask" ? [...new Set(clauses.flatMap((c) => c.missing))] : [] };
}

export const evaluateAll = (answers: Answers, today: string, sample?: SampleLand | null) => SCHEMES.map((s) => evaluate(s, answers, today, sample));

/** the assistance rate that fits, or every rate when the land size is not known */
export function ratesFor(s: Scheme, answers: Answers): Rate[] {
  const { facts } = factsFrom(answers);
  const fit = (s.rates ?? []).filter((r) => evalRule(r.when, facts) === true);
  return fit.length ? fit : s.rates ?? [];
}

export function contributionFor(s: Scheme, answers: Answers): number | null {
  const age = factsFrom(answers).facts.farmer_age_years;
  if (!s.contributionByAge || typeof age !== "number") return null;
  return s.contributionByAge.rupees[Math.floor(age) - s.contributionByAge.from] ?? null;
}

// ---------------------------------------------------------------- which question next
export interface NextQuestion {
  question: Question;
  /** schemes that some answer would settle at once, and schemes that need it at all */
  settles: string[]; touches: string[];
}
/** questions worth asking now, best first: only those that can still change a result */
export function questionQueue(answers: Answers, today: string, sample?: SampleLand | null, only?: string): NextQuestion[] {
  const open = evaluateAll(answers, today, sample).filter((r) => r.outcome === "ask" && (!only || r.scheme.id === only));
  const need = new Set(open.flatMap((r) => r.missing));
  return QUESTIONS
    .filter((q) => !isAnswered(q, answers) && applies(q, answers) && q.facts.some((f) => need.has(f)))
    .map((question) => {
      const touching = open.filter((r) => r.missing.some((f) => question.facts.includes(f)));
      const trials = possibleAnswers(question).map((p) => ({ ...answers, ...p }));
      const settles = touching.filter((r) => trials.some((a) => evaluate(r.scheme, a, today, sample).outcome !== "ask"));
      return { question, settles: settles.map((r) => r.scheme.id), touches: touching.map((r) => r.scheme.id) };
    })
    // private questions wait: a plainer one often makes them unnecessary
    .sort((a, b) => Number(!!a.question.sensitive) - Number(!!b.question.sensitive) || b.settles.length - a.settles.length || b.touches.length - a.touches.length);
}

/** questions already answered that a scheme's result rests on, for "change my answer" */
export function answersBehind(s: Scheme, today: string, answers: Answers): Question[] {
  const v = activeVersion(s, today);
  const used = new Set((v?.clauses ?? []).flatMap((c) => factsIn(c.rule)));
  return QUESTIONS.filter((q) => isAnswered(q, answers) && applies(q, answers) && q.facts.some((f) => used.has(f)));
}
