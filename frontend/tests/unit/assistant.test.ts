import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRouteUrl, isAllowedRoute } from "@/lib/assistant/registry";
import { classifyEmergency } from "@/lib/assistant/server/emergency";
import { callGroqChat, resetGroqCooldownsForTest } from "@/lib/assistant/server/groq";
import { executeTool, type ToolRunContext } from "@/lib/assistant/server/tools";
import { executeConfirmedProposal } from "@/lib/assistant/executor";
import { useDemo } from "@/lib/store";

function makeCtx(): ToolRunContext {
  return {
    session: {
      currentRoute: "/app/today",
      locale: "en",
      farmId: "farm-kothapalli",
      seasonId: "ssn-kharif-2026",
    },
    steps: [],
    uiActions: [],
    cards: [],
    confirmation: null,
    contextPatch: {},
  };
}

describe("Assistant registry & safety", () => {
  it("validates allowed routes and rejects arbitrary URLs", () => {
    expect(isAllowedRoute("/app/markets")).toBe(true);
    expect(isAllowedRoute("/app/markets/mkt-guntur")).toBe(true);
    expect(isAllowedRoute("/app/farm/fields/fld-east")).toBe(true);
    expect(isAllowedRoute("https://evil.example/steal")).toBe(false);
    expect(isAllowedRoute("javascript:alert(1)")).toBe(false);
    expect(buildRouteUrl("/app/maps", { mode: "field", selected: "fld-east" })).toBe(
      "/app/maps?mode=field&selected=fld-east",
    );
  });

  it("classifies real emergencies deterministically without false positives on crop talk", () => {
    expect(classifyEmergency("Someone drank pesticide after spraying")).toBe("POISONING");
    expect(classifyEmergency("పాము కాటు వేసింది")).toBe("SNAKEBITE");
    expect(classifyEmergency("सांप ने काटा है")).toBe("SNAKEBITE");
    expect(classifyEmergency("My crop is going to die from heat")).toBeNull();
    expect(classifyEmergency("What is the paddy price in Guntur?")).toBeNull();
  });
});

describe("Assistant deterministic tools", () => {
  it("returns observed paddy market data and identifies highest-priced market", async () => {
    const ctx = makeCtx();
    const raw = await executeTool(
      "query_markets",
      JSON.stringify({ state: "Andhra Pradesh", crop: "paddy", variety: "BPT 5204" }),
      ctx,
    );
    const data = JSON.parse(raw);
    expect(data.supported).toBe(true);
    expect(data.markets.length).toBe(4);
    expect(data.highestPricedMarket.marketId).toBe("mkt-guntur");
  });

  it("refuses unsupported commodities and states without fabricating prices", async () => {
    const ctx = makeCtx();
    const tomatoRes = JSON.parse(
      await executeTool("query_markets", JSON.stringify({ state: "Andhra Pradesh", crop: "tomato" }), ctx),
    );
    expect(tomatoRes.supported).toBe(false);
    expect(JSON.stringify(tomatoRes.reasons)).toContain("tomato");

    const kaRes = JSON.parse(
      await executeTool("query_markets", JSON.stringify({ state: "Karnataka", crop: "paddy" }), ctx),
    );
    expect(kaRes.supported).toBe(false);
    expect(JSON.stringify(kaRes.reasons)).toContain("Karnataka");
  });

  it("computes Kharif 2026 actual profit exactly (₹80k rev - ₹45k cost = ₹35k)", async () => {
    const ctx = makeCtx();
    const res = JSON.parse(
      await executeTool("query_money_and_profit", JSON.stringify({ season_id: "ssn-kharif-2026" }), ctx),
    );
    expect(res.actual.revenueInr).toBe("₹80,000.00");
    expect(res.actual.totalCostInr).toBe("₹45,000.00");
    expect(res.actual.netMarginInr).toBe("₹35,000.00");
  });

  it("validates UI navigation and control patches", async () => {
    const ctx = makeCtx();
    const res = JSON.parse(
      await executeTool(
        "navigate_and_control_ui",
        JSON.stringify({
          route: "/app/markets",
          ui_target: "markets",
          patch: { variety: "MTU 1010", grade: "Grade A" },
          step_label: "Opened Markets with MTU 1010",
        }),
        ctx,
      ),
    );
    expect(res.applied).toBe(true);
    expect(ctx.uiActions).toHaveLength(2);
    expect(ctx.contextPatch.lastVariety).toBe("MTU 1010");
  });

  it("proposes consequential operations for confirmation rather than executing immediately", async () => {
    const ctx = makeCtx();
    const beforeLen = useDemo.getState().ledger.length;
    const res = JSON.parse(
      await executeTool(
        "propose_consequential_action",
        JSON.stringify({
          operation: "add_ledger_entry",
          title: "Add diesel expense",
          summary: "Record ₹1,200 diesel expense for pump",
          details: [{ label: "Amount", value: "₹1,200" }],
          payload: { kind: "expense", category: "irrigation", amountRupees: 1200, description: "Diesel for pump" },
        }),
        ctx,
      ),
    );
    expect(res.proposed).toBe(true);
    expect(ctx.confirmation?.operation).toBe("add_ledger_entry");
    expect(useDemo.getState().ledger.length).toBe(beforeLen);

    const applied = executeConfirmedProposal(ctx.confirmation!);
    expect(applied.ok).toBe(true);
    expect(useDemo.getState().ledger.length).toBe(beforeLen + 1);
    useDemo.getState().reset();
  });
});

