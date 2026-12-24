/** The price outlook for one mandi, crop, variety and grade, as /api/forecast sends it. */
import { z } from "zod";

const paise = z.number().int().nonnegative();
export const outlookSchema = z.object({
  /**
   * ok: an outlook. few-reports / old-report / unusual-price / not-tested: no outlook, and why.
   * checking: newer reports are being read right now, ask again. not-read: they could not be read. unknown: this price series is not in the store.
   */
  status: z.enum(["ok", "few-reports", "old-report", "unusual-price", "not-tested", "checking", "not-read", "unknown"]),
  key: z.object({ market: z.string(), crop: z.string(), variety: z.string().nullable(), grade: z.string().nullable() }),
  source: z.string(),
  today: z.iso.date(),
  /** the last price this outlook reads */
  last: z.object({ date: z.iso.date(), modal: paise }).nullable(),
  reports: z.object({ last28: z.number().int(), last90: z.number().int() }),
  /** reported prices of the last 90 days, oldest first */
  history: z.array(z.object({ date: z.iso.date(), modal: paise })),
  points: z.array(z.object({
    days: z.number().int(), date: z.iso.date(), low: paise, mid: paise, high: paise,
    /** the trained model, or a simple rule where the model did not pass its test */
    method: z.enum(["MODEL", "LAST_OBSERVED", "ROLLING_MEDIAN_28"]),
    /** in the test year: the share of outcomes inside the range for this crop, and how many were checked */
    covered: z.number(), checked: z.number().int(),
    /** the share of those outcomes that were exactly the last price, and how often the range held when they were not */
    same: z.number(), moved: z.number().nullable(),
  })),
  /** newer report days not read yet (the source was slow or did not answer) */
  unread: z.array(z.iso.date()),
  tested: z.object({ from: z.iso.date(), to: z.iso.date() }),
  version: z.string(),
});
export type Outlook = z.infer<typeof outlookSchema>;
export type OutlookPoint = Outlook["points"][number];

/** the price series one mandi reported in the last four weeks, most reported first */
export const mandiSeriesSchema = z.object({
  market: z.string(),
  series: z.array(z.object({
    crop: z.string(), variety: z.string().nullable(), grade: z.string().nullable(),
    last: z.iso.date(), modal: paise, reports: z.number().int(),
  })),
  unread: z.array(z.iso.date()), reading: z.boolean(),
});
export type MandiSeries = z.infer<typeof mandiSeriesSchema>;

export type Direction = "same" | "either";
const TEN = 1000; // ten rupees in paise
/** what people are shown: whole tens of rupees, the low end down and the high end up, so rounding never narrows a range */
export const inTens = (p: Pick<OutlookPoint, "low" | "mid" | "high">) => ({
  low: Math.floor(p.low / TEN) * TEN, mid: Math.round(p.mid / TEN) * TEN, high: Math.ceil(p.high / TEN) * TEN,
});
/** "about the same" is within this share of the last price at both ends of the range */
export const SAME = 0.05;
/** the range held much less often once the price moved: people must see that next to the overall figure */
export const needsMovedNote = (p: Pick<OutlookPoint, "covered" | "moved">): p is typeof p & { moved: number } => p.moved !== null && p.covered - p.moved >= 0.1;
/** What the range alone supports saying. Never "higher" or "lower": in the test year, 7-day ranges that lay wholly
 *  above the last price were followed by a higher price only half the time (docs/models/m01-price-forecast.md). */
export function direction(p: OutlookPoint, last: number): Direction {
  if (p.low >= last * (1 - SAME) && p.high <= last * (1 + SAME)) return "same";
  return "either";
}
