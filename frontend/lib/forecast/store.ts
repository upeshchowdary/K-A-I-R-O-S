/**
 * Recent reported prices for the outlook. Starts from the committed snapshot (data/forecast/history.json) and adds
 * newer days through the same daily reader as the Market page, one day at a time, in the background: a request
 * never waits for it. What was added is kept on disk, so a restart does not read it again.
 */
import fs from "node:fs";
import path from "node:path";
import { marketDay, type MarketReport } from "@/lib/market-report";
import { readMarketDay, storedMarketDay } from "@/lib/market-report-server";
import { diskFile } from "@/lib/server/keep";
import { isoDay, LOOKBACK, ordinal } from "./features";
import type { StoredSeries } from "./outlook";

type Row = [market: string, crop: string, variety: string | null, grade: string | null, modal: number, low: number | null, high: number | null];
/** `last`: the newest complete day. Days after `settled` may still get late reports, so they are read once more. */
interface Snapshot { source: string; made?: string; first: string; last: string; settled: string; crops: Record<string, string>; series: [string, string, string | null, string | null, number[], number[], [number | null, number | null]][] }
/** `at`: when this day was read. Prices for a day can still arrive for two days, so young readings are repeated. */
interface Day { at: number; rows: Row[] }

const file = (name: string) => path.join(/*turbopackIgnore: true*/ process.cwd(), "data/forecast", name);
const CACHE = () => diskFile("kairos-forecast-days.json");
const SETTLED_AFTER = 2 * 86_400_000, AGAIN_AFTER = 30 * 60_000, AFTER_FAILURE = 10 * 60_000, BREATH = 4_000;

let snapshot: Snapshot | null = null;
let days = new Map<string, Day>();
const failed = new Map<string, number>();
let running: Promise<void> | null = null;
let taking: Promise<void> = Promise.resolve();
let quietUntil = 0; // the source did not answer three times running: ask nothing before this
let built: { stamp: string; byKey: Map<string, StoredSeries>; byCrop: Map<string, StoredSeries[]> } | null = null;
let stamp = 0;

export const seriesKey = (market: string, crop: string, variety: string | null, grade: string | null) => JSON.stringify([market, crop, variety, grade]);

function load(): Snapshot {
  if (snapshot) return snapshot;
  snapshot = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file("history.json"), "utf8")) as Snapshot;
  try {
    const kept = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ CACHE(), "utf8")) as [string, Day][];
    const { settled, last, made = "" } = snapshot;
    // a day the snapshot holds too: the later of the two readings counts
    days = new Map(kept.filter(([d, got]) => d > settled && !(d <= last && got.at < Date.parse(made))));
  } catch { days = new Map(); }
  return snapshot;
}

function keep() {
  try {
    fs.mkdirSync(path.dirname(CACHE()), { recursive: true });
    fs.writeFileSync(CACHE() + ".tmp", JSON.stringify([...days]));
    fs.renameSync(CACHE() + ".tmp", CACHE());
  } catch { /* a read-only disk only means the days are read again after a restart */ }
}

/** days after the snapshot with no reading yet, newest first; today counts only once it has been read */
function unreadDays(now: number): string[] {
  const out: string[] = [], first = Math.max(ordinal(load().last) + 1, ordinal(marketDay(0, now)) - LOOKBACK);
  for (let d = ordinal(marketDay(1, now)); d >= first; d--) if (!days.has(isoDay(d))) out.push(isoDay(d));
  return out;
}

function due(now: number): string[] {
  const { settled, last } = load(), open: string[] = [];
  for (let d = ordinal(last); d > ordinal(settled); d--) if (!days.has(isoDay(d))) open.push(isoDay(d));
  const early = (d: string, got: Day) => got.at - Date.parse(`${d}T00:00:00+05:30`) < SETTLED_AFTER && now - got.at > AGAIN_AFTER;
  const young = [marketDay(0, now), marketDay(1, now), marketDay(2, now)].filter((d) => d > settled && (!days.has(d) || early(d, days.get(d)!)));
  // read while mandis were still reporting, and then this server was off for days: not complete either
  for (const [d, got] of days) if (early(d, got)) open.push(d);
  return [...new Set([...young, ...unreadDays(now), ...open])].filter((d) => now - (failed.get(d) ?? 0) > AFTER_FAILURE);
}

