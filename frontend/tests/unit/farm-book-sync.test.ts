import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Item, ServerEntry } from "@/lib/farmbook/contract";
import type { LedgerEntry } from "@/lib/demo/types";

/** A small stand-in for the backend: gives the same record the same id, never deletes. */
const server = { ids: {} as Record<string, string>, entries: [] as ServerEntry[], seasons: new Set<string>(), away: false, posts: 0, ended: 0 };
vi.mock("@/lib/api/client", () => ({ localJson: async (path: string, init: { method?: string; body?: string } = {}) => {
  if (server.away) throw new Error("away");
  const ok = (data: unknown) => ({ ok: true, status: 200, data }), body = init.body ? JSON.parse(init.body) : null;
  if (init.method === "PUT") { if (!body.on) server.ended++; return ok(body.on ? { consents: { records: crypto.randomUUID(), money: crypto.randomUUID() } } : { on: false }); }
  if (init.method === "POST") {
    const done: Record<string, string> = {}; server.posts++;
    for (const x of body.items as Item[]) {
      const first = !server.ids[x.key], id = (server.ids[x.key] ??= crypto.randomUUID()); done[x.key] = id; if (!first) continue;
      if (x.kind === "SEASON") server.seasons.add(x.season);
      if (x.kind === "CORRECT") server.entries.find((e) => e.id === (server.ids[x.target] ?? body.refs[x.target]))!.takenBack = true;
      if (x.kind === "EXPENSE" || x.kind === "SALE") server.entries.push({ id, season: x.money.season, sale: x.kind === "SALE", category: x.money.category, paise: x.money.paise, day: x.day, pending: !!x.money.pending, settles: x.money.settles ? server.ids[x.money.settles]! : null, kg: null, takenBack: false });
    }
    return ok({ done, refused: {} });
  }
  return ok(path.includes("farm=") ? { revision: 1, fields: 0, entries: structuredClone(server.entries), seasons: Object.fromEntries([...server.seasons].map((s) => [s, { net: 0, received: 0, spent: 0, toCome: 0, toPay: 0, gaps: [] }])) } : { here: true });
} }));

const { useDemo } = await import("@/lib/store");
const book = await import("@/lib/farmbook/store");
const newPhone = () => { useDemo.getState().reset(); book.useKeptBook.setState({ farms: {}, later: false }); };
const mine = (): LedgerEntry => ({ id: `led-own-${Math.random().toString(36).slice(2)}`, seasonId: "ssn-kharif-2026", date: "2026-07-01", kind: "expense", basis: "actual", category: "transport", description: { en: "mine" }, amount: 45000 as LedgerEntry["amount"], proof: "none", status: "posted" });
const count = () => useDemo.getState().ledger.length;
beforeEach(() => { Object.assign(server, { ids: {}, entries: [], seasons: new Set(), away: false, posts: 0, ended: 0 }); vi.setSystemTime(new Date("2026-12-25T06:00:00Z")); newPhone(); });

describe("one book on two phones", () => {
  it("a second phone with the same entries gets no copies of them, only what is new", async () => {
    const before = count(); useDemo.getState().addLedger(mine()); await book.sayYes(); expect(count()).toBe(before + 1);
    newPhone(); await book.sayYes(); expect(count()).toBe(before + 1); await book.syncNow(); expect(count()).toBe(before + 1);
    expect(server.entries).toHaveLength(server.entries.filter((e, i, a) => a.findIndex((x) => x.id === e.id) === i).length);
  });
  it("sends nothing before the yes, and nothing again after it", async () => {
    await book.syncNow(); expect(server.posts).toBe(0); await book.sayYes(); const n = server.posts; await book.syncNow(); expect(server.posts).toBe(n);
  });
  it("what could not be sent goes when the server is back", async () => {
    await book.sayYes(); const n = server.entries.length; server.away = true; useDemo.getState().addLedger(mine()); await book.syncNow();
    expect(book.useBookState.getState()).toMatchObject({ phase: "away", waiting: 1 }); server.away = false; await book.syncNow();
    expect(server.entries).toHaveLength(n + 1); expect(book.useBookState.getState().phase).toBe("same");
  });
  it("a cleared phone takes nothing back on the server and is not filled again", async () => {
    for (let i = 0; i < 8; i++) useDemo.getState().addLedger(mine()); await book.sayYes(); const before = count();
    useDemo.getState().reset(); await book.syncNow(); expect(server.entries.some((e) => e.takenBack)).toBe(false); expect(server.ended).toBeGreaterThan(0); expect(count()).toBe(before - 8);
  });
});
