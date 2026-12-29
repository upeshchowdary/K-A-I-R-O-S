/** Saving from the browser's side: another device was faster, or one thing is not accepted. The server is a small stand-in with the same answers as app/api/mine. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { save, saveAll, unsaved } from "@/lib/mine/device";

const book = (...ids: string[]) => JSON.stringify({ state: { ledger: ids.map((id) => ({ id, amount: 100 })) }, version: 4 });
let server: Record<string, { value: string | null; rev: number }>, refuse: Record<string, number>;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); server = {}; refuse = {}; localStorage.setItem("mine.owner", "ravi");
  vi.stubGlobal("fetch", async (_: string, init: RequestInit = {}) => {
    if (init.method !== "PUT") return Response.json({ items: server, photos: [] }); const b = JSON.parse(String(init.body)) as { name: string; value: string | null; base: number }, now = server[b.name];
    if (refuse[b.name]) return Response.json({ why: "x" }, { status: refuse[b.name] }); if ((now?.rev ?? 0) !== b.base) return Response.json(now, { status: 409 }); server[b.name] = { value: b.value, rev: b.base + 1 }; return Response.json({ rev: b.base + 1 });
  });
});
afterEach(() => vi.unstubAllGlobals());
const ids = (x: string | null | undefined) => (JSON.parse(x ?? "{}") as { state: { ledger: { id: string }[] } }).state.ledger.map((e) => e.id).sort();

describe("saving when another device was faster", () => {
  it("joins both sides, here and in the account, and lets the person sign out", async () => {
    localStorage.setItem("kairos-demo", book("urea")); expect(await save("ravi")).toBe("saved");
    server["kairos-demo"] = { value: book("urea", "diesel"), rev: 2 }; localStorage.setItem("kairos-demo", book("urea", "seed"));
    expect(await save("ravi")).toBe("saved"); expect(ids(server["kairos-demo"]!.value)).toEqual(["diesel", "seed", "urea"]); expect(ids(localStorage.getItem("kairos-demo"))).toEqual(["diesel", "seed", "urea"]); expect(unsaved()).toBe(false); expect(await saveAll("ravi")).toBe(true);
  });
  it("one thing that is refused does not hold back the others", async () => {
    for (const status of [400, 413]) { refuse = { "kairos-aaa": status }; localStorage.setItem("kairos-aaa", "x"); localStorage.setItem("kairos-trade", `{"n":${status}}`); expect(await save("ravi")).toBe("full"); expect(server["kairos-trade"]?.value).toBe(`{"n":${status}}`); }
  });
  it("an answer that cannot be read changes nothing", async () => { localStorage.setItem("kairos-demo", book("urea")); vi.stubGlobal("fetch", async () => new Response("<html>", { status: 409 })); expect(await save("ravi")).toBe("away"); expect(ids(localStorage.getItem("kairos-demo"))).toEqual(["urea"]); });
});
