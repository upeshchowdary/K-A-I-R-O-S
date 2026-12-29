// @vitest-environment node
/** Prices from the backend: what is known is shown at once with its own dates, failures are never kept, and one ping wakes the backend for everybody. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { marketDay } from "@/lib/market-report";

/** Next's data cache, as its guide describes it: old values are returned while the loader runs behind, a loader that throws stores nothing. */
const store = new Map<string, { at: number; body: string }>();
const behind: Promise<unknown>[] = [];
/** Online the store itself says "old", to every reader whatever time it allows, and a request reloads a key only once: with the loader of its first reader. */
let online: Set<string> | null = null;
vi.mock("next/cache", () => ({
  unstable_cache: (load: () => Promise<unknown>, [key]: string[], { revalidate }: { revalidate: number }) => async () => {
    const id = `${load}-${key}`, hit = store.get(id);
    const fill = async () => { const v = await load(); store.set(id, { at: Date.now(), body: JSON.stringify(v) }); return v; };
    if (!hit) return fill();
    if (online ? Date.now() - hit.at > 900_000 && !online.has(id) : Date.now() - hit.at > revalidate * 1000) { online?.add(id); behind.push(fill().catch(() => {})); }
    return JSON.parse(hit.body);
  },
}));
const after = vi.fn();
vi.mock("next/server", () => ({ after }));

const BASE = "https://backend.example";
const row = (modal: string) => ({ district: "Guntur", market: "Guntur APMC", id: "IN-AP.mkt.guntur-apmc", crop: "paddy", variety: null, grade: null, min: null, modal, max: null });
const report = (day: string, modal = "2000") => ({ day, checked: `${day}T12:00:00+05:30`, rejected: 0, rows: [row(modal)] });
const net = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const settle = () => new Promise((r) => setTimeout(r, 20));
/** every release answers with its own day; "current" is yesterday's */
const answering = async (url: string) => { const day = new URL(url).searchParams.get("day")!; return Response.json(report(day === "current" ? marketDay(1) : day)); };
const hold = (day: string, at: number, value: object = report(day)) => store.set(`kairos-prices:v1:${day}`, { at, body: JSON.stringify({ at, report: value }) });

let dir = "";
/** a new function instance: nothing in memory */
async function fresh() { vi.resetModules(); return import("@/lib/market-report-server"); }
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "prices-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  store.clear(); behind.length = 0; online = null; after.mockReset(); net.mockReset(); net.mockImplementation(answering);
  vi.stubGlobal("fetch", net);
  vi.stubEnv("KAIROS_PRICES_URL", BASE); vi.stubEnv("VERCEL", ""); vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }); });

describe("who reads the prices", () => {
  const who = async (env: Record<string, string>) => { for (const k of ["KAIROS_PRICES_URL", "VERCEL", "NEXT_PUBLIC_API_BASE_URL"]) vi.stubEnv(k, env[k] ?? ""); return (await import("@/lib/server/backend")).pricesFrom(); };
  it("uses Python here and on Render, the backend on Vercel or where its address is given", async () => {
    expect(await who({})).toEqual({ by: "python" });
    expect(await who({ NEXT_PUBLIC_API_BASE_URL: BASE })).toEqual({ by: "python" });
    expect(await who({ KAIROS_PRICES_URL: BASE })).toEqual({ by: "backend", base: BASE });
    expect(await who({ VERCEL: "1", NEXT_PUBLIC_API_BASE_URL: BASE })).toEqual({ by: "backend", base: BASE });
  });
  it("says what is missing on Vercel instead of trying Python", async () => {
    await expect(who({ VERCEL: "1" })).rejects.toThrow(/KAIROS_PRICES_URL/);
    await expect(who({ VERCEL: "1", KAIROS_PRICES_URL: "http://127.0.0.1:8000" })).rejects.toThrow(/not valid/);
  });
});

describe("one day from the backend", () => {
  const old = marketDay(10);
  it("waits when nothing is known, then answers the next function from the store", async () => {
    const got = await (await fresh()).readMarketDay(old);
    expect(got).toMatchObject({ day: old, rows: [{ modal: "2000" }] });
    expect(got.older).toBeUndefined();
    expect(net).toHaveBeenCalledTimes(1);
    expect(net.mock.calls[0]![0]).toBe(`${BASE}/api/v1/market-report?day=${old}`);
    await (await fresh()).readMarketDay(old);
    expect(net).toHaveBeenCalledTimes(1);
  });
  it("refuses a report of another day or of another shape, and stores neither", async () => {
    net.mockImplementation(async () => Response.json(report(marketDay(11))));
    await expect((await fresh()).readMarketDay(old)).rejects.toThrow();
    net.mockImplementation(async () => Response.json({ ...report(old), rows: [{ ...row("2000"), modal: "about 2000" }] }));
    await expect((await fresh()).readMarketDay(old)).rejects.toThrow();
    expect(store.size).toBe(0);
  });
  it("asks again while the backend starts, and does not keep a failure", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      net.mockResolvedValueOnce(new Response("", { status: 502 }));
      const got = (await fresh()).readMarketDay(old);
      await vi.advanceTimersByTimeAsync(4_000);
      expect((await got).day).toBe(old);
      store.clear(); net.mockImplementation(async () => new Response("", { status: 503, headers: { "Retry-After": "6" } }));
      const failed = expect((await fresh()).readMarketDay(old)).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(20_000);
      await failed;
      expect(store.size).toBe(0);
    } finally { vi.useRealTimers(); }
  });
});

