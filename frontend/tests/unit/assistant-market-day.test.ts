import { beforeEach, describe, expect, it, vi } from "vitest";
import { marketDay, type MarketReport } from "@/lib/market-report";

vi.mock("@/lib/market-report-server", () => ({ latestMarketReport: vi.fn(), readMarketDay: vi.fn() }));
const server = await import("@/lib/market-report-server");
const { executeTool } = await import("@/lib/assistant/server/tools");

const ctx = () => ({
  session: { currentRoute: "/app/today", locale: "en", farmId: "farm-kothapalli", seasonId: "ssn-kharif-2026" },
  steps: [], uiActions: [], cards: [], confirmation: null, contextPatch: {},
}) as unknown as Parameters<typeof executeTool>[2];

const report = (day: string, modal: string): MarketReport => ({
  day, checked: `${day}T10:00:00+05:30`, rejected: 0,
  rows: [{ district: "Guntur", market: "Guntur", id: "g1", crop: "chilli", variety: null, grade: null, min: null, modal, max: null, reportedDay: day }],
});

describe("Ask KAIROS prices for a named day", () => {
  beforeEach(() => vi.resetAllMocks());

  it("reads yesterday's report, not the latest one", async () => {
    const y = marketDay(1);
    vi.mocked(server.readMarketDay).mockResolvedValue(report(y, "14000"));
    vi.mocked(server.latestMarketReport).mockResolvedValue(report(marketDay(), "15500"));
    const out = JSON.parse(await executeTool("reported_market_prices", JSON.stringify({ district: "Guntur", crop: "chilli", day: "yesterday" }), ctx()));
    expect(server.readMarketDay).toHaveBeenCalledWith(y);
    expect(server.latestMarketReport).not.toHaveBeenCalled();
    expect(out).toMatchObject({ requestedDay: y, totalMatches: 1, highestModal: { modalInr: "14000", reportedDay: y } });
  });

  it("keeps the latest report when no day is named", async () => {
    vi.mocked(server.latestMarketReport).mockResolvedValue(report(marketDay(), "15500"));
    const out = JSON.parse(await executeTool("reported_market_prices", JSON.stringify({ district: "Guntur" }), ctx()));
    expect(server.readMarketDay).not.toHaveBeenCalled();
    expect(out.requestedDay).toBeUndefined();
    expect(out.highestModal.modalInr).toBe("15500");
  });

  it("refuses a date outside the report window instead of guessing", async () => {
    for (const day of [marketDay(-1), marketDay(36), "last week", "2026-13-40"]) {
      const out = JSON.parse(await executeTool("reported_market_prices", JSON.stringify({ day }), ctx()));
      expect(out.available).toBe(false);
    }
    expect(server.readMarketDay).not.toHaveBeenCalled();
    expect(server.latestMarketReport).not.toHaveBeenCalled();
  });
});
