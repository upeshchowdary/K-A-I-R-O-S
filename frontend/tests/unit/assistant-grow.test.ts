// Ask KAIROS: the Grow tools (what to plant, what to grow beside a crop, crop pairs), run offline.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ASSISTANT_TOOLS, executeTool, type ToolRunContext } from "@/lib/assistant/server/tools";
import { resolveCrop } from "@/lib/assistant/server/grow-facts";

function makeCtx(): ToolRunContext {
  return {
    session: { currentRoute: "/app/ask", locale: "en", farmId: "farm-kothapalli", seasonId: "ssn-rabi-2026" },
    steps: [],
    uiActions: [],
    cards: [],
    confirmation: null,
    contextPatch: {},
  };
}

const run = async (name: string, args: Record<string, unknown>, ctx = makeCtx()) => ({ ctx, data: JSON.parse(await executeTool(name, JSON.stringify(args), ctx)) });

describe("Grow tools in the assistant", () => {
  // 23 Dec 2026, noon in India
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T06:30:00Z")); });
  afterEach(() => { vi.useRealTimers(); });

  it("declares both tools to the model", () => {
    const names = ASSISTANT_TOOLS.map((t) => t.function.name);
    expect(names).toContain("grow_suggestions");
    expect(names).toContain("crop_pair_check");
  });

  it("canal-side paddy: growing mode, AWD now, fish and ducks planned for the next paddy, small result", async () => {
    const { ctx, data } = await run("grow_suggestions", { field: "Canal-side field", about: "fish" });
    expect(data.today).toBe("2026-12-23");
    expect(data.field).toMatchObject({ id: "fld-canal", crop: "Paddy", stage: "tillering" });
    expect(data.mode).toBe("growing");
    expect(data.now.length).toBeGreaterThan(0);
    expect(data.now.length).toBeLessThanOrEqual(3);
    expect(data.now.map((s: { id: string }) => s.id)).toContain("awd");
    for (const s of data.now) {
      expect(s.reasons.length).toBeLessThanOrEqual(2);
      expect(typeof s.evidence).toBe("string");
      expect(typeof s.origin).toBe("string");
    }
    expect(data.planAhead.length).toBeLessThanOrEqual(3);
    const fish = data.asked.find((x: { id: string }) => x.id === "rice-fish");
    expect(fish).toBeDefined();
    expect(fish.status).toBe("fits later");
    expect(data.leftOut.count).toBeGreaterThanOrEqual(data.leftOut.items.length);
    expect(data.page).toBe("/app/farm/grow");
    expect(ctx.contextPatch.lastFieldId).toBe("fld-canal");
    expect(ctx.cards[0]?.links?.[0]?.href).toBe("/app/farm/grow");
    // compact enough for the small model context
    expect(JSON.stringify(data).length).toBeLessThan(6000);
  });

  it("empty palm-row field: empty mode, every crop it cannot take now named with the reason, dated plans ahead", async () => {
    const { data } = await run("grow_suggestions", { field: "palm-row" });
    expect(data.field).toMatchObject({ id: "fld-palm", crop: null, stage: "empty" });
    expect(data.mode).toBe("empty");
    expect(data.plantPlans.length).toBeLessThanOrEqual(3);
    for (const p of data.plantPlans) expect(p.sowWindow).toMatch(/^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/);
    // rabi on a waterlogging field with limited water: pulses are planned (sown on ridges); thirsty paddy is blocked, with the reason
    expect(data.plantPlans.length).toBeGreaterThan(0);
    const blocked = data.cropsBlocked.items.find((b: { crop: string }) => b.crop === "Paddy");
    expect(blocked.reason).toMatch(/water/);
    expect(data.cropsBlocked.count).toBeGreaterThanOrEqual(data.cropsBlocked.items.length);
    expect(data.planAhead.length).toBeGreaterThan(0);
    for (const s of data.planAhead) expect(s.when).toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("north field near harvest: ending mode, planting plans with sow windows and a partner", async () => {
    const { data } = await run("grow_suggestions", { field: "fld-north" });
    expect(data.mode).toBe("ending");
    expect(data.fieldFreeFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(data.plantPlans.length).toBeGreaterThan(0);
    for (const p of data.plantPlans) {
      expect(p.sowWindow).toMatch(/^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/);
      expect("testedPartner" in p).toBe(true);
    }
  });

  it("an unknown field returns the fields it knows, not an error", async () => {
    const { ctx, data } = await run("grow_suggestions", { field: "Mango orchard" });
    expect(data.found).toBe(false);
    expect(data.requestedField).toBe("Mango orchard");
    expect(data.availableFields.map((f: { id: string }) => f.id)).toEqual(expect.arrayContaining(["fld-canal", "fld-palm"]));
    expect(ctx.cards).toHaveLength(0);
  });

  it("no field named: one line per field of the active farm", async () => {
    const { data } = await run("grow_suggestions", {});
    expect(data.fields.map((f: { id: string }) => f.id)).toEqual(["fld-canal", "fld-east", "fld-north", "fld-palm"]);
  });

  it("pair check: maize with black gram is a good pair; paddy with groundnut is not", async () => {
    const good = (await run("crop_pair_check", { crop_a: "maize", crop_b: "Black gram" })).data;
    expect(good).toMatchObject({ a: "Maize", b: "Black gram (urad)" });
    expect(["good", "can-work"]).toContain(good.verdict);
    expect(good.reasons.some((r: { tone: string }) => r.tone === "plus")).toBe(true);
    const bad = (await run("crop_pair_check", { crop_a: "rice", crop_b: "groundnut" })).data;
    expect(bad.verdict).toBe("no");
    expect(bad.reasons[0].tone).toBe("stop");
    const unknown = (await run("crop_pair_check", { crop_a: "maize", crop_b: "dragon fruit" })).data;
    expect(unknown.found).toBe(false);
    expect(unknown.unknownCrops).toEqual(["dragon fruit"]);
  });

  it("resolves crop names, bracketed names and aliases", () => {
    expect(resolveCrop("urad")).toBe("blackgram");
    expect(resolveCrop("Red gram")).toBe("redgram");
    expect(resolveCrop("pigeon pea")).toBe("redgram");
    expect(resolveCrop("Oil palm")).toBe("oilpalm");
    expect(resolveCrop("rice")).toBe("paddy");
    expect(resolveCrop("")).toBeNull();
  });
});
