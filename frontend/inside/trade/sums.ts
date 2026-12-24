/** The sums of the Markets and Money pages, without a screen: integer paise in, plain figures out, so each can be checked on its own. */
import { addDays, dayIN } from "@/grain/app/now";
import type { LedgerEntry } from "@/lib/demo/types";
import { divRound } from "@/lib/format";

export const own = (id: string) => id.startsWith("led-own-");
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
export const lineWorth = (total: number) => [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].find((u) => total / u <= (u >= 1000 ? 200 : 60)) ?? 200000;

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
export interface Move { id: string; day: string; what: string; paise: number; kind: LedgerEntry["kind"] }
/** Everything that is promised or planned from today on. Help that was only applied for is left out, and so is money a buyer should have paid already. */
export function moneyAhead(rows: LedgerEntry[], debt: Debt, today: string, late?: { id: string; days: number }): Move[] {
  const out: Move[] = [];
  for (const e of rows) {
    const due = debt.due[e.id];
    if (due && e.status === "posted") { if (!isCut(e.id) && (due >= today || !brings(e.kind))) out.push({ id: e.id, day: due < today ? today : due, what: titleOf(e), paise: brings(e.kind) ? netOf(e, rows) : -e.amount, kind: e.kind }); continue; }
    if (e.basis === "actual" || e.kind === "subsidy" || e.date < today) continue;
    out.push({ id: e.id, day: late?.id === e.id ? addDays(e.date, late.days) : e.date, what: titleOf(e), paise: signed(e), kind: e.kind });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.paise - b.paise); // on one day the payments leave first: the careful reading
}
/** Cash after each move. */
export const walkCash = (from: number, moves: Move[]) => { let v = from; return moves.map((m) => ({ ...m, left: (v += m.paise) })); };

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"], TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
/** Rupees in words, the way they stand on a cheque: a wrong zero is easier to hear than to see. */
export function inWords(n: number): string {
  const under = (v: number): string => (v < 20 ? ONES[v]! : v < 100 ? `${TENS[Math.floor(v / 10)]}${v % 10 ? ` ${ONES[v % 10]}` : ""}` : `${ONES[Math.floor(v / 100)]} hundred${v % 100 ? ` ${under(v % 100)}` : ""}`);
  const parts = [[10_000_000, "crore"], [100_000, "lakh"], [1000, "thousand"]] as const;
  let left = Math.floor(n), out = "";
  for (const [size, name] of parts) if (left >= size) { out += `${under(Math.floor(left / size))} ${name} `; left %= size; }
  return (out + under(left)).trim();
}
