// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { beforeEach, describe, expect, it } from "vitest";
import { authOptions } from "@/lib/auth/options";
import { join, joinText } from "@/lib/mine/merge";
import { dropPhoto, MOST, NAME, PHOTO, readAll, readPhoto, writeItem, writePhoto } from "@/lib/mine/server";

describe("two devices that wrote while apart", () => {
  const e = (id: string, amount = 100, x = {}) => ({ id, amount, ...x });
  const three = (was: object[], mine: object[], theirs: object[]) => join({ ledger: was }, { ledger: mine }, { ledger: theirs }) as { ledger: { id: string; amount: number }[] };
  it("keeps the sale written on the phone and the cost written on the computer", () => { expect(three([e("a")], [e("a"), e("sale")], [e("a"), e("cost")]).ledger.map((x) => x.id).sort()).toEqual(["a", "cost", "sale"]); });
  it("counts an entry both already have only once", () => { expect(three([], [e("a"), e("b")], [e("b"), e("a")]).ledger.map((x) => x.id).sort()).toEqual(["a", "b"]); });
  it("carries a removal over, but not over a later change", () => { expect(three([e("a"), e("b")], [e("a")], [e("a"), e("b")]).ledger.map((x) => x.id)).toEqual(["a"]); expect(three([e("a"), e("b")], [e("a")], [e("a"), e("b", 900)]).ledger).toContainEqual(e("b", 900)); });
  it("joins two changes to one entry", () => { expect(three([e("a", 100, { bill: false, who: "x" })], [e("a", 100, { bill: true, who: "x" })], [e("a", 100, { bill: false, who: "Sri Sai" })]).ledger).toEqual([e("a", 100, { bill: true, who: "Sri Sai" })]); });
  it("when both changed the same amount, the one in the hand stands", () => { expect(three([e("a", 1)], [e("a", 2)], [e("a", 3)]).ledger).toEqual([e("a", 2)]); });
  it("joins notes kept by name, and lists of plain words", () => { expect(join({ due: { a: "1" }, saved: ["x", "y"] }, { due: { a: "1", b: "2" }, saved: ["x"] }, { due: { c: "3" }, saved: ["x", "y", "z"] })).toEqual({ due: { b: "2", c: "3" }, saved: ["x", "z"] }); });
  it("never makes a list longer than its page accepts, and drops an old one, not a new one", () => {
    const old = Array.from({ length: 60 }, (_, i) => e(`o${i}`)), r = join({ checks: old }, { checks: [e("m"), ...old.slice(0, 59)] }, { checks: [e("t"), ...old.slice(0, 59)] }) as { checks: { id: string }[] };
    expect(r.checks.length).toBeLessThanOrEqual(60); expect(r.checks.map((x) => x.id)).toEqual(expect.arrayContaining(["m", "t", "o0"]));
  });
  it("text: only one side changed, one side broken, one side gone", () => { expect(joinText("1", "1", "2")).toBe("2"); expect(joinText("1", "2", "1")).toBe("2"); expect(joinText('{"a":1}', "{broken", '{"a":2}')).toBe('{"a":2}'); expect(joinText('{"a":1}', null, '{"a":2}')).toBe('{"a":2}'); expect(joinText('{"a":1}', null, '{"a":1}')).toBeNull(); });
});

