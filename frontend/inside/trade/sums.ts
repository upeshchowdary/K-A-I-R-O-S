/** The sums of the Markets and Money pages, without a screen: integer paise in, plain figures out, so each can be checked on its own. */
import { addDays, dayIN } from "@/grain/app/now";
import type { LedgerEntry } from "@/lib/demo/types";
import { netProceeds, type HarvestOption } from "@/lib/demo/markets";
import { divRound, type Paise } from "@/lib/format";

/** Written by the farmer, by hand or through the assistant, and not part of the sample farm. */
export const own = (id: string) => /^led-(own|ai)-/.test(id);
/** When the farmer wrote an entry down; the moment is part of its name. */
export const madeAt = (id: string) => (own(id) ? Number.parseInt(id.split("-")[2] ?? "", 36) || 0 : 0);
export const newId = (at: number) => `led-own-${at.toString(36)}`;
export const brings = (kind: LedgerEntry["kind"]) => kind === "sale" || kind === "loan-receipt" || kind === "subsidy";
export const signed = (e: LedgerEntry) => (brings(e.kind) ? 1 : -1) * e.amount;
/** The sample's notes in brackets stay out of titles; the farmer's own words are left as written. */
export const titleOf = (e: LedgerEntry) => (own(e.id) ? e.description.en : e.description.en.replace(/\s*[(—].*$/, ""));

/** What the buyer kept back from a sale is written as a cost of its own, tied to the sale by its name. */
export const cutOf = (id: string) => `${id}-cut`;
export const isCut = (id: string) => id.endsWith("-cut");

/** "12.5" as whole hundredths, so that no weight is ever rounded on the way. */
export const hundredths = (text: string) => { const m = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.replace(/[,\s]/g, "")); return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null; };
/** A sale in the farmer's own words: so many bags or quintals, at a price for a bag, a quintal or the whole lot. A bag is 75 kg, three quarters of a quintal. */
export function saleSum(qty: number, unit: "bag" | "q", price: number, per: "bag" | "q" | "all") {
  const gross = per === "all" ? price : per === unit ? divRound(qty * price, 100) : per === "bag" ? divRound(qty * 4 * price, 300) : divRound(qty * 3 * price, 400);
  const quintal = unit === "q" ? qty : divRound(qty * 3, 4), bags = unit === "bag" ? qty : divRound(qty * 4, 3);
  return { gross, quintal, bags, perQ: quintal ? divRound(gross * 100, quintal) : 0, perBag: bags ? divRound(gross * 100, bags) : 0 };
}

/** Too much for one sale: past this the sum would no longer be exact. Always a slip of the finger. */
export const fits = (qty: number, price: number, per: "bag" | "q" | "all") => per === "all" || qty * price * 4 <= Number.MAX_SAFE_INTEGER;
/** The weight of a sale in quintals, as it is kept. Half a bag is 0.375 quintal, so three places are needed to get the same bags back. */
export const quintals = (qty: number, unit: "bag" | "q") => (unit === "q" ? qty / 100 : (qty * 3) / 400);
/** A kept weight, back in the form: in quintals, or in bags where only those come out even. */
export function asTyped(quintal: number): { qty: string; unit: "bag" | "q" } {
  const cq = Math.round(quintal * 10_000) / 100;
  return Number.isInteger(cq) ? { qty: String(cq / 100), unit: "q" } : { qty: String(Math.round((quintal * 400) / 3) / 100), unit: "bag" };
}

export interface Block { id: string; value: number }
/** How many whole lines each block gets when every line is worth `unit`. The lines always add up to the lines of the total, so nothing is lost to rounding. */
export function countLines(blocks: Block[], unit: number): number[] {
  let sum = 0, used = 0;
  return blocks.map((b) => { sum += b.value; const upTo = Math.round(sum / unit), n = upTo - used; used = upTo; return n; });
}
/** The costs in their order, and from where on no sale has paid them back yet. Before the first sale nothing is split. */
export function paidBack(parts: { id: string; value: number; sure: number }[], sold: number) {
  const out: { id: string; value: number; sure: number; look: "gone" | "short" }[] = [];
  let room = sold;
  for (const p of parts) {
    const back = sold > 0 ? Math.max(0, Math.min(p.value, room)) : p.value;
    room -= back;
    if (back > 0) out.push({ id: p.id, value: back, sure: p.sure, look: "gone" });
    if (back < p.value) out.push({ id: p.id, value: p.value - back, sure: p.value, look: "short" });
  }
  return out;
}
/** A round worth for one line: small sums in small lines, large ones never in more than 200. */
/** The season a page opens on. On their own farm that is the one last written in, by hand or by the assistant; else a new farmer's first cost would seem lost. */
export const lastSeason = (book: Pick<LedgerEntry, "seasonId" | "date" | "basis">[], own: boolean): string | undefined => (own ? book.filter((e) => e.basis === "actual").reduce<(typeof book)[number] | undefined>((a, e) => (a && a.date >= e.date ? a : e), undefined)?.seasonId : undefined);
export const lineWorth = (total: number) => [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].find((u) => total / u <= (u >= 1000 ? 200 : 60)) ?? beyond(total);
/** Past two crore, and for a zero too many: 2, 5, 10, 20 lakh and on, so that a slip of the finger never draws thousands of lines. */
export const beyond = (total: number, most = 200) => { for (let ten = 100_000; ; ten *= 10) for (const k of [2, 5, 10]) if (total / (ten * k) <= most) return ten * k; };

