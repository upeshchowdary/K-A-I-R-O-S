/**
 * Every figure the overview states, with where it came from. Scenes read figures from here, never from their own source.
 * Sample figures come from the same demo adapter the app uses.
 */
import { LEDGER_SEED } from "@/lib/demo/money";

export type Kind = "live" | "sample" | "estimate" | "none" | "official";
export interface Fact { value: number; unit: string; kind: Kind; source: string }

/** Common paddy, kharif marketing season 2026-27. Cabinet decision, 13 May 2026 (PIB PRID 2260617). */
export const SUPPORT_PRICE: Fact = { value: 2441, unit: "₹ a quintal", kind: "official", source: "Government of India support price, 2026–27" };
/** MTU 1010, 23.0 g per thousand grains (Raichur trial, agronomyjournals.com 2024, 7(6)-102). */
export const GRAINS_PER_KG = 1_000_000 / 23;
export const rupeesForGrains = (n: number) => (n / GRAINS_PER_KG / 100) * SUPPORT_PRICE.value;
/** The rendered heap: 465 litres at 570 kg a cubic metre. */
export const HEAP_KG = 265;
export const HEAP_GRAINS = HEAP_KG * GRAINS_PER_KG;

const actual = LEDGER_SEED.filter((e) => e.seasonId === "ssn-kharif-2026" && e.basis === "actual");
const total = (f: (e: (typeof LEDGER_SEED)[number]) => boolean) => actual.filter(f).reduce((a, e) => a + e.amount, 0) / 100;
const LABEL: Record<string, string> = { inputs: "Seed, fertiliser and spray", labour: "Labour", irrigation: "Water and diesel", transport: "Transport to the mandi", interest: "Loan interest" };
/** The sample farm's kharif 2026: what came in, what went out, what was kept. Rupees. */
export const SEASON = {
  sold: total((e) => e.kind === "sale"),
  quintals: actual.filter((e) => e.kind === "sale").reduce((a, e) => a + (e.qty ?? 0), 0),
  costs: Object.entries(LABEL).map(([id, label]) => ({ id, label, rupees: total((e) => e.kind === "expense" && e.category === id) })),
  get kept() { return this.sold - this.costs.reduce((a, c) => a + c.rupees, 0); },
};

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
export const rupee = (n: number) => `₹${inr.format(Math.round(n))}`;
export const count = (n: number) => inr.format(Math.round(n));
