/** Reading the government's mandi report: names as people say them, filters, and one price a mandi. Prices are rupees a quintal, as reported. */
import { canonicalDistrict, type MarketReport } from "@/lib/market-report";
import touching from "@/lib/market-near.json";
import { reportedVoiceCrop, voiceCrop } from "@/lib/voice/market";
import type { MandiPrice } from "../desk/data";

export type Row = MarketReport["rows"][number];
export interface Mandi extends MandiPrice { crop: string; variety: string | null; grade: string | null; /** how many prices this mandi reported for what was asked */ of: number }
export interface Filters { place: string; crop: string; variety: string; grade: string }
/** The districts a hired tractor can reach from the sample farm. For an own farm they follow from where its fields lie. */
export const NEAR = ["Guntur", "Bapatla", "Palnadu", "Krishna", "NTR", "Eluru"];

const tail = (id: string) => id.split(".").at(-1)!;
const key = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
const SHORT: Record<string, string> = { "b-p-t": "BPT", "b-t": "BT", faq: "FAQ", "non-faq": "Below FAQ", "i-r-64": "IR 64", "paddy-common": "Paddy", "chili-red": "Red chilli", "bengal-gram-gram-whole": "Bengal gram", "red-gram-arhar-tur-whole": "Red gram", "black-gram-urd-beans-whole": "Black gram", "green-gram-moong-whole": "Green gram", "dry-chillies": "Dry chilli", "bajra-pearl-millet-cumbu": "Bajra", "jowar-sorghum": "Jowar", "ragi-finger-millet": "Ragi", "gur-jaggery": "Jaggery", "ground-nut-seed": "Groundnut seed" };
/** "paddy-common.mtu-1010" becomes "MTU 1010". A variety that only repeats the crop was never named. */
export function nameOf(id: string | null, crop?: string): string | null {
  if (!id) return null;
  const t = tail(id);
  if (crop && (t === tail(crop) || t === tail(crop).split("-")[0])) return null;
  return SHORT[t] ?? t.replaceAll("-", " ").replace(/^\w/, (c) => c.toUpperCase()).replace(/\b(mtu|bpt|adt|rnr|nlr|ir|hmt)\b/gi, (c) => c.toUpperCase());
}
export const yardName = (market: string) => market.replace(/ APMC$/, "").replace(/\s*\(.*$/, "");

/** The difference between two prices as the page writes them, so that it is also the difference of the two figures a farmer reads. */
export const gapOf = (now: number, against: number, each: (v: number) => number) => Math.round(each(now)) - Math.round(each(against));
/** Above the government's price by a rupee or more. A report of 2,441.33 against 2,441 is the same price to everybody. */
export const above = (now: number, against: number) => Math.round(now) > against;
/** The districts round these, themselves first; null when none of them is known. Neighbours: districts whose outlines touch (lib/maps/ap-districts.json). */
export function around(districts: (string | null | undefined)[]): string[] | null {
  const mine = [...new Set(districts.flatMap((x) => (x ? [canonicalDistrict(x)] : [])))].filter((x) => x in touching);
  return mine.length ? [...new Set([...mine, ...mine.flatMap((x) => (touching as Record<string, string[]>)[x]!)])] : null;
}

/** `place` is "near", "all" or a district. Words from the assistant ("MTU 1010") match the report's own names. */
export function wanted(r: Row, f: Filters, near: string[] = NEAR): boolean {
  if (f.place === "near" ? !near.includes(r.district) : f.place !== "all" && r.district !== canonicalDistrict(f.place)) return false;
  const said = f.crop && voiceCrop(f.crop);
  if (f.crop && r.crop !== f.crop && !(f.crop === "paddy" && r.crop.startsWith("paddy")) && !(said && reportedVoiceCrop(r.crop, said)) && key(nameOf(r.crop)!) !== key(f.crop)) return false;
  const fits = (id: string | null, want: string) => !want || id === want || key(id ? tail(id) : "") === key(want) || key(nameOf(id) ?? "") === key(want);
  return fits(r.variety, f.variety) && fits(r.grade, f.grade);
}
/** One line a mandi: its newest day, and of that day the best price. A row without three clean prices is left out. */
export function mandisFrom(rows: Row[], reportDay: string): Mandi[] {
  const by = new Map<string, Mandi>();
  for (const r of rows) {
    const day = r.reportedDay ?? reportDay, now = Number(r.modal), low = Math.min(Number(r.min ?? r.modal), now), high = Math.max(Number(r.max ?? r.modal), now);
    if (![low, now, high].every((v) => Number.isFinite(v) && v > 0)) continue;
    const old = by.get(r.id), of = (old?.of ?? 0) + 1;
    if (old && (old.day > day || (old.day === day && old.now >= now))) { old.of = of; continue; }
    by.set(r.id, { id: r.id, name: yardName(r.market), district: r.district, day, low, now, high, crop: r.crop, variety: r.variety, grade: r.grade, of });
  }
  return [...by.values()].sort((a, b) => a.now - b.now || a.name.localeCompare(b.name));
}
export const middle = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? null : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
/** A price three times off the day's middle is a slip of the pen or a price for a kilo. It is shown, but it neither leads nor stretches the drawing. */
export function splitOdd<T extends MandiPrice>(all: T[]): { good: T[]; odd: T[] } {
  const m = middle(all.map((x) => x.now));
  if (m === null || all.length < 3) return { good: all, odd: [] };
  const fine = (x: T) => x.now > m / 3 && x.now < m * 3;
  return { good: all.filter(fine), odd: all.filter((x) => !fine(x)) };
}
