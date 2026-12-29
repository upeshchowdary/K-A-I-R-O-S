/**
 * Should I buy this, at this price? Four seals (product, rules, need, price) and one answer out of seven.
 * Pure and fail-closed: the answer is "passes" only when all four seals have closed. What was not written down is
 * never taken as zero: a blank or a ₹0 price leaves the price seal open.
 * The order of the answers is the backend's own (domain/procurement/decision.py).
 */
import { paisePerKg, parseRupees, type Paise } from "@/lib/format";

export type Answer = "BLOCKED_RESTRICTION" | "UNKNOWN_IDENTITY" | "INSUFFICIENT_EVIDENCE" | "REVIEW_REQUIRED" | "PRICE_ALERT" | "POTENTIALLY_DUPLICATE" | "PASS_CHECKS";
const ORDER: Answer[] = ["BLOCKED_RESTRICTION", "UNKNOWN_IDENTITY", "INSUFFICIENT_EVIDENCE", "REVIEW_REQUIRED", "PRICE_ALERT", "POTENTIALLY_DUPLICATE"];
export type SealId = "product" | "rules" | "need" | "price";
export type SealState = "good" | "look" | "stop" | "open";
/** A value inside a sentence: words, a weight in grams (or millilitres) or money in paise. */
export type Val = string | { g: number } | { p: number };
export interface Seal { id: SealId; state: SealState; why: string; v: Record<string, Val> }

/** What is known about the product, from the sample list or from a pack the Eye has read. */
export interface Known { /** read from a photo instead of found on the sample list */ photo?: boolean; found: "yes" | "once" | "no"; rule: "ALLOW" | "DENY" | "BANNED" | "UNKNOWN" | "REVIEW_REQUIRED" }
/** What the farmer wrote. `null` means not written, never zero. `mrp` is the price printed on one pack; `expires` is a month, 2027-03. */
export interface Ask { packG: number | null; packs: number | null; price: Paise | null; delivery: Paise | null; mrp: Paise | null; expires: string | null; credit?: boolean }
export interface Offer { shop: string; perKg: Paise }
/** The farm around the purchase: what is still short, the other shops' prices, the same bill seen before. */
export interface Around { shortG: number | null; today: string; offers: Offer[]; seen: { what: string; day: string } | null }
export interface Result { answer: Answer; all: Answer[]; seals: Seal[]; buyingG: number | null; total: Paise | null; perKg: Paise | null; best: Offer | null; extra: Paise | null }

/** Up to 5% above the best shop is the same price; under 70% of it is too good to be true. */
export const HIGH = 105, LOW = 70;

export function judge(known: Known, ask: Ask, around: Around): Result {
  const found = new Set<Answer>();
  const seals: Seal[] = [];
  const put = (id: SealId, state: SealState, why: string, v: Record<string, Val> = {}, answer?: Answer) => { seals.push({ id, state, why, v }); if (answer) found.add(answer); };

  if (known.found === "no") put("product", "stop", "unknown", {}, "UNKNOWN_IDENTITY");
  else if (known.found === "once") put("product", "look", "once", {}, "REVIEW_REQUIRED");
  else put("product", "good", known.photo ? "twice" : "known");

  const late = ask.expires !== null && ask.expires < around.today.slice(0, 7);
  if (late) put("rules", "stop", "late", { month: ask.expires! }, "BLOCKED_RESTRICTION");
  else if (known.rule === "BANNED") put("rules", "stop", "banned", {}, "BLOCKED_RESTRICTION");
  else if (known.found === "no") put("rules", "open", "ruleless");
  else if (known.rule === "DENY") put("rules", "stop", "denied", {}, "BLOCKED_RESTRICTION");
  else if (known.rule === "ALLOW") put("rules", "good", "allowed");
  else if (known.rule === "REVIEW_REQUIRED") put("rules", "look", "ruleReview", {}, "REVIEW_REQUIRED");
  else put("rules", "open", "ruleUnknown", {}, "INSUFFICIENT_EVIDENCE");

  const whole = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n > 0;
  const buyingG = whole(ask.packG) && whole(ask.packs) ? ask.packG * ask.packs : null;
  const short = around.shortG;
  if (around.seen) put("need", "look", "seen", { what: around.seen.what, day: around.seen.day }, "POTENTIALLY_DUPLICATE");
  else if (buyingG === null) put("need", "open", "weightless", {}, "INSUFFICIENT_EVIDENCE");
  else if (short === null) put("need", "open", "needUnknown", {}, "INSUFFICIENT_EVIDENCE");
  else if (short <= 0) put("need", "look", "enough", {}, "POTENTIALLY_DUPLICATE");
  // whole packs often bring a little more than the need: only a pack that could stay in the shop is too much
  else if (buyingG - ask.packG! >= short) put("need", "look", "over", { n: { g: buyingG }, short: { g: short } }, "REVIEW_REQUIRED");
  else if (buyingG < short) put("need", "good", "part", { n: { g: buyingG }, left: { g: short - buyingG } });
  else put("need", "good", "full", { short: { g: short } });

  const best = around.offers.reduce<Offer | null>((a, o) => (!a || o.perKg < a.perKg ? o : a), null);
  const priced = ask.price !== null && ask.price > 0;
  const total = priced && ask.delivery !== null ? ((ask.price! + ask.delivery) as Paise) : null;
  const perKg = total !== null && buyingG !== null ? paisePerKg(total, buyingG) : null;
  const extra = perKg !== null && best && perKg > best.perKg ? (Math.round(((perKg - best.perKg) * buyingG!) / 1000) as Paise) : null;
  // a bill that is in the ledger already is paid: that is the answer, not a missing price
  const lacking: Answer | undefined = around.seen ? undefined : "INSUFFICIENT_EVIDENCE";
  if (!priced) put("price", "open", "priceless", {}, lacking);
  else if (ask.mrp !== null && ask.mrp > 0 && whole(ask.packs) && ask.price! > ask.mrp * ask.packs) put("price", "look", "overMrp", { mrp: { p: ask.mrp }, over: { p: ask.price! - ask.mrp * ask.packs } }, "PRICE_ALERT");
  else if (ask.delivery === null) put("price", "open", "deliveryless", {}, lacking);
  else if (perKg === null) put("price", "open", "weightlessPrice", {}, lacking);
  else if (!best) put("price", "open", "lonely", { mine: { p: perKg } }, lacking);
  else if (perKg * 100 > best.perKg * HIGH) put("price", "look", ask.credit ? "highCredit" : "high", { mine: { p: perKg }, best: { p: best.perKg }, shop: best.shop, extra: { p: extra! } }, "PRICE_ALERT");
  else if (perKg * 100 < best.perKg * LOW) put("price", "look", "low", { mine: { p: perKg }, best: { p: best.perKg }, shop: best.shop }, "REVIEW_REQUIRED");
  else put("price", "good", "fair", { mine: { p: perKg }, best: { p: best.perKg }, shop: best.shop });

  const all = ORDER.filter((a) => found.has(a));
  const answer = all[0] ?? (seals.every((x) => x.state === "good") ? "PASS_CHECKS" : "INSUFFICIENT_EVIDENCE");
  return { answer, all: all.length ? all : [answer], seals, buyingG, total, perKg, best, extra };
}

