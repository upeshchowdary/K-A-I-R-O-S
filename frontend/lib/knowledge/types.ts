/**
 * The knowledge library's shapes (F06). A card answers: does this practice work, how strong is the
 * proof, where was it tested, how to do it, and when not to.
 *
 * Every sentence that carries a number is a `Line` with the ids of the sources it came from;
 * tests/unit/knowledge.test.ts fails on a number without a source.
 */
export type CropTag =
  | "paddy" | "chilli" | "cotton" | "groundnut" | "maize" | "blackgram" | "greengram" | "chickpea" | "redgram"
  | "turmeric" | "tomato" | "banana" | "mango" | "all";

/** the point in the season when the farmer acts */
export type StageTag = "before-sowing" | "nursery" | "early" | "flowering" | "ripening" | "harvest" | "storage" | "anytime";

/** fixed ladder, strongest first; the written criteria are STRENGTH_RULES in lib/knowledge/ladder.ts */
export type Strength = "many-trials" | "field-trials" | "farm-comparisons" | "expert-guidance" | "farmer-reports";

/** does it do what people say it does? */
export type Verdict = "works" | "depends" | "weak";

/** the nearest place it was tested, seen from an Andhra Pradesh farm */
export type TestedIn = "ap" | "similar" | "elsewhere";

export interface Line { t: string; s?: string[] }

export interface Finding extends Line {
  s: string[];
  /** what was counted: "56 studies", "89 farms", "one trial, 3 seasons" */
  size: string;
  where: string;
  /** the years of the study, or the year it was published when the paper read does not say */
  when: string;
}

export interface Step { when: string; t: string; s?: string[] }

export type SourceKind = "meta-analysis" | "trial" | "farm-study" | "survey" | "review" | "guideline" | "report";
export interface Source {
  id: string;
  kind: SourceKind;
  title: string;
  /** authors, or the organisation that published it */
  by: string;
  year: number;
  /** journal or publisher */
  in: string;
  url: string;
  doi?: string;
  licence: string;
  /** how much of it was read for this card */
  read: "full text" | "abstract";
  retrieved: string;
}

export interface Photo { src: string; alt: string; width: number; height: number; credit: string; licence: string; licenceUrl: string; page: string }

export interface Practice {
  id: string;
  title: string;
  crops: CropTag[];
  stages: StageTag[];
  /** extra words farmers search with; never shown */
  words: string[];
  verdict: Verdict;
  /** the one-sentence answer */
  answer: Line;
  strength: Strength;
  /** why the proof sits on that step of the ladder */
  why: Line;
  tested: { in: TestedIn; note: Line };
  findings: Finding[];
  steps: Step[];
  /** when not to do it */
  dont: Line[];
  risks: Line[];
  /** what to look for to know it worked */
  signs: Line[];
  cost: "low" | "medium" | "high";
  costNote: Line;
  /** an official fertiliser or soil-amendment amount, with its place; never a pesticide */
  amount?: Line & { place: string; s: string[] };
  /** what nobody has shown yet */
  unknown: Line[];
  /** the card touches pesticides: the page adds the label-and-officer rule */
  pesticide?: boolean;
  related: string[];
  /** a practice on the Grow page that goes further */
  grow?: string;
}
