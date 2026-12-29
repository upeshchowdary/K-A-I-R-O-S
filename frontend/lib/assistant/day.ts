/**
 * "On Monday", "tomorrow", "yesterday": the day a person names, worked out from the calendar and not by the model, which
 * gets weekdays wrong. Only used where the sentence names exactly one day and gives no date of its own; the slip shows the
 * result before anything is saved.
 */
import type { ConfirmationProposal } from "./types";

const WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DATED = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}\b|\b\d{1,2}[/.-]\d{1,2}\b|\b(?:in|after)\s+(?:a|an|\d+|two|three|four|five|ten)\s+(?:days?|weeks?|months?)\b|\bnext (?:week|month)\b/i;
const add = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The one day named, or null when none, several, or a real date is given. */
export function dayNamed(text: string, today: string): string | null {
  if (DATED.test(text)) return null;
  let rest = text.toLowerCase();
  const found = new Set<string>();
  const take = (re: RegExp, n: number) => { if (re.test(rest)) { found.add(add(today, n)); rest = rest.replace(re, " "); } };
  take(/\bday after tomorrow\b/g, 2); take(/\bday before yesterday\b/g, -2); take(/\btomorrow\b/g, 1); take(/\byesterday\b/g, -1); take(/\b(?:today|tonight)\b/g, 0);
  const now = new Date(`${today}T00:00:00Z`).getUTCDay();
  WEEK.forEach((name, i) => { if (new RegExp(`\\b(?:last|past) ${name}\\b`).test(rest)) found.add(add(today, -((now - i + 7) % 7 || 7))); else if (new RegExp(`\\b${name}s?\\b`).test(rest)) found.add(add(today, (i - now + 7) % 7 || 7)); });
  return found.size === 1 ? [...found][0]! : null;
}

const PARTS = /\b(?:and|then|also)\b|[,;]|\.\s/i;
const MONEY = /₹|\b(?:rs|rupees?|spent|paid|pay|expense|cost|sold|sale|bought)\b/i;
/** "500 rupees labour today and remind me to weed on Monday": each thing takes the day of its own part of the sentence. */
function dayOfPart(p: ConfirmationProposal, message: string, today: string): string | null {
  if (DATED.test(message)) return null;
  const parts = message.split(PARTS), money = p.operation === "add_ledger_entry";
  const days = new Set(parts.filter((x) => MONEY.test(x) === money).map((x) => dayNamed(x, today)).filter((x) => x !== null));
  return days.size === 1 ? [...days][0]! : null;
}

const JOB = /\b(?:remind(?:er)?|task|job|to-?do)\b/i;
/** "Add 1200 for diesel, and a weeding task due 16 January": the part about money, and the part about a job. */
export const moneyPart = (message: string) => message.split(PARTS).find((x) => MONEY.test(x) && /\d/.test(x) && !JOB.test(x))?.trim() ?? null;
export const jobPart = (message: string) => message.split(PARTS).find((x) => JOB.test(x))?.trim() ?? null;
/** Whether the words about the money themselves speak of a day to come. If they do not, a coming day beside the money was meant for something else. */
export function moneyAheadSaid(message: string, today: string): boolean { const part = moneyPart(message); if (!part) return true; const day = dayNamed(part, today); return DATED.test(part) || (day !== null && day > today); }

/** A job takes the day that lies ahead, an entry or a reading the day that has come. Anything else keeps what the assistant wrote. */
export function withNamedDay(p: ConfirmationProposal, message: string, today: string): ConfirmationProposal {
  const day = dayNamed(message, today) ?? dayOfPart(p, message, today);
  if (!day) return p;
  if (p.operation === "add_farm_task" && day >= today) return { ...p, payload: { ...p.payload, due: day } };
  if ((p.operation === "add_ledger_entry" || p.operation === "add_observation") && day <= today) return { ...p, payload: { ...p.payload, date: day } };
  return p;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Where a day was put right, the sentence that speaks of it is put right too, so that the words and the slip never disagree. */
export function sameDay(reply: string, was: ConfirmationProposal, now: ConfirmationProposal): string {
  const key = now.operation === "add_farm_task" ? "due" : "date", a = String(was.payload[key] ?? ""), b = String(now.payload[key] ?? "");
  if (a === b || !/^\d{4}-\d{2}-\d{2}$/.test(a)) return reply;
  const [, am, ad] = a.split("-").map(Number) as [number, number, number], [, bm, bd] = b.split("-").map(Number) as [number, number, number], name = MONTHS[am - 1]!, short = (m: number, like: string) => (like.length > 3 ? MONTHS[m - 1]! : MONTHS[m - 1]!.slice(0, 3));
  return reply.replaceAll(a, b)
    .replace(new RegExp(`\\b0?${ad}(?:st|nd|rd|th)? (${name}|${name.slice(0, 3)})\\b`, "g"), (_, m: string) => `${bd} ${short(bm, m)}`)
    .replace(new RegExp(`\\b(${name}|${name.slice(0, 3)}) 0?${ad}(?:st|nd|rd|th)?\\b(?!:)`, "g"), (_, m: string) => `${short(bm, m)} ${bd}`);
}