// ---- the form: what a person typed, and what is wrong with it
export type SizeUnit = "g" | "kg" | "ml" | "l";
export interface Form { productId: string; other: string; size: string; unit: SizeUnit; packs: string; price: string; noPrice: boolean; delivery: string; mrp: string; expires: string; credit: boolean; need: string; invoice?: string; billId?: string; shop?: string; day?: string }
export const BLANK: Form = { productId: "", other: "", size: "", unit: "g", packs: "1", price: "", noPrice: false, delivery: "0", mrp: "", expires: "", credit: false, need: "" };

/** A weight as typed ("1.5", kg) in whole grams or millilitres. Null when it is not a weight. */
export function grams(size: string, unit: SizeUnit): number | null {
  const s = size.trim();
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(s)) return null;
  const [a, b = ""] = s.split(".");
  const n = unit === "kg" || unit === "l" ? Number(a) * 1000 + Number(b.padEnd(3, "0")) : b ? NaN : Number(a);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
/** More than any farm buys at once: 100 tonnes, one crore rupees. Beyond it a figure is a slip of the finger. */
export const MOST_G = 1e8, MOST_PAISE = 1e9;
export const wholePacks = (s: string): number | null => (/^[1-9]\d{0,2}$/.test(s.trim()) ? Number(s) : null);
/** A month as the browser gives it, 2027-03, or nothing. */
export const monthOr = (s: string): string | null => (/^20\d{2}-(0[1-9]|1[0-2])$/.test(s) ? s : null);

export type Slip = "product" | "other" | "size" | "packs" | "price" | "delivery" | "mrp" | "expires" | "need";
/** Reads the form. Every mistake is named; `ask` never turns a blank into a zero. */
export function readForm(f: Form, /** the product is a liquid; undefined when nobody knows */ liquid?: boolean): { ask: Ask; needG: number | null; wrong: Partial<Record<Slip, string>> } {
  const wrong: Partial<Record<Slip, string>> = {};
  if (!f.productId) wrong.product = "product";
  if (f.productId === "other" && f.other.trim().length < 2) wrong.other = "other";
  const packG = grams(f.size, f.unit), packs = wholePacks(f.packs);
  if (packG === null) wrong.size = f.size.trim() ? "sizeBad" : "size";
  if (packs === null) wrong.packs = "packs";
  if (packG !== null && packG * (packs ?? 1) > MOST_G) wrong.size = "tooMuch";
  // a kilo and a litre are never held against each other
  else if (packG !== null && liquid !== undefined && liquid !== (f.unit === "ml" || f.unit === "l")) wrong.size = liquid ? "litres" : "kilos";
  const amount = (s: string) => (s.trim() === "" ? null : parseRupees(s));
  const price = f.noPrice ? null : amount(f.price), delivery = amount(f.delivery), mrp = amount(f.mrp);
  if (!f.noPrice) { if (f.price.trim() === "") wrong.price = "price"; else if (price === null) wrong.price = "priceBad"; else if (price === 0) wrong.price = "priceZero"; }
  if (delivery === null && !f.noPrice) wrong.delivery = f.delivery.trim() === "" ? "delivery" : "priceBad";
  if (f.mrp.trim() !== "" && (mrp === null || mrp === 0)) wrong.mrp = "priceBad";
  for (const [k, p] of [["price", price], ["delivery", f.noPrice ? null : delivery], ["mrp", mrp]] as const) if (p !== null && p > MOST_PAISE) wrong[k] = "priceBig";
  if (f.expires.trim() !== "" && monthOr(f.expires) === null) wrong.expires = "expires";
  const needG = f.need.trim() === "" ? null : grams(f.need, f.unit);
  if (f.need.trim() !== "" && needG === null) wrong.need = "sizeBad"; else if (needG !== null && needG > MOST_G) wrong.need = "tooMuch";
  return { ask: { packG, packs, price: price || null, delivery, mrp: mrp || null, expires: monthOr(f.expires), credit: f.credit }, needG, wrong };
}
