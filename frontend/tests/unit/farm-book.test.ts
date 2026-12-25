import { afterEach, describe, expect, it, vi } from "vitest";
import { catalog } from "@/lib/data";
import { LEDGER_SEED } from "@/lib/demo/money";
import type { LedgerEntry } from "@/lib/demo/types";
import { itemSchema, type ServerBook, type ServerEntry } from "@/lib/farmbook/contract";
import { cropCode, FROM, moved, news, toSend, type Farm, type Sent } from "@/lib/farmbook/map";

const farm = (x: Partial<Farm> = {}): Farm => ({ id: "farm-kothapalli", ledger: LEDGER_SEED, due: {}, paid: {}, drawn: [], today: "2026-12-25", seasons: catalog.SEASONS.filter((s) => s.farmId === "farm-kothapalli"), fields: catalog.FIELDS.filter((f) => f.farmId === "farm-kothapalli"), ...x });
const entry = (x: Partial<LedgerEntry>): LedgerEntry => ({ id: "led-own-1", seasonId: "ssn-kharif-2026", date: "2026-12-20", kind: "expense", basis: "actual", category: "inputs", description: { en: "Urea from Ramesh" }, amount: 120000 as LedgerEntry["amount"], proof: "none", status: "posted", ...x });
const all = (f: Farm) => Object.fromEntries(toSend(f, {}).items.map((x, i) => [x.key, `ev-${i}`]));
const keys = (f: Farm, sent: Sent) => toSend(f, sent).items.map((x) => x.key);
const told = (x: Partial<ServerEntry>): ServerEntry => ({ id: "ev-x", season: "ssn-kharif-2026", sale: false, category: "TRANSPORT", paise: 5000, day: "2026-12-21", pending: false, settles: null, kg: null, takenBack: false, ...x });
const book = (entries: ServerEntry[]): ServerBook => ({ revision: 1, entries, seasons: {}, fields: 0 });
const name = (c: string) => ({ en: c });

describe("what goes to the server", () => {
  it("writes land, then the season, then money, and every item fits the contract", () => {
    const { items } = toSend(farm(), {}), kinds = items.map((x) => x.kind);
    expect(kinds.lastIndexOf("FIELD")).toBeLessThan(kinds.indexOf("SEASON")); expect(kinds.lastIndexOf("SEASON")).toBeLessThan(kinds.findIndex((k) => k === "EXPENSE" || k === "SALE"));
    for (const x of items) expect(itemSchema.safeParse(x).success, JSON.stringify(x)).toBe(true);
  });
  it("sends only what really happened: no plan, no promise, no counter-entry, nothing dated ahead", () => {
    const sent = keys(farm({ ledger: [...LEDGER_SEED, entry({ id: "led-own-2", date: "2026-12-26" })] }), {});
    for (const id of ["led-p1", "led-l2", "led-sub", "led-e8d", "led-e8r", "led-own-2"]) expect(sent).not.toContain(`money/${id}`);
  });
  it("never sends a person's own words", () => expect(JSON.stringify(toSend(farm({ ledger: [entry({ counterparty: { en: "Ramesh Traders" } })] }), {}))).not.toMatch(/Ramesh|Urea/));
  it("sends nothing twice", () => { const f = farm(); expect(keys(f, all(f))).toEqual([]); });
  it("a credit bill goes as unpaid; paying it adds a payment and leaves the bill as it was", () => {
    const bill = entry({}), first = farm({ ledger: [bill], due: { "led-own-1": "2026-12-30" } }), sent = all(first);
    const before = toSend(first, {}).items.find((x) => x.key === "money/led-own-1");
    const after = farm({ ledger: [bill], paid: { "led-own-1": Date.parse("2026-12-23T10:00:00Z") } });
    expect(before).toMatchObject({ money: { pending: true } }); expect(toSend(after, {}).items.find((x) => x.key === "money/led-own-1")).toEqual(before);
    expect(toSend(after, sent).items).toMatchObject([{ key: "paid/led-own-1", day: "2026-12-23", money: { settles: "money/led-own-1", paise: 120000 } }]);
  });
  it("an entry taken back is corrected, its payment first; one never sent is not mentioned", () => {
    const taken = farm({ ledger: [entry({ status: "reversed" })], paid: { "led-own-1": Date.parse("2026-12-23T10:00:00Z") } }), sent = { ...all(farm({ ledger: [entry({})] })), "paid/led-own-1": "ev-paid" };
    expect(keys(taken, sent)).toEqual(["undo-paid/led-own-1", "undo/led-own-1"]); expect(keys(taken, {}).filter((k) => /money|undo/.test(k))).toEqual([]);
  });
  it("money waits until the farm has a field", () => {
    const own = farm({ id: "farm-empty", seasons: catalog.SEASONS.filter((s) => s.farmId === "farm-empty"), fields: [], ledger: [entry({ seasonId: "ssn-own-rabi-2026" })] });
    expect(toSend(own, {})).toEqual({ items: [], needsField: true });
    const drawn = toSend({ ...own, drawn: [{ id: "land-1", acres: 1.5, made: "2026-12-20T05:00:00Z", ring: [[80.5, 16.5], [80.501, 16.5], [80.501, 16.501]] }] }, {});
    expect(drawn.needsField).toBe(false); expect(drawn.items.map((x) => x.kind)).toEqual(["FIELD", "SEASON", "EXPENSE"]);
  });
  it("knows the crops by name and never guesses one", () => { expect(cropCode("Paddy (MTU 1010)")).toBe("paddy-common"); expect(cropCode("Crop not recorded")).toBe("not-recorded"); });
});

