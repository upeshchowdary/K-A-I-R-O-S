/**
 * Official money figures per acre, from data/grow/economics.json (every number with its source):
 * - price: Minimum Support Price (PIB/CACP, latest kharif and rabi seasons) or the sugarcane FRP;
 * - yield: Andhra Pradesh state average, 3 years, by season where published (AP DES);
 * - cost: CACP projected cost of production for Andhra Pradesh, per quintal, turned into cost per
 *   acre at the yield CACP used for that projection (A2+FL = paid-out cost plus family labour;
 *   C2 = all costs including the value of own land and capital).
 * Information for the farmer, not a ranking input: crops without an MSP (chilli, onion, turmeric)
 * would otherwise be buried for lack of an official price. A dry-year yield cut on this field uses
 * FAO-33's yield response factor Ky where it is known.
 */
import econRaw from "@/data/grow/economics.json";
import type { CropId, Season, SourceLink } from "./types";

const HA_PER_ACRE = 0.40468564224;
const QTL_PER_HA_TO_ACRE = HA_PER_ACRE; // q/ha × ha/acre = q/acre

interface RawYield { years: string; kgPerHa: number; byYear?: Record<string, number>; kharifByYear?: Record<string, number>; rabiByYear?: Record<string, number>; src: string }
/** per quintal at CACP's yield (CACP crops), or per hectare as published (crops CACP does not cost) */
interface RawCost { season: string; a2flRsPerQuintal?: number; c2RsPerQuintal?: number; cacpYieldQtlPerHa?: number; a2flRsPerHa?: number; c2RsPerHa?: number; ownYieldQtlPerHa?: number; farmsSampled?: number; state?: string; src: string }
interface RawPrice { season: string; rsPerQuintal: number; src: string }
const E = econRaw as unknown as {
  sources: Record<string, { title: string; url: string; year?: number }>;
  msp: Record<string, RawPrice>; frp: Record<string, RawPrice & { recoveryPct?: number }>;
  cost: Record<string, RawCost>; yield: Record<string, RawYield>;
};

export interface MoneyRead {
  price: { rsPerQuintal: number; label: string } | null;
  yieldQPerAcre: number | null;
  yieldLabel: string | null;
  grossRs: number | null;
  costA2flRs: number | null;
  costC2Rs: number | null;
  marginA2flRs: number | null;
  marginC2Rs: number | null;
  breakEvenQPerAcre: number | null;
  /** crops without an MSP: the price per quintal that just pays the cost, at the cost study's own yield */
  breakEvenRsPerQ: number | null;
  /** which cost the break-even price covers */
  breakEvenBasis: "a2fl" | "c2" | null;
  /** expected yield cut in a dry year on this field (FAO-33 Ky), percent */
  dryYearCutPct: number | null;
  sources: SourceLink[];
  notes: string[];
}