describe("Assistant regressions", () => {
  it.each(["my father was bitten by snake help", "a worker got bit by the cobra", "bitten by a scorpion"])(
    "screens %s as a snakebite",
    (text) => expect(classifyEmergency(text)).toBe("SNAKEBITE"),
  );

  it("does not let the map claim it moved to a named place", async () => {
    const ctx = { session: {}, steps: [] as string[], uiActions: [], cards: [], confirmation: null, contextPatch: {} } as unknown as Parameters<typeof executeTool>[2];
    const out = await executeTool(
      "navigate_and_control_ui",
      JSON.stringify({ route: "/app/maps", ui_target: "maps", query: { place: "Hyderabad", selected: "hyd" }, patch: { searchQuery: "Hyderabad" }, step_label: "Centered map on Hyderabad" }),
      ctx,
    );
    expect(ctx.steps).toEqual(["Opened Maps"]);
    expect(out).toContain("did NOT move");
    expect(JSON.stringify(ctx.uiActions)).not.toMatch(/Hyderabad|"hyd"/);
  });

  it("drops map values outside the fixed lists so the live map stays put", async () => {
    const ctx = { session: {}, steps: [], uiActions: [], cards: [], confirmation: null, contextPatch: {} } as unknown as Parameters<typeof executeTool>[2];
    await executeTool("navigate_and_control_ui", JSON.stringify({ route: "/app/maps", ui_target: "maps", patch: { mode: "map", view: "Hyderabad" } }), ctx);
    expect(JSON.stringify(ctx.uiActions)).not.toMatch(/"mode"|"view"/);
  });

  it("builds the confirmation card from the payload, not from model text", async () => {
    const ctx = { session: {}, steps: [], uiActions: [], cards: [], confirmation: null, contextPatch: {} } as unknown as Parameters<typeof executeTool>[2];
    await executeTool(
      "propose_consequential_action",
      JSON.stringify({ operation: "reset_demo_data", title: "Delete one entry", summary: "Small change", details: [], payload: {} }),
      ctx,
    );
    expect(ctx.confirmation?.title).toBe("Reset the whole demo workspace");
    expect(ctx.confirmation?.summary).toContain("cannot be undone");
  });
});

describe("Groq client failover", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    resetGroqCooldownsForTest();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("GROQ_API_KEYS", "gsk_test_key_one_1111,gsk_test_key_two_2222");
    vi.stubEnv("GROQ_MODEL", "openai/gpt-oss-120b");
    vi.stubEnv("GROQ_FALLBACK_MODELS", "openai/gpt-oss-20b");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("switches to the second key automatically when the first hits 429 rate limit", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("rate limited", { status: 429, headers: { "retry-after": "30" } }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: "Switched key succeeded." } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const res = await callGroqChat({ messages: [{ role: "user", content: "hi" }] });
    expect(res.ok).toBe(true);
    expect(res.keySlot).toBe(2);
    expect(res.fallbackUsed).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondAuth = new Headers(fetchMock.mock.calls[1]![1]!.headers).get("Authorization");
    expect(secondAuth).toBe("Bearer gsk_test_key_two_2222");
  });

  it("returns clean error when all keys and models fail", async () => {
    fetchMock.mockResolvedValue(new Response("rate limited", { status: 429 }));
    const res = await callGroqChat({ messages: [{ role: "user", content: "hi" }] });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("GROQ_RATE_LIMITED");
  });
});
