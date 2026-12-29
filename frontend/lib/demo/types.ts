/**
 * Demo data contracts (frontend-only). These are NOT backend API schemas — they are a typed
 * local adapter shape designed so a future integration replaces DemoRepository, not pages.
 * See docs/frontend/DEMO_DATA_CONTRACT.md.
 */
import type { Paise } from "../format";
import type { Locale } from "../i18n/types";

export type LText = { en: string; te?: string; hi?: string };
export const lt = (t: LText | string | undefined, l: Locale): string =>
  t === undefined ? "" : typeof t === "string" ? t : t[l] ?? t.en;

export type ResultStatus =
  | "ok" | "stale" | "partial" | "unavailable" | "unsupported" | "insufficient"
  | "empty" | "error" | "offline" | "denied" | "conflict" | "delayed" | "loading";

export interface SourceRef {
  id: string;
  name: LText;
  kind: "sample-official" | "sample-observation" | "farmer-record" | "model-estimate" | "reviewed-guidance" | "synthetic-rule" | "official-link";
  /** only verified public URLs (e.g. https://www.myscheme.gov.in/) — never invented */
  url?: string;
  note?: LText;
}

/** Envelope every repository read returns (M§7). */
export interface Result<T> {
  status: ResultStatus;
  data: T | null;
  source?: SourceRef;
  asOf?: string;
  expiresAt?: string;
  freshness?: "current" | "stale" | "expired";
  support?: "supported" | "assumed" | "unsupported";
  assumptions?: LText[];
  missingFacts?: LText[];
  uncertainty?: LText;
  demoOnly: true;
}

// ----------------------------------------------------------------- farm (F01)
export type CropStage = "fallow" | "nursery" | "transplanting" | "tillering" | "panicle" | "flowering" | "grain-fill" | "mature" | "harvested" | "sown";
export interface Farm { id: string; name: LText; village: LText; district: LText; farmerName: LText; fieldIds: string[]; seasonIds: string[]; kind: "main" | "small" | "empty" }
export interface Field {
  id: string; farmId: string; name: LText;
  areaAcres: number; /** original unit as recorded by the farmer */
  recordedAreaUnit: "acre";
  geometryVersion: number; geometryUpdated: string;
  crop: LText | null; variety: LText | null; stage: CropStage; sowDate?: string; transplantDate?: string;
  seasonId: string; irrigation: LText; soilType: LText; quality: "good" | "fair" | "poor";
  lastObservation?: string;
  /** a field marked on the map: its real corners, longitude first */
  ring?: [number, number][];
  /** the farmer has not said yet what grows here; an empty `crop` then means "not known", not "nothing" */
  untold?: boolean;
}
export interface Season { id: string; farmId: string; name: LText; start: string; end: string; status: "active" | "closed" | "planned"; crop: LText }
export type IndexQuality = "valid" | "stale" | "cloudy" | "insufficient";
export interface IndexObservation {
  id: string; fieldId: string; index: "NDVI" | "NDMI"; date: string; value: number | null; range?: [number, number];
  sensor: string; resolutionM: number; coveragePct: number; quality: IndexQuality;
}
export interface SoilRecord {
  id: string; fieldId: string; kind: "lab-sample" | "farmer-observation" | "coarse-estimate";
  property: LText; value: string; unit: string; depthCm: string; date: string; source: SourceRef; uncertainty?: LText;
}
export interface Observation { id: string; fieldId: string; date: string; recordedAt: string; type: LText; value: string; unit?: string; source: "farmer" | "sample-sensor" | "sample-satellite"; note?: LText; correctionOf?: string }
export interface FarmTask {
  id: string; fieldId: string; title: LText; reason: LText; due: string; status: "todo" | "done" | "snoozed";
  basis: "crop-calendar" | "weather" | "observation"; source: SourceRef; priority: "high" | "normal";
}
export interface WeatherDay {
  date: string; issued: string; validFrom: string; validTo: string; kind: "forecast" | "observation";
  rainMm: number | null; rainProbPct?: number; tMinC: number | null; tMaxC: number | null; windKmh?: number; resolutionKm: number;
}
export interface WeatherWarning { id: string; title: LText; body: LText; issued: string; validTo: string; level: "advisory" | "watch" | "warning"; source: SourceRef }

// ----------------------------------------------------------------- markets (F04/F08)
export interface Market { id: string; name: LText; district: LText; distanceKm: number; lonlat: [number, number] }
export interface PriceObs { date: string; status: "reported" | "closed" | "not-reported"; min?: Paise; modal?: Paise; max?: Paise; arrivalsT?: number }
export interface PriceForecast { issued: string; horizonDays: number; points: { date: string; p10: Paise; p50: Paise; p90: Paise }[]; method: LText }
export interface Bid { id: string; buyer: LText; price: Paise; qtyQ: number; validTo: string; grade: string; note: LText }
export interface SupplyRegion {
  id: string; name: LText; ring: [number, number][]; cropAreaHa: [number, number] | null; yieldTPerHa: [number, number] | null;
  productionT: [number, number] | null; arrivalsT: [number, number] | null;
  pressure: "HIGH_PRESSURE" | "NORMAL_RANGE" | "LOW_PRESSURE" | "INSUFFICIENT_EVIDENCE"; demandKnown: false | true;
  confidence: "low" | "medium"; release: string; caveat: LText;
}

// ----------------------------------------------------------------- money (F07)
export type LedgerKind = "expense" | "sale" | "loan-receipt" | "loan-repayment" | "subsidy";
export type LedgerBasis = "actual" | "planned" | "committed";
export interface LedgerEntry {
  id: string; seasonId: string; date: string; kind: LedgerKind; basis: LedgerBasis; category: string;
  description: LText; amount: Paise; qty?: number; unit?: string; proof: "verified-receipt" | "reported" | "none";
  status: "draft" | "posted" | "reversed" | "reversal"; reversalOf?: string; reversedBy?: string; counterparty?: LText;
}

// ----------------------------------------------------------------- inputs (F03/F05)
export interface Product {
  id: string; name: LText; formulation: string; packG: number; registration: "verified-sample" | "not-found" | "ambiguous";
  restriction: "ALLOW" | "DENY" | "UNKNOWN" | "REVIEW_REQUIRED"; restrictionNote: LText; category: "fertiliser" | "seed" | "crop-protection";
}
export interface Quote {
  id: string; productId: string; seller: LText; packG: number; packs: number; price: Paise; delivery: Paise;
  validTo: string; terms: LText; quality: string; comparable: boolean; reasonNotComparable?: LText;
}
export interface InventoryItem { productId: string; onHandG: number; committedG: number; requiredG: number; asOf: string }

// ----------------------------------------------------------------- actions (F10)
export type ActionState = "PREVIEWED" | "APPROVED" | "QUEUED" | "SUBMITTING" | "SUBMITTED" | "PARTIALLY_CONFIRMED" | "CONFIRMED" | "FAILED" | "RECONCILIATION_REQUIRED" | "RECONCILED" | "CANCELLED" | "EXPIRED";