export interface Count { paise: number; at: number }
export interface Debt { due: Record<string, string>; paid: Record<string, number> }
/** Cash in hand: the last count, and what the farmer wrote down as paid or received since. An older bill was already out of the pocket when the cash was counted. */
export function cashInHand(rows: LedgerEntry[], debt: Debt, count: Count | null, sample: number, today: string): number {
  const mine = rows.filter((e) => own(e.id) && e.basis === "actual" && e.status === "posted" && !debt.due[e.id]);
  const first = Math.min(...rows.filter((e) => own(e.id)).map((e) => madeAt(e.id)));
  const from = count ?? { paise: sample, at: 0 }, day = count ? dayIN(count.at) : Number.isFinite(first) ? dayIN(first) : today;
  return mine.reduce((a, e) => { const settled = debt.paid[e.id], when = settled ? dayIN(settled) : e.date, at = settled ?? madeAt(e.id); return when > day || (when === day && at > from.at) ? a + signed(e) : a; }, from.paise);
}

/** What really reaches the farmer from a sale. */
export const netOf = (e: LedgerEntry, rows: LedgerEntry[]) => e.amount - (rows.find((x) => x.id === cutOf(e.id) && x.status === "posted")?.amount ?? 0);
export interface Move { id: string; day: string; what: string; paise: number; kind: LedgerEntry["kind"]; basis: LedgerEntry["basis"] }
/** The farmer's own plan to sell (usePlan). It has no fixed day, so it stays ahead until it is carried out or replaced. */
export const isPlan = (id: string) => id === "plan-sale" || id === "plan-costs";
/** Everything that is promised or planned from today on. Help that was only applied for is left out, and so is money a buyer should have paid already. */
export function moneyAhead(rows: LedgerEntry[], debt: Debt, today: string, late?: { id: string; days: number }): Move[] {
  const out: Move[] = [];
  for (const e of rows) {
    const due = debt.due[e.id];
    if (due && e.status === "posted") { if (!isCut(e.id) && (due >= today || !brings(e.kind))) out.push({ id: e.id, day: late?.id === e.id ? addDays(due, late.days) : due < today ? today : due, what: titleOf(e), paise: brings(e.kind) ? netOf(e, rows) : -e.amount, kind: e.kind, basis: e.basis }); continue; }
    if (e.basis === "actual" || e.kind === "subsidy" || (e.date < today && !isPlan(e.id))) continue;
    const day = e.date < today ? today : e.date;
    out.push({ id: e.id, day: late?.id === e.id ? addDays(day, late.days) : day, what: titleOf(e), paise: signed(e), kind: e.kind, basis: e.basis });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.paise - b.paise); // on one day the payments leave first: the careful reading
}
/** Cash after each move. */
export const walkCash = (from: number, moves: Move[]) => { let v = from; return moves.map((m) => ({ ...m, left: (v += m.paise) })); };

/** One point a day for the drawing, and one more where the day dips before its money comes: the dip is what hurts. */
export function dayLine(today: string, from: number, steps: { day: string; left: number }[]) {
  const out = [{ day: today, left: from }];
  for (const day of new Set(steps.map((p) => p.day))) { const these = steps.filter((p) => p.day === day).map((p) => p.left), end = these.at(-1)!, low = Math.min(...these); if (low < end) out.push({ day, left: low }); out.push({ day, left: end }); }
  return out;
}
/** A saving counts only against a true price for the very same thing, and only with a bill for what was paid. */
export const savingState = (o: { same: boolean; bill: boolean }) => (!o.same ? ("notSame" as const) : !o.bill ? ("noBill" as const) : ("counted" as const));
/** The most days one payment may come late before the cash runs out on some day. Null when it already runs out on time. */
export function mostLate(from: number, moves: Move[], id: string, max: number): number | null {
  if (from < 0) return null;
  let ok: number | null = null;
  for (let n = 0; n <= max; n += 1) {
    const shifted = moves.map((m) => (m.id === id ? { ...m, day: addDays(m.day, n) } : m)).sort((a, b) => a.day.localeCompare(b.day) || a.paise - b.paise);
    if (walkCash(from, shifted).some((p) => p.left < 0)) return ok;
    ok = n;
  }
  return ok;
}

