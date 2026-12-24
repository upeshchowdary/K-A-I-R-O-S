/** Dates, money and hours in plain English. One place, so Telugu can replace it later. */
import { addDays, daysTo } from "./now"; import { formatMoney, type Paise } from "@/lib/format";
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...o, timeZone: "UTC" }); const d = (iso: string) => new Date(iso.slice(0, 10) + "T00:00:00Z");
export const dayLong = (iso: string) => f({ weekday: "long", day: "numeric", month: "long" }).format(d(iso)).replace(",", ""); export const dayShort = (iso: string) => f({ day: "numeric", month: "short" }).format(d(iso)); export const weekday = (iso: string, w: "long" | "short" = "long") => f({ weekday: w }).format(d(iso)); export const monthYear = (iso: string) => f({ month: "long", year: "numeric" }).format(d(iso));
/** Today, Tomorrow, Friday, 3 January, 2 days late. */
export const dueWords = (iso: string, today: string) => { const n = daysTo(today, iso); return n < -1 ? `${-n} days late` : n === -1 ? "1 day late" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : n < 7 ? weekday(iso) : dayShort(iso); };
/** The same inside a sentence: today, tomorrow, Friday. */
export const dueIn = (iso: string, today: string) => dueWords(iso, today).replace(/^To/, "to");
export const agoWords = (iso: string, today: string) => { const n = daysTo(iso, today); return n <= 0 ? "today" : n === 1 ? "yesterday" : n < 14 ? `${n} days ago` : dayShort(iso); };
export const hourWords = (h: number) => { const x = ((h % 24) + 24) % 24; return x === 0 ? "midnight" : x === 12 ? "noon" : x < 12 ? `${x} am` : `${x - 12} pm`; };
/** "today, 7 to 11 am" from two local times. */
export const spanWords = (a: string, b: string, today: string) => { const x = +a.slice(11, 13), y = +b.slice(11, 13); const day = a.slice(0, 10) === today ? "today" : a.slice(0, 10) === addDays(today, 1) ? "tomorrow" : weekday(a); return `${day}, ${x < 12 === y < 12 && y !== 12 ? `${x % 12 || 12}` : hourWords(x)} to ${hourWords(y)}`; };
export const rs = (p: Paise | number) => formatMoney(p as Paise, "en"); export const rsPlain = (r: number, max = 0) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: max }).format(r)}`;
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"], TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const small = (n: number): string => (n < 20 ? ONES[n]! : n < 100 ? TENS[Math.floor(n / 10)]! + (n % 10 ? "-" + ONES[n % 10] : "") : `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? " " + small(n % 100) : ""}`);
/** One lakh twenty-five thousand rupees: read back under an amount, because half of all mistakes are in number fields. */
export function rupeesInWords(r: number): string { let n = Math.floor(Math.abs(r)); if (n === 0) return "zero rupees"; const out: string[] = []; for (const [v, w] of [[1e7, "crore"], [1e5, "lakh"], [1e3, "thousand"]] as const) { const q = Math.floor(n / v); if (q) { out.push(`${q > 999 ? new Intl.NumberFormat("en-IN").format(q) : small(q)} ${w}`); n %= v; } } if (n) out.push(small(n)); const s = out.join(" "); return `${s[0]!.toUpperCase()}${s.slice(1)} ${r === 1 ? "rupee" : "rupees"}`; }
