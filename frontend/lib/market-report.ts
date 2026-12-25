import { z } from "zod";
import directory from "./market-districts.json";

export const apDistrictNames = Object.values(directory.districts).sort((a, b) => a.localeCompare(b));
const marketDistricts: Record<string, string> = directory.marketDistricts;
const districtNames: Record<string, string> = directory.districts;
const districtKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const districtLookup = new Map(apDistrictNames.map(name => [districtKey(name), name]));
for (const [alias, id] of Object.entries(directory.aliases)) {
  districtLookup.set(districtKey(alias), districtNames[id]!);
}
export function canonicalDistrict(name: string): string {
  return districtLookup.get(districtKey(name.replace(/\s+district$/i, "").trim())) ?? name;
}

const price = z.string().regex(/^\d+(\.\d+)?$/);
export const marketReport = z.object({
  day: z.iso.date(),
  checked: z.iso.datetime({ offset: true }),
  rejected: z.number().int().nonnegative(),
  /** set by this site: a newer reading is due and is not in here yet */
  older: z.boolean().optional(),
  disagreements: z.number().int().nonnegative().optional(),
  coverage: z.object({ from: z.iso.date(), to: z.iso.date(), unavailable: z.array(z.iso.date()) }).optional(),
  rows: z.array(z.object({
    district: z.string(), reportedDistrict: z.string().optional(), market: z.string(), id: z.string(), crop: z.string(),
    variety: z.string().nullable(), grade: z.string().nullable(),
    min: price.nullable(), modal: price, max: price.nullable(),
    release: z.enum(["Variety-wise", "Current-day", "Both OGD releases"]).optional(),
    reportedDay: z.iso.date().optional(), retrievedAt: z.iso.datetime({ offset: true }).optional(),
  })),
});
export type MarketReport = z.infer<typeof marketReport>;
type ReportRow = MarketReport["rows"][number];
export function assignMarketDistrict(row: ReportRow): ReportRow {
  const district = districtNames[marketDistricts[row.id] ?? ""];
  return district ? { ...row, district, reportedDistrict: row.reportedDistrict ?? row.district } : row;
}
const seriesKey = (row: ReportRow) => JSON.stringify([row.id, row.crop, row.variety, row.grade]);
const decimal = (s: string | null) => s?.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1") ?? null;

export function reconcileMarketDay(day: string, history: MarketReport | null, current: MarketReport | null): MarketReport {
  const reports = [history, current].filter((r): r is MarketReport => r !== null && r.day === day);
  if (!reports.length) throw new Error("No report for requested day");
  const rows = new Map<string, ReportRow>();
  let disagreements = 0;
  for (const report of reports) {
    for (const row of report.rows) {
      const key = seriesKey(row);
      const previous = rows.get(key);
      if (previous && (["min","modal","max"] as const).some(field => decimal(previous[field]) !== decimal(row[field]))) {
        rows.delete(key);
        disagreements++;
      } else {
        rows.set(key, { ...row, retrievedAt: report.checked, release: previous ? "Both OGD releases" :
          report === history ? "Variety-wise" : "Current-day" });
      }
    }
  }
  return { day, checked: reports.map(r => r.checked).sort().at(-1)!, rows: [...rows.values()],
    rejected: reports.reduce((total, r) => total + r.rejected, 0), disagreements };
}

/** Reports may arrive at different times. A newer price replaces only the exact same series. */
export function combineReports(reports: MarketReport[], days: string[]): MarketReport {
  const newest = [...reports].sort((a,b) => b.day.localeCompare(a.day));
  if (!newest.length) throw new Error("No report available");
  const series = new Map<string, MarketReport["rows"][number]>();
  for (const report of newest) {
    for (const row of report.rows) {
      const key = seriesKey(row);
      if (!series.has(key)) series.set(key, { ...row, reportedDay: report.day, retrievedAt: row.retrievedAt ?? report.checked });
    }
  }
  const publishedDays = new Set(newest.map(report => report.day));
  return {
    day: newest.find(report => report.rows.length)?.day ?? newest[0]!.day,
    checked: newest.map(report => report.checked).sort().at(-1)!,
    rows: [...series.values()],
    rejected: newest.reduce((total, report) => total + report.rejected, 0),
    disagreements: newest.reduce((total, report) => total + (report.disagreements ?? 0), 0),
    coverage: { from: days[days.length - 1]!, to: days[0]!, unavailable: days.filter(day => !publishedDays.has(day)) },
  };
}

export function marketDay(offset = 0, now = Date.now()) {
  return new Date(now + 19_800_000 - offset * 86_400_000).toISOString().slice(0, 10);
}