/** What decides one way to sell. Money in paise, the price for a quintal, the fee and the loss out of a hundred. */
export interface WayIn { price: number; transport: number; drying: number; storage: number; grade: number; fees: number; loss: number }
/** The same sums as on Today: weight after the loss, the price, then everything that eats from it. `load` is what was cut, in hundredths of a quintal. */
export function countWay(load: number, w: WayIn) {
  const left = Math.round((load * (100 - w.loss)) / 100), gross = divRound(left * w.price, 100), fees = divRound(gross * Math.round(w.fees * 100), 10_000);
  const n = netProceeds({ expectedQ: left, pricePerQ: w.price as Paise, transport: w.transport as Paise, fees: fees as Paise, storage: w.storage as Paise, drying: w.drying as Paise, gradeAdj: -w.grade as Paise } as HarvestOption);
  const bags = (left * 4) / 300;
  return { left, gross: n.gross as number, fees, costs: n.costs as number, kept: n.net as number, bags, keptBags: n.gross ? Math.max(0, (bags * n.net) / n.gross) : 0 };
}
/** The price for a quintal at which this way leaves exactly `goal`. Waiting pays only above it. */
export function priceFor(goal: number, load: number, w: WayIn): number | null {
  const left = Math.round((load * (100 - w.loss)) / 100), share = 1 - w.fees / 100;
  return left > 0 && share > 0 ? Math.ceil(((goal + w.transport + w.drying + w.storage + w.grade) / share) * 100 / left) : null;
}

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"], TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
/** Rupees in words, the way they stand on a cheque: a wrong zero is easier to hear than to see. */
export function inWords(n: number): string {
  const under = (v: number): string => (v < 20 ? ONES[v]! : v < 100 ? `${TENS[Math.floor(v / 10)]}${v % 10 ? ` ${ONES[v % 10]}` : ""}` : `${ONES[Math.floor(v / 100)]} hundred${v % 100 ? ` ${under(v % 100)}` : ""}`);
  const parts = [[10_000_000, "crore"], [100_000, "lakh"], [1000, "thousand"]] as const;
  let left = Math.floor(n), out = "";
  for (const [size, name] of parts) if (left >= size) { out += `${under(Math.floor(left / size))} ${name} `; left %= size; }
  return (out + under(left)).trim();
}

export type Show = "all" | "sale" | "expense" | "loan" | "nobill" | "open" | "plan";
/** The lines of the book a person asked for. An entry that was taken back stays as one struck line; its counter-entry is told in the detail, not listed as a second event. */
export function pickRows(rows: LedgerEntry[], due: Record<string, string>, o: { show: Show; q: string; from: string; to: string; name?: (e: LedgerEntry) => string }): LedgerEntry[] {
  const words = o.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((e) => {
    if (e.status === "reversal" || e.status === "draft") return false;
    if (o.show === "plan" ? e.basis === "actual" : e.basis !== "actual") return false;
    if (o.show !== "plan" && (e.date < o.from || e.date > o.to)) return false; // plans lie ahead of the days that can be chosen
    if ((o.show === "sale" || o.show === "expense") && e.kind !== o.show) return false;
    if (o.show === "loan" && (e.kind === "sale" || e.kind === "expense")) return false;
    if (o.show === "nobill" && (e.proof === "verified-receipt" || e.status !== "posted")) return false;
    if (o.show === "open" && (!due[e.id] || isCut(e.id) || e.status !== "posted")) return false;
    const text = `${titleOf(e)} ${e.counterparty?.en ?? ""} ${o.name?.(e) ?? ""} ${e.amount / 100}`.toLowerCase();
    return words.every((w) => text.includes(w.replace(/[₹,]/g, "")));
  });
}
/** What these lines bring in and take out. What was taken back counts for nothing, and so does help that was only applied for. `open` is the part whose money has not moved yet. */
export const inAndOut = (rows: LedgerEntry[], due: Record<string, string> = {}) => rows.reduce((a, e) => { if (e.status === "posted" && !(e.kind === "subsidy" && e.basis !== "actual")) { a[brings(e.kind) ? "in" : "out"] += e.amount; if (due[e.id] && !isCut(e.id)) a.open += netOf(e, rows); } return a; }, { in: 0, out: 0, open: 0 });