describe("what comes back", () => {
  it("brings in an entry from another phone once, as the farmer's own", () => {
    const n = news(book([told({})]), {}, name);
    expect(n.add).toMatchObject([{ id: `${FROM}ev-x`, category: "transport", amount: 5000, status: "posted" }]); expect(n.add[0]!.id.startsWith("led-own-")).toBe(true);
    expect(news(book([told({})]), n.learnt, name).add).toEqual([]);
    expect(keys(farm({ ledger: n.add }), n.learnt).filter((k) => k.startsWith("money/"))).toEqual([]);
  });
  it("learns that an entry was taken back or paid elsewhere, and does not send that again", () => {
    const sent = { "money/led-own-1": "ev-1", "money/led-own-2": "ev-2" };
    const n = news(book([told({ id: "ev-1", takenBack: true }), told({ id: "ev-2", pending: true }), told({ id: "ev-3", settles: "ev-2", day: "2026-12-22" })]), sent, name);
    expect(n.back).toEqual(["led-own-1"]); expect(Object.keys(n.paid)).toEqual(["led-own-2"]); expect(n.learnt).toEqual({ "undo/led-own-1": "ev-1", "paid/led-own-2": "ev-3" });
  });
  it("skips an entry that was already taken back there", () => expect(news(book([told({ takenBack: true })]), {}, name).add).toEqual([]));
});

it("counts only money that has moved", () => {
  const f = farm({ ledger: [entry({ id: "a", kind: "sale", category: "sale", amount: 500000 as LedgerEntry["amount"] }), entry({ id: "b" }), entry({ id: "c" }), entry({ id: "d", status: "reversed" })], due: { c: "2026-12-30" } });
  expect(moved(f, "ssn-kharif-2026")).toEqual({ net: 380000, entries: 3 });
});

describe("who may use the farmer's key", async () => {
  const { mayUse } = await import("@/app/api/farm/backend");
  const ask = (host: string, more: Record<string, string> = {}) => mayUse({ headers: new Headers({ host, ...more }) } as unknown as Request);
  afterEach(() => vi.unstubAllEnvs());
  it.each([["localhost:3500", {}, true], ["127.0.0.1:3500", { origin: "http://127.0.0.1:3500" }, true], ["kairos.example.com", {}, false], ["192.168.1.7:3500", {}, false], ["localhost.evil.com", {}, false], ["localhost:3500", { origin: "https://evil.example" }, false], ["localhost:3500", { "sec-fetch-site": "cross-site" }, false], ["localhost:3500", { origin: "null" }, false]])("%s %o -> %s", (host, more, ok) => expect(ask(host, more as Record<string, string>)).toBe(ok));
  it("without the private file there is no backend", async () => {
    vi.stubEnv("KAIROS_BACKEND_FILE", "C:/nowhere/site.json"); const { GET, POST } = await import("@/app/api/farm/route");
    const req = (init?: RequestInit) => { const r = new Request("http://localhost:3500/api/farm", init); Object.defineProperty(r, "headers", { value: new Headers({ host: "localhost:3500" }) }); return r; };
    expect(await (await GET(req())).json()).toEqual({ here: false }); expect((await POST(req({ method: "POST", body: "{}" }))).status).toBe(503);
  });
});
