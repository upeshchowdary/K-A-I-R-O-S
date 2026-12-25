// @vitest-environment node
/** The store adds newer days in the background, newest first, and survives a source that is down. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/market-report-server", () => ({ latestMarketReport: vi.fn(), readMarketDay: vi.fn(), storedMarketDay: vi.fn(async () => null) }));
const NOW = Date.parse("2026-12-24T10:00:00+05:30");
const row = (modal: string, crop = "tomato") => ({ district: "Chittoor", market: "Madanapalle APMC", id: "IN-AP.mkt.madanapalle-apmc", crop, variety: "tomato.local", grade: "faq", min: null, modal, max: null });
const report = (day: string, rows = [row("1200")]) => ({ day, checked: `${day}T18:00:00+05:30`, rejected: 0, rows });

let dir = "";
async function open() {
  vi.resetModules();
  const server = await import("@/lib/market-report-server");
  return { store: await import("@/lib/forecast/store"), read: vi.mocked(server.readMarketDay) };
}
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "outlook-"));
  fs.mkdirSync(path.join(dir, "data/forecast"), { recursive: true });
  fs.writeFileSync(path.join(dir, "data/forecast/history.json"), JSON.stringify({
    source: "AGMARKNET", first: "2026-12-11", last: "2026-12-20", settled: "2026-12-20", crops: { tomato: "tomato" },
    series: [["IN-AP.mkt.madanapalle-apmc", "tomato", "tomato.local", "faq", [0, 9], [1000, 1100], [900, 1300]]],
  }));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }); });
const KEY = JSON.stringify(["IN-AP.mkt.madanapalle-apmc", "tomato", "tomato.local", "faq"]);

describe("recent reports for the outlook", () => {
  it("starts from the committed days and names the ones not read yet", async () => {
    const { store } = await open();
    const s = store.readStore(NOW);
    expect(s.byKey.get(KEY)!.modal).toEqual([1000, 1100]);
    expect(s.unread).toEqual(["2026-12-23", "2026-12-22", "2026-12-21"]);
  });

  it("takes the days the site has already read before asking for any, and reads only the rest", async () => {
    const { store, read } = await open();
    const { storedMarketDay } = await import("@/lib/market-report-server");
    vi.mocked(storedMarketDay).mockImplementation(async (day) => (day === "2026-12-24" ? null : { at: NOW - 60_000, report: report(day) }));
    read.mockImplementation(async (day) => report(day));
    const done = store.refresh(NOW, 0);
    await store.storedIn();
    expect(store.readStore(NOW).unread).toEqual([]);
    await done;
    expect(read.mock.calls.map(([day]) => day)).toEqual(["2026-12-24"]);
    vi.mocked(storedMarketDay).mockImplementation(async () => null);
  });

  it("reads missing days newest first, keeps only followed crops, and remembers them after a restart", async () => {
    const { store, read } = await open();
    read.mockImplementation(async (day) => report(day, [row("1200"), row("99", "wood")]));
    await store.refresh(NOW, 0);
    expect(read.mock.calls.map((c) => c[0])).toEqual(["2026-12-24", "2026-12-23", "2026-12-22", "2026-12-21"]);
    expect(store.readStore(NOW)).toMatchObject({ unread: [], reading: false });
    expect(store.readStore(NOW).byKey.get(KEY)!.modal).toEqual([1000, 1100, 1200, 1200, 1200, 1200]);
    expect(store.readStore(NOW).byKey.size).toBe(1);
    const again = await open();
    expect(again.store.readStore(NOW).byKey.get(KEY)!.days.length).toBe(6);
  });

  it("reads the snapshot's last two days once more, and the newer reading wins", async () => {
    const f = path.join(dir, "data/forecast/history.json"), snap = JSON.parse(fs.readFileSync(f, "utf8"));
    fs.writeFileSync(f, JSON.stringify({ ...snap, settled: "2026-12-18" }));
    const { store, read } = await open();
    read.mockImplementation(async (day) => report(day));
    await store.refresh(NOW, 0);
    expect(read.mock.calls.map((c) => c[0])).toEqual(["2026-12-24", "2026-12-23", "2026-12-22", "2026-12-21", "2026-12-20", "2026-12-19"]);
    // 1100 on 20 December was a first reading; the later one said 1200
    expect(store.readStore(NOW).byKey.get(KEY)!.modal).toEqual([1000, 1200, 1200, 1200, 1200, 1200, 1200]);
  });

  it("does not fill a holiday: a day read with no report leaves no price and is not asked for again", async () => {
    const { store, read } = await open();
    read.mockImplementation(async (day) => report(day, day === "2026-12-21" ? [] : [row("1200")]));
    await store.refresh(NOW, 0);
    expect(store.readStore(NOW).byKey.get(KEY)!.days.length).toBe(5);
    expect(store.readStore(NOW).unread).toEqual([]);
  });

  it("stops asking a source that is down, keeps the old days, and tries again later", async () => {
    const { store, read } = await open();
    read.mockRejectedValue(new Error("down"));
    await store.refresh(NOW, 0);
    expect(read).toHaveBeenCalledTimes(3);
    expect(store.readStore(NOW).unread.length).toBe(3);
    expect(store.readStore(NOW).byKey.get(KEY)!.days.length).toBe(2);
    read.mockImplementation(async (day) => report(day));
    vi.setSystemTime(NOW + 11 * 60_000);
    await store.refresh(NOW + 11 * 60_000, 0);
    expect(store.readStore(NOW).unread).toEqual([]);
  });

  it("reads a day again that was read too early, even when the server was off for days after", async () => {
    const early = await open();
    early.read.mockImplementation(async (day) => report(day, day === "2026-12-24" ? [] : [row("1200")]));
    await early.store.refresh(NOW, 0);
    const later = NOW + 5 * 86_400_000;
    vi.setSystemTime(later);
    const { store, read } = await open();
    read.mockImplementation(async (day) => report(day));
    await store.refresh(later, 0);
    expect(read.mock.calls.map((c) => c[0])).toContain("2026-12-24");
    expect(store.readStore(later).byKey.get(KEY)!.days.length).toBe(11);
  });

  it("keeps days in order when the snapshot's last day fails its second reading and the day before does not", async () => {
    const f = path.join(dir, "data/forecast/history.json"), snap = JSON.parse(fs.readFileSync(f, "utf8"));
    fs.writeFileSync(f, JSON.stringify({ ...snap, settled: "2026-12-18" }));
    const { store, read } = await open();
    read.mockImplementation(async (day) => { if (day === "2026-12-20") throw new Error("down"); return report(day); });
    await store.refresh(NOW, 0);
    const s = store.readStore(NOW).byKey.get(KEY)!;
    expect(s.days).toEqual([...s.days].sort((a, b) => a - b));
    expect(s.modal[s.days.length - 5]).toBe(1100);
  });

  it("an old saved reading never replaces a snapshot made after it", async () => {
    const first = await open();
    first.read.mockImplementation(async (day) => report(day, [row("900")]));
    await first.store.refresh(NOW, 0);
    const f = path.join(dir, "data/forecast/history.json"), snap = JSON.parse(fs.readFileSync(f, "utf8"));
    fs.writeFileSync(f, JSON.stringify({ ...snap, made: new Date(NOW + 86_400_000).toISOString(), last: "2026-12-24", settled: "2026-12-22", series: [["IN-AP.mkt.madanapalle-apmc", "tomato", "tomato.local", "faq", [13], [1300], [null, null]]] }));
    expect((await open()).store.readStore(NOW).byKey.get(KEY)!.modal).toEqual([1300]);
  });

  it("does not go through the other unread days when the source is down", async () => {
    const later = NOW + 6 * 86_400_000;
    vi.setSystemTime(later);
    const { store, read } = await open();
    read.mockRejectedValue(new Error("down"));
    await store.refresh(later, 0);
    await store.refresh(later + 15_000, 0);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("counts days in India time around midnight", async () => {
    const { store } = await open();
    expect(store.readStore(Date.parse("2026-12-22T23:59:00+05:30")).unread).toEqual(["2026-12-21"]);
    expect(store.readStore(Date.parse("2026-12-23T00:01:00+05:30")).unread).toEqual(["2026-12-22", "2026-12-21"]);
  });

  it("reads yesterday again after half an hour, because mandis report late", async () => {
    const { store, read } = await open();
    read.mockImplementation(async (day) => report(day));
    await store.refresh(NOW, 0);
    read.mockClear();
    await store.refresh(NOW + 60_000, 0);
    expect(read).not.toHaveBeenCalled();
    read.mockImplementation(async (day) => report(day, [row("1500")]));
    vi.setSystemTime(NOW + 31 * 60_000);
    await store.refresh(NOW + 31 * 60_000, 0);
    expect(read.mock.calls.map((c) => c[0])).toEqual(["2026-12-24", "2026-12-23"]);
    expect(store.readStore(NOW).byKey.get(KEY)!.modal.at(-1)).toBe(1500);
  });
});