describe("everybody has their own", () => {
  let db: Parameters<typeof readAll>[0], raw: DatabaseSync, ravi: string, sita: string;
  beforeEach(async () => {
    raw = new DatabaseSync(":memory:"); raw.exec("pragma foreign_keys=on"); const o = authOptions({ url: "http://localhost:3500", secret: "s".repeat(40), database: raw as BetterAuthOptions["database"], send: async () => {} }); await (await getMigrations(o)).runMigrations(); const a = betterAuth(o); db = (await a.$context).adapter;
    const make = async (name: string) => (await a.api.signUpEmail({ body: { name, email: `${name}@example.com`, password: "blue canal gate" } })).user.id; ravi = await make("ravi"); sita = await make("sita");
  });
  it("one person's things are never in another's", async () => { expect(await writeItem(db, ravi, "kairos-demo", '{"ledger":1}', 0)).toEqual({ ok: true, rev: 1 }); expect((await readAll(db, sita)).items).toEqual({}); expect(await writeItem(db, sita, "kairos-demo", '{"ledger":2}', 0)).toEqual({ ok: true, rev: 1 }); expect((await readAll(db, ravi)).items["kairos-demo"]).toEqual({ value: '{"ledger":1}', rev: 1 }); });
  it("a device that is behind cannot write over a newer copy", async () => { await writeItem(db, ravi, "kairos-trade", "1", 0); expect(await writeItem(db, ravi, "kairos-trade", "2", 1)).toEqual({ ok: true, rev: 2 }); expect(await writeItem(db, ravi, "kairos-trade", "3", 1)).toEqual({ ok: false, why: "conflict", now: { value: "2", rev: 2 } }); expect(await writeItem(db, ravi, "kairos-trade", "4", 0)).toMatchObject({ ok: false, why: "conflict" }); });
  it("of two devices that write at the same moment one is told", async () => { await writeItem(db, ravi, "kairos-trade", "0", 0); const r = await Promise.all([writeItem(db, ravi, "kairos-trade", "a", 1), writeItem(db, ravi, "kairos-trade", "b", 1)]); expect(r.filter((x) => x.ok)).toHaveLength(1); });
  it("a removed thing stays removed for other devices", async () => { await writeItem(db, ravi, "kairos-moved", "{}", 0); await writeItem(db, ravi, "kairos-moved", null, 1); expect((await readAll(db, ravi)).items["kairos-moved"]).toEqual({ value: null, rev: 2 }); });
  it("photos belong to one person", async () => { const n = "kairos-bills/exp-1"; expect(await writePhoto(db, ravi, n, "image/jpeg", Buffer.from([1, 2, 3]))).toBe(true); expect((await readPhoto(db, ravi, n))?.bytes).toEqual(Buffer.from([1, 2, 3])); expect(await readPhoto(db, sita, n)).toBeNull(); await dropPhoto(db, sita, n); expect((await readAll(db, ravi)).photos).toEqual([n]); await dropPhoto(db, ravi, n); expect((await readAll(db, ravi)).photos).toEqual([]); });
  it("refuses what is too large, and names that are not ours", async () => { expect(await writeItem(db, ravi, "kairos-demo", "x".repeat(MOST.item + 1), 0)).toEqual({ ok: false, why: "full" }); expect(await writePhoto(db, ravi, "kairos-bills/a", "image/jpeg", Buffer.alloc(MOST.photo + 1))).toBe(false); for (const n of ["user", "kairos-", "kairos-a/../b", "KAIROS-x"]) expect(NAME.test(n)).toBe(false); expect(PHOTO.test("kairos-bills/../x")).toBe(false); });
  it("cannot be filled with endless empty things or tiny photos, and always fits into one answer", async () => {
    for (let k = 0; k < MOST.names; k++) expect((await writeItem(db, ravi, `kairos-n${k}`, "1", 0)).ok).toBe(true); expect(await writeItem(db, ravi, "kairos-more", null, 0)).toEqual({ ok: false, why: "full" }); expect(await writeItem(db, ravi, "kairos-n0", "2", 1)).toEqual({ ok: true, rev: 2 });
    expect(await writePhoto(db, ravi, "kairos-bills/empty", "image/jpeg", Buffer.alloc(0))).toBe(false); expect(MOST.items).toBeLessThan(4_500_000);
  });
  it("a full account takes nothing that grows, but always what makes room", async () => {
    for (let k = 0; k < 2; k++) expect((await writeItem(db, ravi, `kairos-n${k}`, "x".repeat(MOST.items / 2), 0)).ok).toBe(true); expect(await writeItem(db, ravi, "kairos-more", "1", 0)).toEqual({ ok: false, why: "full" });
    raw.prepare("update keptItem set size = size * 2").run(); expect((await writeItem(db, ravi, "kairos-n0", "x".repeat(900_000), 1)).ok).toBe(true); // an account from before the limit was lowered
  });
  it("a photo saved again takes the place of the old one, and one that is refused leaves it alone", async () => {
    const n = "kairos-bills/again", b = (x: number) => Buffer.from([x]); await writePhoto(db, ravi, n, "image/jpeg", b(1)); expect(await writePhoto(db, ravi, n, "image/png", b(2))).toBe(true); expect(await readPhoto(db, ravi, n)).toEqual({ type: "image/png", bytes: b(2) });
    const broken = { ...db, updateMany: async () => { throw new Error("connection lost"); } } as typeof db; await expect(writePhoto(broken, ravi, n, "image/png", b(3))).rejects.toThrow(); expect((await readPhoto(db, ravi, n))?.bytes).toEqual(b(2)); expect(raw.prepare("select count(*) n from keptPhoto").get()).toMatchObject({ n: 1 });
  });
  it("goes when the account goes", async () => { await writeItem(db, ravi, "kairos-demo", "1", 0); raw.prepare("delete from user where id = ?").run(ravi); expect(raw.prepare("select count(*) n from keptItem").get()).toMatchObject({ n: 0 }); });
});

describe("asking for one's things", () => {
  it("does not make the sign-in longer behind the browser's back, which would then lose its cookie too early", async () => {
    const raw = new DatabaseSync(":memory:"), o = authOptions({ url: "http://localhost:3500", secret: "s".repeat(40), database: raw as BetterAuthOptions["database"], send: async () => {} }); await (await getMigrations(o)).runMigrations(); const a = betterAuth(o);
    const r = await a.handler(new Request("http://localhost:3500/api/auth/sign-up/email", { method: "POST", headers: { origin: "http://localhost:3500", "content-type": "application/json" }, body: JSON.stringify({ name: "r", email: "r@example.com", password: "blue canal gate" }) })), headers = new Headers({ cookie: r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
    const soon = new Date(Date.now() + 5 * 86_400_000).toISOString(), ends = () => (raw.prepare("select expiresAt x from session").get() as { x: string }).x; raw.prepare("update session set expiresAt = ?").run(soon);
    expect((await a.api.getSession({ headers, query: { disableRefresh: true } }))?.user.email).toBe("r@example.com"); expect(ends()).toBe(soon);
    const who = await a.handler(new Request("http://localhost:3500/api/auth/get-session", { headers })); expect(ends() > soon).toBe(true); expect(who.headers.getSetCookie().join()).toContain("kairos.session_token=");
  });
});
