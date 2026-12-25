/** From the site's own records to what the backend should hold, and back. Pure: nothing here reads a store or the clock. */
import type { Field, LedgerEntry, LText, Season } from "@/lib/demo/types";
import type { Item, ServerBook, ServerEntry } from "./contract";

export interface Drawn { id: string; ring: [number, number][]; acres: number; made: string }
export interface Farm { id: string; ledger: LedgerEntry[]; due: Record<string, string>; paid: Record<string, number>; fields: Field[]; drawn: Drawn[]; seasons: Season[]; today: string }
export type Sent = Record<string, string>;

/** Entries that came from the server carry its id in their own. "led-own-" marks a real entry, never the sample's. */
export const FROM = "led-own-srv-";
const COST: Record<string, string> = { inputs: "INPUTS", labour: "LABOR_HIRED", irrigation: "IRRIGATION", transport: "TRANSPORT", interest: "INTEREST", harvest: "MACHINERY", storage: "STORAGE", other: "OTHER_CASH_COST" };
const BACK: Record<string, string> = { ...Object.fromEntries(Object.entries(COST).map(([a, b]) => [b, a])), MARKET_FEES: "other", LAND_RENT_PAID: "other", INSURANCE_PREMIUM: "other", TAXES: "other" };
const CROP: [RegExp, string][] = [[/paddy|rice/i, "paddy-common"], [/groundnut/i, "groundnut"], [/maize/i, "maize"], [/cotton/i, "cotton"], [/tomato/i, "tomato"], [/turmeric/i, "turmeric"], [/black ?gram/i, "black-gram-urd-beans-whole"], [/green ?gram/i, "green-gram-moong-whole"], [/chill?i/i, "dry-chillies"]];
export const cropCode = (name: string) => CROP.find(([re]) => re.test(name))?.[1] ?? "not-recorded";
const plain = (n: number) => String(Number(n.toFixed(4)));
const dayIn = (at: number) => new Date(at + 19_800_000).toISOString().slice(0, 10);

function moneyOf(e: LedgerEntry): { kind: "EXPENSE" | "SALE"; category: string } {
  if (e.kind === "sale") return { kind: "SALE", category: "CROP_SALE" };
  if (e.kind === "loan-receipt") return { kind: "SALE", category: "LOAN_DISBURSEMENT" };
  if (e.kind === "subsidy") return { kind: "SALE", category: "SUBSIDY" };
  if (e.kind === "loan-repayment") return { kind: "EXPENSE", category: "LOAN_PRINCIPAL_REPAYMENT" };
  return { kind: "EXPENSE", category: e.id.endsWith("-cut") ? "MARKET_FEES" : COST[e.category] ?? "OTHER_CASH_COST" };
}
/** What really happened, once: no plans, no counter-entries, nothing dated ahead. */
const real = (f: Farm) => { const mine = new Set(f.seasons.map((x) => x.id)); return f.ledger.filter((e) => mine.has(e.seasonId) && e.basis === "actual" && e.status !== "reversal" && e.status !== "draft" && e.amount > 0 && e.date <= f.today); };

