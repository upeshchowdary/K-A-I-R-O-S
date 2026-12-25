import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { assignMarketDistrict, combineReports, marketDay, marketReport, reconcileMarketDay, type MarketReport } from "@/lib/market-report";
import { cached, cachedStale } from "@/lib/maps/server/cache";
import { heldMarketDay, remoteLatest, remoteMarketDay } from "@/lib/market-report-remote";
import { pricesFrom } from "@/lib/server/backend";

const run = promisify(execFile);
let nextRead = 0;

// Fixed executable and script. Only an ISO date reaches the approved Python adapter.
async function readRelease(day: string): Promise<MarketReport> {
  const key = day === "current" ? "current:" + marketDay() : day;
  return cached("ogd-release:district-v1:" + key, 15 * 60_000, async () => {
    const start = Math.max(Date.now(), nextRead);
    if (start - Date.now() > 30_000) throw new Error("Provider busy");
    nextRead = start + 6_000;
    await new Promise((done) => setTimeout(done, Math.max(0, start - Date.now())));
    const root = resolve(/*turbopackIgnore: true*/ process.cwd(), "..");
    const python = process.env.KAIROS_PYTHON || resolve(root, process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python");
    const script = resolve(root, "scripts/market_report.py");
    const { stdout } = await run(python, [script, day], {
      cwd: root, timeout: 40_000, maxBuffer: 4_000_000, windowsHide: true,
    });
    const report = marketReport.parse(JSON.parse(stdout));
    if (day !== "current" && report.day !== day) throw new Error("Wrong market day");
    return { ...report, rows: report.rows.map(assignMarketDistrict) };
  });
}

export async function readMarketDay(day: string): Promise<MarketReport> {
  const from = pricesFrom();
  if (from.by === "backend") return remoteMarketDay(from.base, day);
  const [history, current] = await Promise.all([
    readRelease(day).catch(() => null),
    day >= marketDay(3) ? readRelease("current").catch(() => null) : null,
  ]);
  return reconcileMarketDay(day, history, current);
}

/** A day this server need not ask for again: kept between functions when the backend reads the prices. Python on this computer keeps its own. */
export async function storedMarketDay(day: string) {
  return pricesFrom().by === "backend" ? heldMarketDay(day) : null;
}

export async function latestMarketReport(): Promise<MarketReport> {
  const from = pricesFrom();
  if (from.by === "backend") return remoteLatest(from.base);
  const now = Date.now();
  // A fresh read takes ~25 s (the provider is paced at one call per 6 s); answer from the
  // last read of today while the next one loads.
  return cachedStale("ogd-latest-series:district-v1:" + marketDay(0, now), 900_000, 6 * 3_600_000, async () => {
    const days = Array.from({ length: 4 }, (_, offset) => marketDay(offset, now));
    const reports = await Promise.all(days.map(day => readMarketDay(day).catch(() => null)));
    return combineReports(reports.filter(report => report !== null), days);
  });
}
