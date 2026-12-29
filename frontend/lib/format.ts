/**
 * Formatting & exact arithmetic for the demo.
 * Money is ALWAYS integer paise (safe integers). No floating-point ledger maths.
 * Display: Indian digit grouping via Intl (en-IN / te-IN / hi-IN), timezone Asia/Kolkata.
 */
import type { Locale } from "./i18n/types";

export type Paise = number & { readonly __paise?: never };

/** Fixed demo clock — deterministic "now" (Sunday 6 Dec 2026, 09:00 IST; mandis closed Sundays). */
export const DEMO_NOW = new Date("2026-12-06T03:30:00Z");
export const TZ = "Asia/Kolkata";

export const rupees = (r: number): Paise => {
  const p = Math.round(r * 100);
  assertSafe(p);
  return p as Paise;
};

export function assertSafe(p: number): void {
  if (!Number.isSafeInteger(p)) throw new RangeError(`Paise value is not a safe integer: ${p}`);
}

export function addPaise(...vals: Paise[]): Paise {
  let t = 0;
  for (const v of vals) { assertSafe(v); t += v; }
  assertSafe(t);
  return t as Paise;
}

/**
 * Exact integer division with round-half-up on the absolute value (documented in DEMO_DATA_CONTRACT).
 * Used for unit prices: paise × scale / quantity.
 */
export function divRound(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator === 0) {
    throw new RangeError("divRound requires safe integers and a non-zero denominator");
  }
  const sign = Math.sign(numerator) * Math.sign(denominator);
  const n = Math.abs(numerator), d = Math.abs(denominator);
  const q = Math.floor(n / d), r = n - q * d;
  return sign * (2 * r >= d ? q + 1 : q);
}

/** Delivered unit cost in paise per kg: (price + delivery) × 1000 / grams. */
export function paisePerKg(totalPaise: Paise, grams: number): Paise {
  return divRound(totalPaise * 1000, grams) as Paise;
}

const nfCache = new Map<string, Intl.NumberFormat>();
function nf(locale: Locale, opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = locale + JSON.stringify(opts);
  let f = nfCache.get(key);
  if (!f) { f = new Intl.NumberFormat(`${locale}-IN`, { numberingSystem: "latn", ...opts }); nfCache.set(key, f); }
  return f;
}

/** ₹35,000 (paise shown only when non-zero, or when `exact`). Negative uses a true minus sign. */
export function formatMoney(p: Paise | null | undefined, locale: Locale = "en", o: { exact?: boolean; signed?: boolean } = {}): string {
  if (p === null || p === undefined) return "—";
  assertSafe(p);
  const hasPaise = p % 100 !== 0;
  const digits = o.exact || hasPaise ? 2 : 0;
  // integer-only path: split rupees and paise so we never multiply floats for display
  const neg = p < 0;
  const abs = Math.abs(p);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const body = nf(locale, { maximumFractionDigits: 0 }).format(whole) + (digits ? "." + String(frac).padStart(2, "0") : "");
  const sign = neg ? "−" : o.signed && p > 0 ? "+" : "";
  return `${sign}₹${body}`;
}

export function formatNumber(n: number | null | undefined, locale: Locale = "en", maxFrac = 2, minFrac = 0): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return nf(locale, { maximumFractionDigits: maxFrac, minimumFractionDigits: minFrac }).format(n);
}

export const ACRE_TO_HA = 0.40468564224; // exact definition (AGENTS.md)
export const QUINTAL_KG = 100;

export function acresToHa(acres: number): number {
  return Math.round(acres * ACRE_TO_HA * 1000) / 1000;
}

/** ₹/quintal → ₹/kg (exact in paise: quintal paise / 100). */
export function perQuintalToPerKg(p: Paise): Paise {
  return divRound(p, QUINTAL_KG) as Paise;
}

const dfCache = new Map<string, Intl.DateTimeFormat>();
function df(locale: Locale, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = locale + JSON.stringify(opts);
  let f = dfCache.get(key);
  if (!f) { f = new Intl.DateTimeFormat(`${locale}-IN`, { timeZone: TZ, numberingSystem: "latn", ...opts }); dfCache.set(key, f); }
  return f;
}

/** "6 Dec 2026" */
export const formatDate = (iso: string | Date, locale: Locale = "en") =>
  df(locale, { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
/** "Sat, 6 Dec" */
export const formatDay = (iso: string | Date, locale: Locale = "en") =>
  df(locale, { weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
/** "6 Dec, 09:00" */
export const formatDateTime = (iso: string | Date, locale: Locale = "en") =>
  df(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
/** "06:35" */
export const formatTime = (iso: string | Date, locale: Locale = "en") =>
  df(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
export const formatShort = (iso: string | Date, locale: Locale = "en") =>
  df(locale, { day: "numeric", month: "short" }).format(new Date(iso));

/** Whole local days between two instants (Asia/Kolkata calendar days). */
export function daysBetween(a: string | Date, b: string | Date): number {
  const day = (d: Date) => {
    const parts = df("en", { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"));
  };
  return Math.round((day(new Date(b)) - day(new Date(a))) / 86_400_000);
}

/** Relative age label input — returns integer days old relative to DEMO_NOW. */
export const ageDays = (iso: string) => daysBetween(iso, DEMO_NOW);

/** CSV cell guard against spreadsheet formula injection (=,+,-,@,tab,CR). */
export function csvCell(v: string | number): string {
  if (typeof v === "number") return String(v); // numeric cells are data, not formulas
  let s = v;
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Parse a user-typed rupee amount ("1,250.5") to paise EXACTLY (string arithmetic, no floats). */
export function parseRupees(input: string): Paise | null {
  const s = input.replace(/[,\s₹]/g, "");
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const p = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(p) ? (p as Paise) : null;
}
