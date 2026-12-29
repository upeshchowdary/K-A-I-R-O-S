/**
 * Mandi prices from the KAIROS backend, for a server without Python. The backend sleeps when nobody asks and needs up
 * to a minute to wake, so an answer comes from what is already known: the stored reading of each release, then the
 * snapshot written at build time. Newer readings load behind it. Only when nothing at all is known does a visitor wait.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { assignMarketDistrict, combineReports, marketDay, marketReport, reconcileMarketDay, type MarketReport } from "@/lib/market-report";
import { cached } from "@/lib/maps/server/cache";
import { kept, known, peek } from "@/lib/server/keep";

interface Held { at: number; report: MarketReport }
/** waking up, the provider's own 30 s, and the backend's pause between two questions to it */
const PATIENCE = 120_000;
const FRESH = 15 * 60, SETTLED = 86_400; // seconds; a day older than three days hardly changes
const REST = 5 * 60_000; // after a failure, leave that release alone for a while if there is something else to show
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const missed = new Map<string, number>();
const key = (day: string) => `prices:v1:${day}`;
const life = (day: string) => (day === "current" || day >= marketDay(3) ? FRESH : SETTLED);

async function read(base: string, day: string): Promise<Held> {
  const until = Date.now() + PATIENCE;
  for (let refusals = 0; ; ) {
    const left = until - Date.now();
    if (left <= 0) throw new Error("The price service did not answer in time");
    const res = await fetch(`${base}/api/v1/market-report?day=${day}`, {
      cache: "no-store", redirect: "error", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(left),
    }).catch(() => null);
    if (res?.ok) {
      const report = marketReport.parse(await res.json());
      if (day !== "current" && report.day !== day) throw new Error("Wrong market day");
      return { at: Date.now(), report: { ...report, rows: report.rows.map(assignMarketDistrict) } };
    }
    // 502 and 504 are the host's, while the backend starts. A 503 is the backend's own: ask once more, then believe it.
    if (res && !(res.status === 502 || res.status === 504 || (res.status === 503 && refusals++ < 1))) throw new Error(`The price service answered ${res.status}`);
    const asked = Number(res?.headers.get("Retry-After"));
    await pause(Math.min(asked > 0 ? asked * 1000 : 3_000, 15_000));
  }
}

const reading = (base: string, day: string) => () => cached(key(day), 60_000, () => read(base, day)).then(
  (held) => { missed.delete(day); return held; },
  (e) => { missed.set(day, Date.now()); throw e; },
);
const load = (base: string, day: string): Promise<Held> => kept(key(day), life(day), reading(base, day));

const snapshotSchema = z.object({ releases: z.record(z.string(), z.object({ at: z.number(), report: z.unknown() })) });
let snapshot: Map<string, Held> | null = null;
/** Written by scripts/price-snapshot.mjs before the build. No file, or a damaged one, only means there is none. */
function atBuild(): Map<string, Held> {
  if (snapshot) return snapshot;
  snapshot = new Map();
  try {
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ process.cwd(), "data/prices/snapshot.json"), "utf8");
    for (const [day, { at, report }] of Object.entries(snapshotSchema.parse(JSON.parse(raw)).releases)) {
      const ok = marketReport.safeParse(report);
      if (ok.success && (day === "current" || ok.data.day === day)) snapshot.set(day, { at, report: { ...ok.data, rows: ok.data.rows.map(assignMarketDistrict) } });
    }
  } catch { /* built without one */ }
  return snapshot;
}

const newer = (a: Held | null, b: Held | null) => (a && b ? (a.at >= b.at ? a : b) : a ?? b);
const isDue = (day: string, h: Held | null) => !h || Date.now() - h.at > life(day) * 1000;
async function held(day: string): Promise<Held | null> {
  return newer(await peek<Held>(key(day)), atBuild().get(day) ?? null);
}

/** What is known of a release now. `soon`: a newer reading is due and not in it yet. */
async function look(base: string, day: string): Promise<{ held: Held | null; soon: boolean }> {
  const built = atBuild().get(day) ?? null, resting = Date.now() - (missed.get(day) ?? 0) < REST;
  const stored = await known<Held>(key(day), life(day), resting || !isDue(day, built) ? () => Promise.reject(new Error("Not asked now")) : reading(base, day));
  const best = newer(stored, built), due = isDue(day, best);
  return { held: best, soon: due && (!!best || !resting) };
}

const day1 = (day: string, get: (release: string) => Held | null | undefined): MarketReport | null => {
  try { return reconcileMarketDay(day, get(day)?.report ?? null, get("current")?.report ?? null); } catch { return null; }
};
const join = (days: string[], get: (release: string) => Held | null | undefined): MarketReport | null => {
  const reports = days.map((d) => day1(d, get)).filter((r) => r !== null);
  return reports.length ? combineReports(reports, days) : null;
};
const flag = (report: MarketReport, older: boolean): MarketReport => (older ? { ...report, older } : report);
const wait = async (base: string, releases: string[]) => new Map(await Promise.all(releases.map(async (d) => [d, await load(base, d).catch(() => null)] as const)));

export async function remoteMarketDay(base: string, day: string): Promise<MarketReport> {
  const releases = day >= marketDay(3) ? [day, "current"] : [day];
  const seen = new Map(await Promise.all(releases.map(async (d) => [d, await look(base, d)] as const)));
  const known = day1(day, (d) => seen.get(d)?.held);
  if (known) return flag(known, [...seen.values()].some((x) => x.soon));
  const read = await wait(base, releases);
  return reconcileMarketDay(day, read.get(day)?.report ?? null, read.get("current")?.report ?? null);
}

/** Stored or built in, without asking anybody. `at`: when it was read. */
export async function heldMarketDay(day: string): Promise<Held | null> {
  const known = new Map(await Promise.all([day, "current"].map(async (d) => [d, await held(d)] as const)));
  const report = day1(day, (d) => known.get(d));
  const at = [...known.values()].flatMap((h) => (h?.report.day === day ? [h.at] : []));
  return report && { at: Math.min(...at), report };
}

const LAST = "prices:v1:last";
export async function remoteLatest(base: string): Promise<MarketReport> {
  const days = Array.from({ length: 4 }, (_, offset) => marketDay(offset)), releases = [...days, "current"];
  const seen = new Map(await Promise.all(releases.map(async (d) => [d, await look(base, d)] as const)));
  const all = [...seen.values()], soon = all.some((x) => x.soon);
  const now = join(days, (d) => seen.get(d)?.held);
  const settled = !all.some((x) => x.soon && !x.held);
  if (now?.rows.length && settled) {
    if (!soon) await kept(LAST, FRESH, async () => now).catch(() => {});
    return flag(now, soon);
  }
  // Some of the last days are still being read: the last full answer, with its own dates, beats a handful of rows.
  const built = atBuild(), builtIn = join([...new Set([...built.values()].map((h) => h.report.day))].sort().reverse(), (d) => built.get(d));
  const full = [await peek<MarketReport>(LAST), builtIn].filter((r): r is MarketReport => !!r?.rows.length).sort((a, b) => b.day.localeCompare(a.day) || b.checked.localeCompare(a.checked))[0];
  const best = now?.rows.length && now.rows.length * 2 >= (full?.rows.length ?? 0) ? now : full;
  if (best) return flag(best, soon || all.some((x) => !x.held));
  const read = await wait(base, releases);
  const first = join(days, (d) => read.get(d));
  if (!first) throw new Error("No recent report could be retrieved");
  return first;
}
