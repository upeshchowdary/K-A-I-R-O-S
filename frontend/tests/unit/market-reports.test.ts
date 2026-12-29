import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/markets/route";
import { combineReports, marketDay, reconcileMarketDay, type MarketReport } from "@/lib/market-report";
import { latestMarketReport, readMarketDay } from "@/lib/market-report-server";

vi.mock("@/lib/market-report-server", () => ({
  latestMarketReport: vi.fn(), readMarketDay: vi.fn(),
}));
const request = (day: string) => GET(new Request("http://localhost/api/markets?day=" + day));

describe("daily market reports", () => {
  beforeEach(() => vi.resetAllMocks());

  it("labels agreements, withholds conflicts, and never applies a current quote to another date", () => {
    const day = "2026-12-15";
    const row = { id: "m", crop: "paddy", grade: "FAQ", variety: null, market: "Mandi", district: "District",
      min: null, modal: "2000.00", max: "2010" };
    const primary = { day, checked: day + "T01:00:00Z", rejected: 0, rows: [row, { ...row, id: "other" }] };
    const current = { ...primary, rows: [{ ...row, modal: "2000" }, { ...row, id: "other", max: "2011" }, { ...row, grade: null }] };
    const report = reconcileMarketDay(day, primary, current);
    expect(report.rows.map(r => r.release)).toEqual(["Both OGD releases", "Current-day"]);
    expect(report.disagreements).toBe(1);
    expect(reconcileMarketDay(day, null, current).rows).toHaveLength(3);
    expect(reconcileMarketDay(day, primary, { ...current, day: "2026-12-14" }).rows.every(r => r.release === "Variety-wise")).toBe(true);
    expect(() => reconcileMarketDay("2026-12-14", null, current)).toThrow();
  });

  it("uses the Indian calendar at the UTC day boundary", () => {
    expect(marketDay(0, Date.parse("2026-12-13T18:30:00Z"))).toBe("2026-12-14");
    expect(marketDay(1, Date.parse("2026-12-13T18:30:00Z"))).toBe("2026-12-13");
  });

  it("uses the latest report per exact series and retains dates and coverage gaps", () => {
    const row = { id: "m", crop: "paddy", variety: "common", grade: "FAQ", market: "Mandi",
      district: "District", min: null, modal: "2000", max: null };
    const previous: MarketReport = { day: "2026-12-12", checked: "2026-12-13T01:00:00Z", rejected: 1,
      rows: [row, { ...row, grade: null }] };
    const recent: MarketReport = { day: "2026-12-14", checked: "2026-12-14T09:30:00Z", rejected: 0,
      rows: [{ ...row, modal: "2150" }] };
    const result = combineReports([previous, recent], ["2026-12-14","2026-12-13","2026-12-12"]);
    expect(result.rows.map(r => [r.grade, r.modal, r.reportedDay])).toEqual([
      ["FAQ", "2150", "2026-12-14"], [null, "2000", "2026-12-12"],
    ]);
    expect(result.coverage?.unavailable).toEqual(["2026-12-13"]);
    expect(result.rejected).toBe(1);
  });

  it("rejects unsupported dates before requesting data", async () => {
    for (const value of ["yesterday", "2026-02-31", marketDay(-1), marketDay(36)]) {
      expect((await request(value)).status).toBe(400);
    }
    expect(readMarketDay).not.toHaveBeenCalled();
  });

  it("keeps an older report's actual date in latest mode", async () => {
    const report = { day: marketDay(2), checked: new Date().toISOString(), rejected: 0, rows: [] };
    vi.mocked(latestMarketReport).mockResolvedValue(report);
    expect(await (await request("latest")).json()).toEqual(report);
  });

  it("distinguishes provider failure from an empty dated report and hides internal errors", async () => {
    const day = marketDay();
    vi.mocked(readMarketDay).mockRejectedValueOnce(new Error("internal detail"));
    const failed = await request(day);
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain("internal detail");
    vi.mocked(readMarketDay).mockResolvedValue({ day, checked: new Date().toISOString(), rejected: 0, rows: [] });
    const empty = await request(day);
    expect(empty.status).toBe(200);
    expect((await empty.json()).rows).toEqual([]);
  });
});