describe("the latest report", () => {
  it("shows stored prices at once, marked as older, while the new ones load behind", async () => {
    const at = Date.now() - 3_600_000;
    for (const d of [0, 1, 2, 3].map((n) => marketDay(n))) hold(d, at, report(d, "1900"));
    hold("current", at, report(marketDay(1), "1900"));
    let open!: () => void; const asleep = new Promise<void>((r) => { open = r; });
    net.mockImplementation(async (url) => { await asleep; const r = await (await answering(url)).json(); return Response.json({ ...r, rows: [row("2100")] }); });
    const first = await (await fresh()).latestMarketReport();
    expect(first).toMatchObject({ day: marketDay(), older: true, rows: [{ modal: "1900", reportedDay: marketDay() }] });
    open(); await settle(); await Promise.all(behind);
    const next = await (await fresh()).latestMarketReport();
    expect(next.rows[0]!.modal).toBe("2100");
    expect(next.older).toBeUndefined();
  });
  it("falls back to the prices of the build, with their own dates, and never to a wait", async () => {
    fs.mkdirSync(path.join(dir, "data/prices"), { recursive: true });
    const then = marketDay(12);
    fs.writeFileSync(path.join(dir, "data/prices/snapshot.json"), JSON.stringify({ releases: { [then]: { at: Date.now() - 12 * 86_400_000, report: report(then) }, "2026-01-01": { at: 1, report: { day: "broken" } } } }));
    net.mockImplementation(() => new Promise(() => {})); // asleep for ever
    const got = await (await fresh()).latestMarketReport();
    expect(got).toMatchObject({ day: then, older: true, rows: [{ reportedDay: then }] });
  });
  it("after days without a visit, the last full answer stands in until the new days are read", async () => {
    store.set("kairos-prices:v1:last", { at: 1, body: JSON.stringify({ ...report(marketDay(9)), rows: [{ ...row("1800"), reportedDay: marketDay(9) }] }) });
    net.mockImplementation(() => new Promise(() => {}));
    expect(await (await fresh()).latestMarketReport()).toMatchObject({ day: marketDay(9), older: true, rows: [{ modal: "1800" }] });
  });
  it("online too, the visit that finds old prices brings the new ones", async () => {
    const at = Date.now() - 20 * 3_600_000;
    for (const d of [0, 1, 2, 3].map((n) => marketDay(n))) hold(d, at, report(d, "1900"));
    hold("current", at, report(marketDay(1), "1900"));
    online = new Set(); expect(await (await fresh()).latestMarketReport()).toMatchObject({ older: true, rows: [{ modal: "1900" }] });
    await settle(); await Promise.all(behind);
    online = new Set(); const next = await (await fresh()).latestMarketReport();
    expect(next.rows[0]!.modal).toBe("2000"); expect(next.older).toBeUndefined();
  });
  it("on Vercel, holds the function open for the loading", async () => {
    vi.stubEnv("VERCEL", "1");
    hold(marketDay(), Date.now() - 3_600_000);
    await (await fresh()).latestMarketReport();
    expect(after).toHaveBeenCalled();
  });
});

describe("waking the backend", () => {
  const route = async () => { vi.resetModules(); return (await import("@/app/api/wake/route")).POST; };
  const visit = (headers: Record<string, string> = {}) => new Request("https://site.example/api/wake?url=https://evil.example", { method: "POST", headers, body: "https://evil.example" });
  it("answers at once and shares one ping, to the fixed address only", async () => {
    net.mockImplementation(async () => { await settle(); return Response.json({ status: "ok" }); });
    const post = await route();
    const answers = await Promise.all([post(visit()), post(visit()), post(visit())]);
    expect(answers.map((r) => r.status)).toEqual([204, 204, 204]);
    await settle(); await settle();
    await (await route())(visit()); await settle(); // another function
    expect(net.mock.calls.map((c) => c[0])).toEqual([`${BASE}/api/v1/health/live`]);
  });
  it("does nothing without an address, and refuses other sites", async () => {
    vi.stubEnv("KAIROS_PRICES_URL", "");
    const post = await route();
    expect((await post(visit())).status).toBe(204);
    vi.stubEnv("KAIROS_PRICES_URL", BASE);
    expect((await post(visit({ "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect(net).not.toHaveBeenCalled();
  });
});

describe("files written while running", () => {
  it("go to the temp folder on Vercel, and beside the build elsewhere", async () => {
    const { diskFile } = await import("@/lib/server/keep");
    expect(diskFile("x.json")).toBe(path.join(dir, ".next", "cache", "x.json"));
    vi.stubEnv("VERCEL", "1");
    expect(diskFile("x.json")).toBe(path.join(os.tmpdir(), "x.json"));
  });
});
