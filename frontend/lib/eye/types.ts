/**
 * Eye: one photo in, one reading out. The contract the page renders; the demo adapter and, later,
 * the FarmMargin `/api/v1/eye/scans` endpoint both return it (lib/data/eye.ts).
 *
 * Pipeline it mirrors (docs/frontend/EYE.md): browser quality gate -> router (what is this?) ->
 * leaf triage (M04, with abstention) or label reading (OCR -> rules -> government lists).
 * Nothing here gives a dose: the label on the pack and the agriculture officer do.
 */
import type { LText } from "@/lib/demo/types";

export type EyeKind = "leaf" | "pesticide" | "fertilizer";
export type QualityIssue = "blurry" | "dark" | "bright" | "small" | "label";

export interface Quality {
  ok: boolean;
  issues: QualityIssue[];
  /** variance of the Laplacian on a 256 px grey copy (higher = sharper) */
  sharpness: number;
  /** mean brightness 0..255 */
  luma: number;
  width: number;
  height: number;
}

/** How the router decided. `ask` = the two signals disagreed or were weak: the farmer picks. */
export interface Route { guess: EyeKind | "other"; confidence: number; ask: boolean }

export interface LeafGuess { label: string; name: LText; kind: "disease" | "pest_damage" | "healthy"; p: number }
export interface RegisteredActive { active: string; formulation?: string }

export interface LeafReading {
  kind: "leaf";
  crop: LText;
  /** ACCEPTED_TRIAGE: confident enough to name; UNCERTAIN: show the top guesses only; UNSUPPORTED: not a leaf it knows */
  decision: "ACCEPTED_TRIAGE" | "UNCERTAIN" | "UNSUPPORTED";
  guesses: LeafGuess[];
  /** what the named problem looks like, to compare with the plant */
  signs?: LText;
  steps: LText[];
  /** chemicals registered in India against this problem on this crop (CIB&RC), never a dose */
  registered: RegisteredActive[];
  registeredNone?: LText;
  /** one opinion only (a vision model): its own confidence is not calibrated, so no % is shown */
  singleOpinion?: boolean;
  /** the independent checks that agreed on this answer (e.g. two vision models); shown instead of a % */
  agreedBy?: string[];
  /** what the checks saw on the photo, in one sentence (a description of the photo, not advice) */
  seen?: LText;
  model: { id: string; version: string; trainedOn: LText };
}

/** What a pack label itself says, read by a vision model: shown only as "the label says", never as a checked fact. */
export interface LabelSays { product?: string; type?: string; uses?: string; maker?: string }

export type LegalStatus = "BANNED" | "REFUSED_REGISTRATION" | "WITHDRAWN" | "RESTRICTED" | "NOT_ON_LIST" | "UNKNOWN";

/** Mirrors the backend PesticideAnswer (src/farmmargin/application/pesticide_info.py). */
export interface PesticideReading {
  kind: "pesticide";
  composition: string | null;
  compositionConfirmed: boolean;
  categories: string[];
  usesStatus: "MATCHED" | "STRENGTH_NOT_MATCHED" | "NOT_FOUND";
  uses: { crop: string; targets: string }[];
  usesNote: LText;
  usesSourceUrl: string | null;
  usesAsOf: string;
  legalStatus: LegalStatus;
  restrictions: { chemical: string; status: LegalStatus; note: string | null }[];
  legalSourceUrl: string;
  legalAsOf: string;
  printedMrpPaise: number | null;
  expiresOn: string | null;
  expired: boolean | null;
  labelSays?: LabelSays;
  /** two independent readings of the label that contradict each other (pack.ts) */
  readingsDiffer?: string[];
}

export interface Nutrient { key: "N" | "P2O5" | "K2O" | "S" | "Zn"; pct: number }

export interface FertilizerReading {
  kind: "fertilizer";
  product: LText;
  grade: Nutrient[];
  /** pack size read from the label, kg; null when not readable */
  packKg: number | null;
  /** the grade is one the Fertiliser Control Order notifies (exact match on the printed grade) */
  fcoGrade: boolean;
  roles: { key: Nutrient["key"]; text: LText }[];
  timing: LText[];
  printedMrpPaise: number | null;
  expiresOn: string | null;
  labelSays?: LabelSays;
  /** a second, independent reading found the same grade */
  gradeConfirmed?: boolean;
  /** two independent readings of the grade that contradict each other (pack.ts) */
  readingsDiffer?: string[];
}

export interface UnclearReading { kind: "unclear"; issues: QualityIssue[] }
export interface OtherReading { kind: "other" }

export type EyeAnswer = LeafReading | PesticideReading | FertilizerReading | UnclearReading | OtherReading;
export interface EyeReading { answer: EyeAnswer; route: Route; quality: Quality }

/** A sample the demo can read without a photo. */
export interface EyeSample { id: string; title: LText; kind: EyeKind | "unclear" }