/** Everything the backend should hold and does not yet, in the order it can be written. `needsField`: money waits for a first field, because a season stands on one. */
export function toSend(f: Farm, sent: Sent): { items: Item[]; needsField: boolean } {
  const items: Item[] = [], add = (x: Item) => { if (!sent[x.key]) items.push(x); };
  for (const x of f.fields) if (x.areaAcres > 0) add({ key: `field/${x.id}/${plain(x.areaAcres)}`, kind: "FIELD", day: x.geometryUpdated <= f.today ? x.geometryUpdated : f.today, field: x.id, acres: plain(x.areaAcres) });
  for (const x of f.drawn) add({ key: `field/${x.id}`, kind: "FIELD", day: dayIn(Date.parse(x.made)), field: x.id, ring: x.ring });
  const rows = real(f), used = new Set(rows.map((e) => e.seasonId)), ready = new Set<string>();
  let needsField = false;
  for (const x of f.seasons) {
    if (sent[`season/${x.id}`]) { ready.add(x.id); continue; }
    if (!used.has(x.id) || x.start > f.today) continue;
    const field = f.fields.find((k) => k.seasonId === x.id && k.areaAcres > 0)?.id ?? f.fields.find((k) => k.areaAcres > 0)?.id ?? f.drawn[0]?.id;
    if (!field) { needsField = true; continue; }
    ready.add(x.id);
    add({ key: `season/${x.id}`, kind: "SEASON", day: x.start, season: x.id, field, crop: cropCode(x.crop.en), term: /kharif/i.test(x.name.en) ? "KHARIF" : "RABI", sown: x.start });
  }
  for (const e of rows) {
    if (!ready.has(e.seasonId)) continue;
    const { kind, category } = moneyOf(e), key = `money/${e.id}`, later = !!f.due[e.id] || !!f.paid[e.id], taken = e.status === "reversed";
    // written and taken back before it was ever sent: the server need not hear of it
    if (taken && !sent[key]) continue;
    const base = { season: e.seasonId, paise: e.amount, category };
    add({ key, kind, day: e.date, money: { ...base, ...(later ? { pending: true } : {}), ...(e.kind === "sale" && e.unit === "quintal" && e.qty ? { quintal: plain(e.qty) } : {}) } });
    if (f.paid[e.id] && !taken) { const day = dayIn(f.paid[e.id]!); add({ key: `paid/${e.id}`, kind, day: day < e.date ? e.date : day > f.today ? f.today : day, money: { ...base, settles: key } }); }
  }
  // taken back, or undone after it was sent
  const here = new Map(f.ledger.map((e) => [e.id, e]));
  for (const key of Object.keys(sent)) {
    const id = key.startsWith("money/") ? key.slice(6) : null, e = id ? here.get(id) : undefined;
    if (!id || (e && e.status !== "reversed")) continue;
    if (sent[`paid/${id}`]) add({ key: `undo-paid/${id}`, kind: "CORRECT", day: f.today, target: `paid/${id}` });
    add({ key: `undo/${id}`, kind: "CORRECT", day: f.today, target: key });
  }
  return { items, needsField };
}

/** What the server knows and this phone does not: written on another phone, taken back there, or paid there. */
export function news(book: ServerBook, sent: Sent, name: (category: string, sale: boolean) => LText) {
  const known = new Map(Object.entries(sent).map(([k, id]) => [id, k])), add: LedgerEntry[] = [], due: Record<string, string> = {}, paid: Record<string, number> = {}, back: string[] = [], learnt: Sent = {};
  const at = (day: string) => Date.parse(`${day}T06:00:00Z`);
  const local = (id: string) => { const k = known.get(id); return k?.startsWith("money/") ? k.slice(6) : null; };
  for (const e of book.entries) {
    if (e.settles || !e.season) continue;
    const mine = local(e.id);
    if (mine) { if (e.takenBack && !sent[`undo/${mine}`]) { back.push(mine); learnt[`undo/${mine}`] = e.id; } continue; }
    if (e.takenBack) continue;
    const id = `${FROM}${e.id}`, kind = kindOf(e);
    add.push({ id, seasonId: e.season, date: e.day, kind, basis: "actual", category: kind === "sale" ? "sale" : kind === "expense" ? BACK[e.category] ?? "other" : kind === "subsidy" ? "subsidy" : "financing", description: name(e.category, e.sale), amount: e.paise as LedgerEntry["amount"], proof: "reported", status: "posted", ...(kind === "sale" && e.kg ? { qty: e.kg / 100, unit: "quintal" } : {}) });
    learnt[`money/${id}`] = e.id; known.set(e.id, `money/${id}`);
    if (e.pending) due[id] = e.day;
  }
  for (const e of book.entries) {
    if (!e.settles || e.takenBack || known.has(e.id)) continue;
    const mine = local(e.settles);
    if (mine) { paid[mine] = at(e.day); delete due[mine]; learnt[`paid/${mine}`] = e.id; }
  }
  for (const id of Object.keys(book.seasons)) if (!sent[`season/${id}`]) learnt[`season/${id}`] = id;
  return { add, due, paid, back, learnt };
}
const kindOf = (e: ServerEntry): LedgerEntry["kind"] => (e.category === "LOAN_DISBURSEMENT" ? "loan-receipt" : e.category === "SUBSIDY" ? "subsidy" : e.category === "LOAN_PRINCIPAL_REPAYMENT" ? "loan-repayment" : e.sale ? "sale" : "expense");

/** Money that has really moved in a season, as this phone counts it: the figure the server must agree with. */
export function moved(f: Farm, season: string): { net: number; entries: number } {
  const rows = real(f).filter((e) => e.seasonId === season && e.status === "posted");
  const net = rows.reduce((a, e) => (f.due[e.id] && !f.paid[e.id] ? a : e.kind === "sale" || e.kind === "subsidy" ? a + e.amount : e.kind === "expense" ? a - e.amount : a), 0);
  return { net, entries: rows.length };
}
