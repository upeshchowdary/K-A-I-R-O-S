import type { PriceRow } from "../data";
/** Districts around the farm (Kothapalli, Krishna delta). A farmer's own district comes first once a real farm is connected. */
export const NEAR = ["Guntur", "NTR", "Krishna", "Palnadu", "Bapatla", "Eluru", "Prakasam", "West Godavari"];
/** "Tenali", from "Tenali APMC": the word people use. */
export const near = (r: Pick<PriceRow, "market">) => r.market.replace(/\s*\(.*?\)\s*/g, " ").replace(/\s*(APMC|AMC|Market|Mandi)\b.*$/i, "").trim();
export const isPaddy = (r: PriceRow) => /^paddy/.test(r.crop);
/** One row a mandi (its best ordinary price), best price first, farm's side of the state before the rest. */
export function paddyNear(rows: PriceRow[]): PriceRow[] { const best = new Map<string, PriceRow>(); for (const r of rows) if (isPaddy(r) && NEAR.includes(r.district)) { const b = best.get(r.id); if (!b || +r.modal > +b.modal) best.set(r.id, r); } return [...best.values()].sort((a, b) => +b.modal - +a.modal || NEAR.indexOf(a.district) - NEAR.indexOf(b.district)); }
/** "MTU 1001", from paddy-common.mtu-1001. Empty when the report names no variety. */
export function variety(r: Pick<PriceRow, "variety" | "crop">): string { const v = (r.variety ?? "").split(".").pop()!.replace(/-/g, " ").trim(); return !v || r.crop.startsWith(v) ? "" : v.replace(/\b(mtu|bpt|nlr|rnr|jgl|hmt)\b/gi, (m) => m.toUpperCase()).replace(/^./, (c) => c.toUpperCase()); }
