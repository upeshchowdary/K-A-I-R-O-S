/** Shapes of data/schemes/*.json. The rules are data: nothing in the app writes or guesses one. */
import type { LText } from "@/lib/demo/types";

export type Tri = true | false | null; // null = we do not know
export type FactValue = string | number | boolean;
export type Facts = Record<string, FactValue | undefined>;

export type Rule =
  | { op: "AND" | "OR"; args: Rule[] }
  | { op: "NOT"; arg: Rule }
  | { op: "EQ"; fact: string; value: FactValue }
  | { op: "IN"; fact: string; values: FactValue[] }
  | { op: "LTE" | "GTE"; fact: string; value: number; unit: "ha" | "years" };

/** a short exact quote from an official text, with the page and paragraph it stands on */
export interface Cite { source: string; quote: string; page?: number; where?: string }
export interface Line { text: LText; cites: Cite[]; /** last day this line was true, when the text itself has ended */ ended?: string }
export interface Clause {
  id: string; kind: "must" | "exclusion"; text: LText; rule: Rule; cites: Cite[];
  /** the kinds of land holding (land_tenure) this rule is about: nobody else is shown it */
  onlyFor?: string[];
  /** why this rule says no, and what the farmer can do about it */
  no: LText; fix?: LText;
  /** answers for which the official text gives no clear yes or no: only the office can settle them, and `text` says why */
  open?: { when: Rule; text: LText };
  /** where the official text leaves room, how we read it: a reviewer should look here first */
  reading?: LText;
}
export interface RuleVersion { id: string; from: string; to: string | null; clauses: Clause[]; gives?: Line[] }
export type HelpKind = "cash" | "loan" | "insurance" | "equipment" | "pension" | "papers" | "selling";
export interface Rate extends Line { when: Rule }
export interface Scheme {
  id: string; mode: "checked" | "info"; kind: HelpKind;
  name: string; title: LText; summary: LText; runBy: LText;
  gives: Line[]; rates?: Rate[]; versions: RuleVersion[];
  /** information only: why there is no yes or no */
  why?: LText;
  caution?: LText; cautionCite?: Cite;
  people: (Line & { who: string })[]; papers: Line[]; apply: Line[];
  helpline?: { number: string; text: LText; cites: Cite[] };
  links: { label: LText; url: string }[];
  /** usual last days to join, each year (month-day) */
  days: { season: LText; monthDay: string }[]; daysCite?: Cite;
  unread: LText[]; unreadCites?: Cite[];
  contributionByAge?: { from: number; rupees: number[]; cite: Cite };
}
export interface Source {
  title: string; publisher: string; date: string | null; kind: string;
  /** set when the central text was read from another office's copy */
  copy?: string;
  url: string; sha256: string; readOn: string;
}

export interface Option { value: string; label: LText }
export interface Question {
  id: string; kind: "choice" | "yesno" | "number" | "who" | "rare"; facts: string[];
  ask: LText; help: LText; options?: Option[]; unit?: "acres" | "years"; min?: number; max?: number; step?: number;
  sensitive?: boolean; onlyIf?: Record<string, FactValue[]>;
  items?: { id: string; who: boolean; label: LText }[];
}
/** what the farmer answered, by question id. Kept on the phone. "unsure" is an answer, never a yes or a no. */
export type Answers = Record<string, string | boolean | undefined>;
export const UNSURE = "unsure";