const rowsOf = (report: MarketReport): Row[] => report.rows.filter((r) => load().crops[r.crop] !== undefined)
  .map((r) => [r.id, r.crop, r.variety, r.grade, Number(r.modal), r.min === null ? null : Number(r.min), r.max === null ? null : Number(r.max)]);

/** days another function of this site has already read: a new one starts with an empty memory */
async function takeStored(list: string[]) {
  let took = false;
  await Promise.all(list.map(async (day) => {
    const held = await storedMarketDay(day).catch(() => null);
    if (!held || held.at <= (days.get(day)?.at ?? 0)) return;
    days.set(day, { at: held.at, rows: rowsOf(held.report) });
    took = true;
  }));
  if (took) { stamp++; keep(); }
}

/** reads what is missing, newest first, leaving room for the Market page's own requests */
export function refresh(now = Date.now(), pause = BREATH): Promise<void> {
  if (running) return running;
  if (now < quietUntil) return Promise.resolve();
  const list = due(now);
  if (!list.length) return Promise.resolve();
  taking = takeStored(list);
  running = (async () => {
    let misses = 0;
    await taking;
    for (const day of due(now)) {
      const began = Date.now();
      try {
        const report = await readMarketDay(day);
        // an older reading counts from when it was read, so the day is looked at again
        days.set(day, { at: report.older ? Date.parse(report.checked) : Date.now(), rows: rowsOf(report) });
        failed.delete(day);
        stamp++;
        keep();
        misses = 0;
      } catch {
        failed.set(day, Date.now());
        if (++misses >= 3) { quietUntil = Date.now() + AFTER_FAILURE; break; }
      }
      if (pause && Date.now() - began > 500) await new Promise((done) => setTimeout(done, pause));
    }
  })().finally(() => { running = null; });
  return running;
}

/** the days already read elsewhere are in; a matter of milliseconds, unlike the reading of new ones */
export const storedIn = () => taking;

function build() {
  const snap = load(), mark = `${snap.last}:${stamp}`;
  if (built?.stamp === mark) return built;
  const first = ordinal(snap.first), byKey = new Map<string, StoredSeries>();
  for (const [market, crop, variety, grade, at, modal, [low, high]] of snap.series) {
    const s: StoredSeries = { market, crop, variety, grade, days: [], modal: [], low: [], high: [] };
    at.forEach((d, i) => {
      if (days.has(isoDay(first + d))) return; // a newer reading of the whole day replaces it
      const end = i === at.length - 1;
      s.days.push(first + d); s.modal.push(modal[i]!); s.low.push(end ? low ?? NaN : NaN); s.high.push(end ? high ?? NaN : NaN);
    });
    if (s.days.length) byKey.set(seriesKey(market, crop, variety, grade), s);
  }
  for (const [day, { rows }] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
    for (const [market, crop, variety, grade, modal, low, high] of rows) {
      if (!(modal > 0)) continue;
      const key = seriesKey(market, crop, variety, grade);
      let s = byKey.get(key);
      if (!s) byKey.set(key, (s = { market, crop, variety, grade, days: [], modal: [], low: [], high: [] }));
      s.days.push(ordinal(day)); s.modal.push(modal); s.low.push(low ?? NaN); s.high.push(high ?? NaN);
    }
  }
  const byCrop = new Map<string, StoredSeries[]>();
  for (const s of byKey.values()) {
    // a re-read older day may come after a snapshot day whose own second reading failed
    if (s.days.some((d, i) => i > 0 && d < s.days[i - 1]!)) {
      const order = s.days.map((_, i) => i).sort((a, b) => s.days[a]! - s.days[b]!);
      for (const k of ["days", "modal", "low", "high"] as const) s[k] = order.map((i) => s[k][i]!);
    }
    const k = snap.crops[s.crop];
    if (k) byCrop.set(k, [...(byCrop.get(k) ?? []), s]);
  }
  return (built = { stamp: mark, byKey, byCrop });
}

export function readStore(now = Date.now()) {
  const snap = load(), { byKey, byCrop } = build();
  return { source: snap.source, crops: snap.crops, byKey, byCrop, unread: unreadDays(now), reading: running !== null };
}