const mean = (o: Record<string, number> | undefined) => {
  const v = Object.values(o ?? {}).filter((x) => Number.isFinite(x) && x > 0);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const round100 = (n: number) => Math.round(n / 100) * 100;
const src = (id: string | undefined): SourceLink[] => (id && E.sources[id] ? [{ title: E.sources[id]!.title, url: E.sources[id]!.url, year: E.sources[id]!.year }] : []);

export function moneyFor(crop: CropId, season: Season, opts: { dryCoverPct?: number | null; ky?: number | null; irrigated: boolean } = { irrigated: true }): MoneyRead | null {
  const y = E.yield[crop];
  const msp = E.msp[crop];
  const frp = E.frp[crop];
  const cost = E.cost[crop];
  if (!y && !msp && !frp) return null;
  const notes: string[] = [];
  const sources: SourceLink[] = [];

  // yield: the season's own 3-year mean where published, else all seasons
  let kgHa: number | null = null;
  let yieldLabel: string | null = null;
  if (crop === "cotton" && cost?.cacpYieldQtlPerHa) {
    // AP DES publishes cotton as lint; MSP and cost are per quintal of kapas, so use CACP's kapas yield
    kgHa = cost.cacpYieldQtlPerHa * 100;
    yieldLabel = `CACP sample-farm kapas yield (${cost.season})`;
    notes.push("Cotton yield is CACP's sample-farm kapas yield: the state average is published as lint, which does not match the kapas MSP.");
    sources.push(...src(cost.src));
  } else if (y) {
    const seasonal = season === "kharif" ? mean(y.kharifByYear) : mean(y.rabiByYear);
    kgHa = seasonal ?? y.kgPerHa;
    yieldLabel = `Andhra Pradesh average, ${y.years}${seasonal ? `, ${season === "kharif" ? "kharif" : "rabi"}` : ""}`;
    sources.push(...src(y.src));
  }
  const yieldQPerAcre = kgHa != null ? Math.round((kgHa / 100) * QTL_PER_HA_TO_ACRE * 10) / 10 : null;

  const p = msp ?? frp ?? null;
  const price = p ? { rsPerQuintal: p.rsPerQuintal, label: `${msp ? "MSP" : "FRP"} ${p.season}` } : null;
  if (p) sources.push(...src(p.src));
  if (frp && "recoveryPct" in frp && frp.recoveryPct) notes.push(`FRP is for ${frp.recoveryPct}% sugar recovery; mills pay more or less by your cane's recovery.`);
  if (!p) notes.push("No support price for this crop: check today's price at your mandi.");

  const grossRs = price && yieldQPerAcre != null ? round100(price.rsPerQuintal * yieldQPerAcre) : null;
  let costA2flRs: number | null = null, costC2Rs: number | null = null;
  if (cost?.cacpYieldQtlPerHa) {
    const qAcre = cost.cacpYieldQtlPerHa * QTL_PER_HA_TO_ACRE;
    if (cost.a2flRsPerQuintal) costA2flRs = round100(cost.a2flRsPerQuintal * qAcre);
    if (cost.c2RsPerQuintal) costC2Rs = round100(cost.c2RsPerQuintal * qAcre);
    if (!sources.some((s) => s.url === E.sources[cost.src]?.url)) sources.push(...src(cost.src));
  } else if (cost) {
    // a cost study published per hectare (DES cost of cultivation scheme, ANGRAU surveys)
    if (cost.a2flRsPerHa) costA2flRs = round100(cost.a2flRsPerHa * HA_PER_ACRE);
    if (cost.c2RsPerHa) costC2Rs = round100(cost.c2RsPerHa * HA_PER_ACRE);
    notes.push(`Cost: ${cost.season}${cost.state && cost.state !== "Andhra Pradesh" ? `, ${cost.state}` : ""} cost study${cost.farmsSampled ? ` of only ${cost.farmsSampled} farms` : ""}; prices have risen since, so today's cost is higher.`);
    if (!sources.some((s) => s.url === E.sources[cost.src]?.url)) sources.push(...src(cost.src));
  }
  const marginA2flRs = grossRs != null && costA2flRs != null ? grossRs - costA2flRs : null;
  const marginC2Rs = grossRs != null && costC2Rs != null ? grossRs - costC2Rs : null;
  const breakEvenQPerAcre = price && costA2flRs != null ? Math.round((costA2flRs / price.rsPerQuintal) * 10) / 10 : null;

  // break-even price at the cost study's own yield (cost rises with yield, so the two belong together)
  let breakEvenRsPerQ: number | null = null, breakEvenBasis: MoneyRead["breakEvenBasis"] = null;
  if (!price && cost && !cost.cacpYieldQtlPerHa) {
    const perHa = cost.a2flRsPerHa ?? cost.c2RsPerHa;
    const q = cost.ownYieldQtlPerHa ?? (kgHa != null ? kgHa / 100 : null);
    if (perHa && q) { breakEvenRsPerQ = round100(perHa / q); breakEvenBasis = cost.a2flRsPerHa ? "a2fl" : "c2"; }
  }

  let dryYearCutPct: number | null = null;
  if (!opts.irrigated && opts.ky != null && opts.dryCoverPct != null) {
    const rel = Math.max(0, Math.min(1, 1 - opts.ky * (1 - Math.min(100, opts.dryCoverPct) / 100)));
    dryYearCutPct = Math.round((1 - rel) * 100);
  }
  return { price, yieldQPerAcre, yieldLabel, grossRs, costA2flRs, costC2Rs, marginA2flRs, marginC2Rs, breakEvenQPerAcre, breakEvenRsPerQ, breakEvenBasis, dryYearCutPct, sources, notes };
}
