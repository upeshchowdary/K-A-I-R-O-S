/**
 * The newest report holds several days, one per mandi. Seen live: "paid the highest price today, ₹3,376", for a price of
 * three days before. A sentence that calls such a figure today's gets the day the figure is from.
 */
import { formatShort } from "@/lib/format";

const WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MONTH = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
/** "Thursday (28 Dec)" when the 28th is a Monday: the date came from a record and the weekday from the model, so the weekday gives way. */
export function rightWeekdays(reply: string, today: string): string {
  const real = (d: number, m: string) => {
    const month = MONTH.indexOf(m.slice(0, 3).toLowerCase()), now = Date.parse(`${today}T00:00:00Z`), year = Number(today.slice(0, 4));
    const near = [year - 1, year, year + 1].map((y) => Date.UTC(y, month, d)).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0]!;
    return WEEK[new Date(near).getUTCDay()]!;
  };
  const like = (name: string, was: string) => (was.length > 4 || /^(?:sun|mon|fri)day$/i.test(was) ? name : name.slice(0, 3));
  const day = "(Sun(?:day)?|Mon(?:day)?|Tue(?:s|sday)?|Wed(?:nesday)?|Thu(?:rs|rsday)?|Fri(?:day)?|Sat(?:urday)?)", date = "(\\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*";
  return reply
    .replace(new RegExp(`\\b${day}(,? \\(?)(?=${date}\\b)`, "g"), (_, w: string, gap: string, d: string, m: string) => like(real(Number(d), m), w) + gap)
    .replace(new RegExp(`\\b${date}(,? \\(?)${day}\\b`, "g"), (all: string, d: string, m: string, gap: string, w: string) => all.slice(0, all.length - gap.length - w.length) + gap + like(real(Number(d), m), w));
}

interface Row { modal: number; day: string }
/** Every reported price the assistant was given in this turn, with its day. */
export function pricesRead(results: string[]): Row[] {
  const rows: Row[] = [];
  for (const text of results) {
    let r: { latestReportedDay?: string; requestedDay?: string; observations?: { modal: unknown; reportedDay?: string }[]; highestModal?: { modalInr: unknown; reportedDay: string } | null; lowestModal?: { modalInr: unknown; reportedDay: string } | null };
    try { r = JSON.parse(text); } catch { continue; }
    if (!r || !Array.isArray(r.observations)) continue;
    const day = r.requestedDay ?? r.latestReportedDay ?? "";
    for (const o of r.observations) rows.push({ modal: Number(o.modal), day: o.reportedDay ?? day });
    for (const o of [r.highestModal, r.lowestModal]) if (o) rows.push({ modal: Number(o.modalInr), day: o.reportedDay });
  }
  return rows.filter((x) => Number.isFinite(x.modal) && x.day);
}

export function datePrices(reply: string, rows: Row[], today: string): string {
  if (!rows.length) return reply;
  return reply.split(/((?<=[.!?])\s+|\n)/).map((part) => {
    if (!/\btoday\b|ఈ ?రోజు|ఇవాళ/i.test(part)) return part;
    const said = [...part.matchAll(/₹\s*(\d[\d,\s]*(?:\.\d+)?)/g)].map((m) => Number(m[1]!.replace(/[,\s]/g, "")));
    const meant = rows.filter((r) => said.some((n) => Math.abs(n - r.modal) < 1));
    if (!meant.length || meant.some((r) => r.day === today)) return part;
    const day = formatShort(meant.map((r) => r.day).sort().at(-1)!);
    return part.replace(/\btoday['’]s\b/gi, `the ${day}`).replace(/\btoday\b/gi, `on ${day}`).replace(/ఈ ?రోజు|ఇవాళ/g, day);
  }).join("");
}
