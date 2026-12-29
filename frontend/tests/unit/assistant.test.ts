import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRouteUrl, isAllowedRoute } from "@/lib/assistant/registry";
import { classifyEmergency } from "@/lib/assistant/server/emergency";
import { callGroqChat, resetGroqCooldownsForTest } from "@/lib/assistant/server/groq";
import { executeTool, type ToolRunContext } from "@/lib/assistant/server/tools";
import { executeConfirmedProposal } from "@/lib/assistant/executor";
import { useAssistantMemory } from "@/lib/assistant/memory";
import { useAssistant } from "@/lib/assistant/store";
import { useDemo } from "@/lib/store";

/** A job is for a day to come. */
const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);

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

  it.each([undefined, 0, "", "₹0", "ten bags"])("never shows a money slip without an amount (%s)", async (amountRupees) => {
    const ctx = makeCtx();
    const res = JSON.parse(await executeTool("propose_consequential_action", JSON.stringify({ operation: "add_ledger_entry", payload: { kind: "sale", category: "sale", description: "10 bags of paddy", ...(amountRupees === undefined ? {} : { amountRupees }) } }), ctx));
    expect(res.proposed).toBe(false);
    expect(res.error).toMatch(/missing price/);
    expect(ctx.confirmations ?? []).toHaveLength(0);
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
  it.each(["my father was bitten by snake help", "a worker got bit by the cobra", "bitten by a scorpion", "cobra bite", "a krait bit my son"])(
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

  it("says what the map cannot draw instead of claiming it is on screen", async () => {
    const ctx = { session: { currentRoute: "/app/ask" }, steps: [], uiActions: [], cards: [], confirmation: null, contextPatch: {} } as unknown as Parameters<typeof executeTool>[2];
    const out = await executeTool("operate_map_workspace", JSON.stringify({ enable_layers: ["buildings"], action_summary: "Turned on buildings" }), ctx);
    expect(out).toContain("cannot draw buildings"); expect(ctx.uiActions).toEqual([]); expect(ctx.steps.join()).not.toContain("Turned on");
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

describe("Advanced Ask KAIROS capabilities (multi-step, memory, threads, new ops)", () => {
  afterEach(() => {
    useDemo.getState().reset();
    useAssistantMemory.getState().clearMemory();
    useAssistant.getState().clearChat({ archive: false });
  });

  it("queues multiple consequential proposals in a single turn and executes both", async () => {
    const ctx = makeCtx();
    const beforeLedger = useDemo.getState().ledger.length;
    const beforeTasks = useDemo.getState().localTasks.length;

    await executeTool(
      "propose_consequential_action",
      JSON.stringify({
        operation: "add_ledger_entry",
        title: "Add diesel expense",
        summary: "Record diesel",
        details: [{ label: "Amount", value: "₹1,200" }],
        payload: { kind: "expense", category: "irrigation", amountRupees: 1200, description: "Pump diesel" },
      }),
      ctx,
    );
    await executeTool(
      "propose_consequential_action",
      JSON.stringify({
        operation: "add_farm_task",
        title: "Add weeding task",
        summary: "Weeding on East field",
        details: [{ label: "Field", value: "fld-east" }],
        payload: { fieldId: "fld-east", title: "Manual weeding", due: soon },
      }),
      ctx,
    );

    expect(ctx.confirmations).toHaveLength(2);
    expect(useDemo.getState().ledger.length).toBe(beforeLedger);
    expect(useDemo.getState().localTasks.length).toBe(beforeTasks);

    for (const p of ctx.confirmations ?? []) {
      const res = executeConfirmedProposal(p);
      expect(res.ok).toBe(true);
    }
    expect(useDemo.getState().ledger.length).toBe(beforeLedger + 1);
    expect(useDemo.getState().localTasks.length).toBe(beforeTasks + 1);
  });

  it("supports batch actions array in propose_consequential_action", async () => {
    const ctx = makeCtx();
    const res = JSON.parse(
      await executeTool(
        "propose_consequential_action",
        JSON.stringify({
          actions: [
            {
              operation: "add_ledger_entry",
              payload: { kind: "expense", category: "irrigation", amountRupees: 1200, description: "Pump diesel" },
            },
            {
              operation: "add_farm_task",
              payload: { field: "East field", title: "Manual weeding", due: soon },
            },
          ],
        }),
        ctx,
      ),
    );
    expect(res.proposed).toBe(true);
    expect(res.totalPendingConfirmations).toBe(2);
    expect(ctx.confirmations).toHaveLength(2);
    expect(ctx.confirmations?.[1]?.payload.fieldId).toBe("fld-east");
  });

  it("supports reverse_ledger_entry and create_field_draft confirmations", async () => {
    const ctx = makeCtx();
    const actualEntry = useDemo.getState().ledger.find((x) => x.basis === "actual" && x.status === "posted")!;
    const revOut = JSON.parse(
      await executeTool(
        "propose_consequential_action",
        JSON.stringify({
          operation: "reverse_ledger_entry",
          title: "Reverse entry",
          summary: "Reverse mistaken entry",
          details: [],
          payload: { entryId: actualEntry.id, reason: "Entered twice" },
        }),
        ctx,
      ),
    );
    expect(revOut.proposed).toBe(true);
    expect(ctx.confirmations?.[0]?.details.some((d) => d.value === actualEntry.id)).toBe(true);

    const fldOut = JSON.parse(
      await executeTool(
        "propose_consequential_action",
        JSON.stringify({
          operation: "create_field_draft",
          title: "Create field",
          summary: "Create South plot",
          details: [],
          payload: { name: "South plot", areaAcres: 1.5, crop: "Paddy", stage: "tillering" },
        }),
        ctx,
      ),
    );
    expect(fldOut.proposed).toBe(true);

    const beforeFields = useDemo.getState().customFields.length;
    for (const p of ctx.confirmations ?? []) {
      expect(executeConfirmedProposal(p).ok).toBe(true);
    }
    expect(useDemo.getState().ledger.find((x) => x.id === actualEntry.id)?.status).toBe("reversed");
    expect(useDemo.getState().customFields.length).toBe(beforeFields + 1);
  });

  it("manages long-term memory facts via manage_memory tool and memory store", async () => {
    const ctx = makeCtx();
    const saveRes = JSON.parse(
      await executeTool(
        "manage_memory",
        JSON.stringify({ action: "save", key: "primary_buyer", category: "contact", text: "Sells paddy to Sri Sai Traders in Guntur" }),
        ctx,
      ),
    );
    expect(saveRes.ok).toBe(true);
    expect(ctx.memoryMutations).toHaveLength(1);

    useAssistantMemory.getState().applyMutations(ctx.memoryMutations ?? []);
    expect(useAssistantMemory.getState().facts).toHaveLength(1);
    expect(useAssistantMemory.getState().facts[0]?.key).toBe("primary_buyer");

    const forgetRes = JSON.parse(
      await executeTool("manage_memory", JSON.stringify({ action: "forget", key: "primary_buyer" }), ctx),
    );
    expect(forgetRes.ok).toBe(true);
    useAssistantMemory.getState().applyMutations((ctx.memoryMutations ?? []).slice(1));
    expect(useAssistantMemory.getState().facts).toHaveLength(0);
  });

  it("compares two seasons and computes cashflow projections", async () => {
    const ctx = makeCtx();
    const res = JSON.parse(
      await executeTool(
        "query_money_and_profit",
        JSON.stringify({ season_id: "ssn-kharif-2026", compare_season_id: "ssn-rabi-2026", include_cashflow: true }),
        ctx,
      ),
    );
    expect(res.comparison?.seasonId).toBe("ssn-rabi-2026");
    expect(res.cashflow?.openingInr).toBeTruthy();
    expect(res.cashflow?.planned?.endBalanceInr).toBeTruthy();
  });

  it("resolves dynamic route targets and archives/restores conversation threads", async () => {
    const ctx = makeCtx();
    const navRes = JSON.parse(
      await executeTool(
        "navigate_and_control_ui",
        JSON.stringify({
          route: "/app/farm/scenarios/scn-dsr-vs-transplant",
          patch: { chosenOptionId: "opt-dsr" },
        }),
        ctx,
      ),
    );
    expect(navRes.applied).toBe(true);
    expect(ctx.uiActions.some((a) => a.type === "set_ui_control" && a.target === "scenario_detail")).toBe(true);

    const store = useAssistant.getState();
    store.addMessage({ id: "u1", who: "you", text: "Check paddy prices", createdAt: new Date().toISOString() });
    store.addMessage({ id: "k1", who: "kairos", text: "Guntur is ₹2,450", createdAt: new Date().toISOString(), state: "done" });
    store.clearChat();
    expect(useAssistant.getState().messages).toHaveLength(0);
    expect(useAssistant.getState().threads).toHaveLength(1);

    const threadId = useAssistant.getState().threads[0]!.id;
    useAssistant.getState().restoreThread(threadId);
    expect(useAssistant.getState().messages).toHaveLength(2);
    expect(useAssistant.getState().messages[0]?.text).toBe("Check paddy prices");
  });
});
