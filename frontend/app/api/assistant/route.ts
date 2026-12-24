import { z } from "zod";
import { getGroqRuntimeConfig } from "@/lib/assistant/server/env";
import { classifyEmergency, emergencyMessage } from "@/lib/assistant/server/emergency";
import { callGroqChat, type GroqMessage } from "@/lib/assistant/server/groq";
import {
  ASSISTANT_TOOLS,
  buildSystemPrompt,
  executeTool,
  outlookCard,
  type ToolRunContext,
} from "@/lib/assistant/server/tools";
import {
  HISTORY_CONTENT_MAX,
  memoryCategorySchema,
  type AssistantTurnResponse,
  type TaskPlanItem,
} from "@/lib/assistant/types";

import { asksForDose, type knowledgeFacts } from "@/lib/assistant/server/knowledge-facts";
import { guardForecastReply } from "@/lib/assistant/server/forecast-guard";
import { guardKnowledgeReply } from "@/lib/assistant/server/knowledge-guard";
import { asksNearToo, asksToOpen, laterPriceQuestion, supplyFacts, supplyPatch, supplyQuestion, supplyTurn, tooFar } from "@/lib/assistant/server/supply-facts";
import { factsNeeded, guardSchemeReply, schemeCards } from "@/lib/assistant/server/scheme-guard";
import { buildVoiceSystemPrompt, guardSpokenClaims, keepFarmerWords, transcriptHints, voiceTools } from "@/lib/assistant/server/voice-brain";

const VOICE_TOOLS = voiceTools(ASSISTANT_TOOLS);

const MAX_TOOL_STEPS = 10;

const requestSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  voice: z.boolean().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(HISTORY_CONTENT_MAX),
        meta: z.string().max(600).optional(),
      }),
    )
    .max(16)
    .default([]),
  context: z.object({
    currentRoute: z.string().max(200).default("/app/today"),
    locale: z.enum(["en", "te", "hi"]).default("en"),
    farmId: z.string().max(64).default("farm-kothapalli"),
    seasonId: z.string().max(64).default("ssn-rabi-2026"),
    lastState: z.string().max(80).optional(),
    lastDistrict: z.string().max(80).optional(),
    lastMarketId: z.string().max(80).optional(),
    lastCrop: z.string().max(80).optional(),
    lastVariety: z.string().max(80).optional(),
    lastGrade: z.string().max(80).optional(),
    lastFieldId: z.string().max(80).optional(),
    lastWeatherPoint: z
      .object({ lat: z.number(), lon: z.number(), label: z.string().max(80) })
      .optional(),
    lastOperation: z.string().max(120).optional(),
    lastResultSummary: z.string().max(500).optional(),
  }),
  snapshot: z
    .object({
      ledgerCount: z.number().int().nonnegative(),
      customFields: z
        .array(
          z.object({
            id: z.string(),
            name: z.string(),
            areaAcres: z.number(),
            crop: z.string().nullable(),
            stage: z.string(),
            seasonId: z.string(),
          }),
        )
        .max(50),
      localTasks: z
        .array(
          z.object({
            id: z.string(),
            fieldId: z.string(),
            title: z.string(),
            due: z.string(),
            status: z.string(),
          }),
        )
        .max(100),
      taskStatus: z.record(z.string(), z.enum(["todo", "done", "snoozed"])),
      observations: z
        .array(
          z.object({
            id: z.string(),
            fieldId: z.string(),
            date: z.string(),
            type: z.string(),
            value: z.string(),
            unit: z.string(),
            note: z.string().optional(),
          }),
        )
        .max(100),
      localLedger: z
        .array(
          z.object({
            id: z.string(),
            seasonId: z.string(),
            date: z.string(),
            kind: z.string(),
            basis: z.string(),
            category: z.string(),
            amount: z.number(),
            status: z.string(),
            description: z.string(),
          }),
        )
        .max(500),
      schemeFacts: z.record(z.string(), z.union([z.string(), z.boolean()])),
      groupMember: z.record(
        z.string(),
        z.object({ joined: z.boolean(), qtyKg: z.number(), revision: z.number() }),
      ),
      bookmarks: z.array(z.string()).max(100),
      actionStates: z.record(z.string(), z.string()),
      seasonNotes: z
        .record(
          z.string(),
          z.object({
            sowDate: z.string().optional(),
            targetMoisture: z.string().optional(),
            note: z.string().optional(),
          }),
        )
        .optional(),
      customScenariosCount: z.number().int().nonnegative().optional(),
      mapTelemetry: z
        .object({
          center: z.tuple([z.number(), z.number()]),
          zoom: z.number(),
          baseStyle: z.string(),
          activeLayers: z.array(z.string()).max(30),
          satelliteProvider: z.string(),
          selectedField: z
            .object({
              id: z.string(),
              name: z.string(),
              centroid: z.tuple([z.number(), z.number()]),
              bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
              areaAcres: z.number(),
              crop: z.string().nullable(),
            })
            .nullable()
            .optional(),
        })
        .optional(),
    })
    .optional(),
  memory: z
    .object({
      facts: z
        .array(
          z.object({
            key: z.string().max(80),
            category: memoryCategorySchema,
            text: z.string().max(240),
          }),
        )
        .max(40)
        .default([]),
      episodes: z
        .array(
          z.object({
            summary: z.string().max(280),
            createdAt: z.string().max(64),
          }),
        )
        .max(15)
        .default([]),
    })
    .optional(),
  attachment: z
    .object({
      kind: z.enum(["photo", "document"]),
      name: z.string().max(120),
    })
    .optional(),
});

function detectLanguage(text: string, fallback: "en" | "te" | "hi"): "en" | "te" | "hi" | "other" {
  if (/[\u0C00-\u0C7F]/.test(text)) return "te";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/^[a-zA-Z0-9\s.,?!'"₹\-:/()%]+$/.test(text)) return "en";
  return fallback;
}

function sanitizeReply(raw: string): string {
  // Remove stray CJK characters, normalize non-breaking spaces/hyphens,
  // strip markdown bold/headings, and preserve intentional newlines for multi-step replies.
  return raw
    .replace(/[\u4E00-\u9FFF]+/g, "")
    .replace(/[\u00A0\u2009\u202F]/g, " ")
    .replace(/\u2011/g, "-")
    .replace(/\*\*/g, "")
    .replace(/^#{1,4}\s+/gm, "")
    .replace(/[^\S\r\n]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Tools whose whole effect is on the screen or in memory; nothing to read back. */
const SCREEN_ONLY = new Set(["navigate_and_control_ui", "propose_consequential_action", "manage_memory"]);

function screenOnlyReply(calls: { function: { name: string; arguments: string } }[], locale: "en" | "te" | "hi", ctx: ToolRunContext): string | undefined {
  const quiet = calls.every((c) => {
    if (SCREEN_ONLY.has(c.function.name)) return !(c.function.name === "manage_memory" && /"list"/.test(c.function.arguments));
    // The map tool also reads datasets when asked for query_data; then the model must speak.
    return c.function.name === "operate_map_workspace" && !/"query_data"\s*:\s*\[\s*"/.test(c.function.arguments);
  });
  if (!quiet) return undefined;
  const te = locale === "te";
  if (ctx.confirmations?.length || ctx.confirmation) return te ? "సరేనండి, స్క్రీన్ మీద పెట్టా. ఒకసారి చూసి Confirm నొక్కండి." : "Okay, it's on screen. Have a look and tap Confirm.";
  if (calls.some((c) => c.function.name === "manage_memory")) {
    const forgot = calls.some((c) => /"forget"/.test(c.function.arguments));
    return te ? (forgot ? "సరేనండి, అది మర్చిపోయా." : "సరేనండి, గుర్తుంచుకుంటా.") : (forgot ? "Okay, forgotten." : "Got it, I'll remember that.");
  }
  return te ? "సరేనండి, స్క్రీన్ మీద చూపిస్తున్నా." : "Okay, it's on screen now.";
}

function buildPlan(ctx: ToolRunContext): TaskPlanItem[] {
  const items: TaskPlanItem[] = [];
  for (const step of ctx.steps) {
    const isConfirmation = step.startsWith("Prepared confirmation:");
    items.push({
      label: step,
      status: isConfirmation ? "needs_confirmation" : "done",
    });
  }
  return items;
}

export async function GET(): Promise<Response> {
  const cfg = getGroqRuntimeConfig();
  return Response.json(
    {
      ok: true,
      configured: cfg.keys.length > 0,
      model: cfg.model,
      keyCount: cfg.keys.length,
    },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: Request): Promise<Response> {
  const started = Date.now();
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json(
      { ok: false, errorCode: "INVALID_JSON", reply: "Invalid request payload." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const parsed = requestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      { ok: false, errorCode: "INVALID_REQUEST", reply: "Please enter a valid message." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const { message, history, context, snapshot, memory, attachment, voice } = parsed.data;
  const detectedLang = detectLanguage(message, context.locale);
  const replyLocale: "en" | "te" | "hi" = detectedLang === "other" ? context.locale : detectedLang;

  // 1. Deterministic emergency screen (never waits on LLM)
  const emergency = classifyEmergency(message);
  if (emergency !== null) {
    const out: AssistantTurnResponse = {
      ok: true,
      emergency: true,
      reply: emergencyMessage(emergency, replyLocale),
      language: detectedLang,
      steps: ["Safety screen triggered"],
      plan: [{ label: "Safety screen triggered", status: "done" }],
      uiActions: [],
      cards: [],
      confirmation: null,
      confirmations: [],
      memoryMutations: [],
      contextPatch: { lastOperation: `emergency:${emergency}` },
      meta: { model: null, keySlot: null, fallbackUsed: false, durationMs: Date.now() - started },
    };
    return Response.json(out, { headers: { "cache-control": "no-store" } });
  }

  // 2. Build tool context and initial message list
  const ctx: ToolRunContext = {
    session: context,
    snapshot,
    memory,
    steps: [],
    uiActions: [],
    cards: [],
    confirmation: null,
    confirmations: [],
    memoryMutations: [],
    contextPatch: {},
  };

  // Spoken turns: pin the reply language to what they just said (history may be in the other one).
  const hints = voice ? [transcriptHints(message), `[Reply in ${replyLocale === "te" ? "Telugu" : "English"}]`].filter(Boolean).join(" ") : undefined;
  const userPrompt = attachment
    ? `${message}\n[Attached ${attachment.kind}: ${attachment.name}. Note: image bytes stay local on the device; do not diagnose crop disease or invent OCR values — guide to /app/inputs/documents for receipt/label review or /app/farm/fields for observation.]`
    : hints ? `${message}\n${hints}` : message;

  const formattedHistory: GroqMessage[] = history.slice(-14).map((m) => ({
    role: m.role,
    content: m.meta ? `${m.content}\n[${m.meta}]` : m.content,
  }));

  // Spoken turns use the compact brain: same tools and rules in about a third of the tokens.
  const messages: GroqMessage[] = [
    voice
      ? { role: "system", content: buildVoiceSystemPrompt(context, memory) }
      : { role: "system", content: buildSystemPrompt(context, memory) },
    ...(voice ? formattedHistory.slice(-10) : formattedHistory),
    { role: "user", content: userPrompt },
  ];

  let finalModel: string | null = null;
  let finalKeySlot: number | null = null;
  let fallbackUsed = false;
  let finalReply = "";
  const toolNames: string[] = [];
  let lastPriceArgs: string | undefined;
  let lastSupplyArgs: string | undefined;
  let promptTokens = 0;
  let llmMs = 0;
  const toolMs: Record<string, number> = {};

  // 3. Bounded multi-step tool-calling loop
  for (let step = 0; step <= MAX_TOOL_STEPS; step++) {
    const useTools = step < MAX_TOOL_STEPS;
    const llmStarted = Date.now();
    const completion = await callGroqChat({
      messages,
      tools: useTools ? (voice ? VOICE_TOOLS : ASSISTANT_TOOLS) : undefined,
      temperature: 0.15,
      maxTokens: voice ? 900 : 1600,
      signal: request.signal,
      ...(voice ? { reasoningEffort: "low" as const, maxWaitMs: 2500 } : {}),
    });

    if (!completion.ok || !completion.message) {
      const errorMsg =
        completion.errorCode === "GROQ_UNCONFIGURED"
          ? "Assistant AI service is not configured on the server (missing GROQ_API_KEY)."
          : completion.errorCode === "GROQ_RATE_LIMITED"
            ? replyLocale === "te"
              ? "ఒకేసారి చాలా ప్రశ్నలు వచ్చాయండి. కొన్ని సెకన్లు ఆగి మళ్ళీ అడగండి."
              : voice
                ? "I'm getting a lot of questions at once. Ask me again in a few seconds?"
                : "The AI service is currently busy across configured API keys. Please try again in a moment."
            : replyLocale === "te"
              ? "క్షమించండి, ఇది ఇప్పుడు పూర్తి చేయలేకపోయా. ఏదీ మారలేదు. ఇంకోసారి అడగండి."
              : voice
                ? "Sorry, I couldn't finish that just now. Nothing was changed. Try asking again?"
                : "The AI service could not complete this request right now. No data was modified.";

      const errOut: AssistantTurnResponse = {
        ok: false,
        reply: errorMsg,
        language: detectedLang,
        steps: ctx.steps,
        plan: buildPlan(ctx),
        uiActions: ctx.uiActions,
        cards: ctx.cards,
        confirmation: ctx.confirmations?.[0] ?? ctx.confirmation,
        confirmations: ctx.confirmations,
        memoryMutations: ctx.memoryMutations,
        contextPatch: ctx.contextPatch,
        errorCode: completion.errorCode ?? "GROQ_UPSTREAM_ERROR",
        meta: {
          model: finalModel,
          keySlot: finalKeySlot,
          fallbackUsed: true,
          durationMs: Date.now() - started,
        },
      };
      return Response.json(errOut, { status: 503, headers: { "cache-control": "no-store" } });
    }

    llmMs += Date.now() - llmStarted;
    promptTokens += completion.usage?.promptTokens ?? 0;
    finalModel = completion.model ?? finalModel;
    finalKeySlot = completion.keySlot ?? finalKeySlot;
    fallbackUsed = fallbackUsed || completion.fallbackUsed;

    const msg = completion.message;
    const toolCalls = msg.tool_calls ?? [];

    // Answered without looking anything up, though the library or the scheme rules cover it: look it
    // up here and let the model answer again from that.
    const need = toolCalls.length === 0 && useTools && !toolNames.length && !attachment ? factsNeeded(message) : null;
    if (need) {
      const args = JSON.stringify(need), id = `facts-${step}`;
      toolNames.push("query_knowledge_and_schemes");
      messages.push({ role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name: "query_knowledge_and_schemes", arguments: args } }] });
      messages.push({ role: "tool", tool_call_id: id, name: "query_knowledge_and_schemes", content: await executeTool("query_knowledge_and_schemes", args, ctx) });
      continue;
    }

    if (toolCalls.length === 0 || !useTools) {
      finalReply = sanitizeReply(msg.content ?? "");
      break;
    }

    messages.push({
      role: "assistant",
      content: msg.content ?? null,
      tool_calls: toolCalls,
    });

    let failed = false;
    for (const tc of toolCalls.slice(0, 8)) {
      toolNames.push(tc.function.name);
      if (tc.function.name === "reported_market_prices") lastPriceArgs = tc.function.arguments;
      if (tc.function.name === "supply_outlook") lastSupplyArgs = tc.function.arguments;
      const toolStarted = Date.now();
      const toolOutput = await executeTool(tc.function.name, tc.function.arguments, ctx);
      toolMs[tc.function.name] = (toolMs[tc.function.name] ?? 0) + Date.now() - toolStarted;
      if (/"error"\s*:/.test(toolOutput)) failed = true;
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        name: tc.function.name,
        content: toolOutput,
      });
    }
    // A spoken turn that only changed the screen, proposed a write or saved a memory needs no
    // second model call to say so: answer at once, in fixed words that cannot overclaim.
    const said = voice && !failed ? screenOnlyReply(toolCalls, replyLocale, ctx) : undefined;
    if (said) { finalReply = said; break; }
  }

  // Spoken prices are also shown (rule 3 of the voice prompt). When the model looked prices up but
  // did not open the page, or found none and said "showing the market page", open it here so what
  // the caller hears matches the screen.
  if (voice && lastPriceArgs && !ctx.uiActions.some(a => JSON.stringify(a).includes("/app/markets"))) {
    let price: Record<string, unknown> = {};
    try { price = JSON.parse(lastPriceArgs) as Record<string, unknown>; } catch { /* keep the page unfiltered */ }
    const patch: Record<string, string> = {};
    for (const k of ["district", "crop", "market"] as const) if (typeof price[k] === "string" && price[k]) patch[k] = price[k] as string;
    await executeTool("navigate_and_control_ui", JSON.stringify({ route: "/app/markets", ui_target: "markets", patch, step_label: "Opened Markets" }), ctx);
  }

  // Read aloud, "వరి (paddy)" sounds like a stutter: drop English glosses in brackets.
  if (voice && replyLocale === "te") finalReply = finalReply.replace(/\s*\([A-Za-z][A-Za-z .,'/-]*\)/g, "");
  if (voice) finalReply = keepFarmerWords(finalReply, message);
  if (voice) finalReply = guardSpokenClaims(finalReply, replyLocale, ctx.confirmations?.length || (ctx.confirmation ? 1 : 0));
  // A reply about government schemes or farm practice leaves only if every figure, plant, product and
  // place in it is in this turn's data and it promises nothing. Otherwise the page's own words go out.
  if (finalReply) {
    const results = messages.filter((m) => m.role === "tool").map((m) => m.content ?? "");
    let support = [message, ...history.filter((m) => m.role === "user").map((m) => m.content), ...results].join("\n");
    const best = messages.filter((m) => m.role === "tool" && m.name === "query_knowledge_and_schemes").map((m) => {
      try { return (JSON.parse(m.content ?? "") as { knowledge?: ReturnType<typeof knowledgeFacts> }).knowledge?.best ?? null; } catch { return null; }
    }).filter((b) => b !== null).at(-1) ?? null;
    const looked = !best && results.some((r) => /"schemeRules"/.test(r));
    let supply: ReturnType<typeof supplyFacts> | null = null;
    // from the tool's own arguments: a long result may reach this point shortened
    // a price in a named later month is beyond the 14-day range: past years answer it, whatever the model looked up
    const later = laterPriceQuestion(message), onlyLater = !!later && !asksNearToo(message);
    const unlooked = later ?? (lastSupplyArgs || toolNames.includes("price_outlook") ? null : supplyQuestion(message));
    if (unlooked) supply = supplyFacts(unlooked);
    if (lastSupplyArgs && !later) try { supply = supplyFacts(JSON.parse(lastSupplyArgs) as Record<string, unknown>); } catch { /* the tool refused these arguments too */ }
    // Future prices first: what the outlook did not say (a figure, a direction, advice) never leaves.
    // A question about crowded mandis at harvest was already answered from past years: the 14-day price outlook has no say in it.
    const ahead = supply && (onlyLater || !toolNames.includes("price_outlook")) ? { reply: finalReply, facts: null, replaced: false } : guardForecastReply({ reply: finalReply, message, results });
    if (ahead.replaced && !toolNames.includes("price_outlook") && ahead.facts && ctx.cards.length < 4) ctx.cards.push(outlookCard(ahead.facts));
    const modelReply = finalReply;
    finalReply = ahead.reply;
    if (ahead.facts) support = `${support}\n${ahead.facts.say}`;
    let fixed = ""; // the record's own words: the scheme and practice checks below never see or replace them
    if (supply) {
      const withSupply = `${support}\n${JSON.stringify(supply)}`;
      // asked about both the harvest rush and the coming days: each answer goes out in its own words.
      // When the model answered without the record, nothing it said about the crop's rush rests on it.
      const both = ahead.facts && replyLocale === "en" ? ahead.facts.say : "";
      const turn = supplyTurn({ reply: both ? modelReply : finalReply, support: withSupply, facts: supply, locale: replyLocale, tools: toolNames, force: !!both || (!!unlooked && supply.known) });
      fixed = [later && replyLocale === "en" ? tooFar(supply.known ? supply.harvestMonth : "a later month") : "", turn.fixed, both].filter(Boolean).join("\n\n");
      if (onlyLater) ctx.cards = ctx.cards.filter((c) => c.title !== "Price outlook"); // its 14 days say nothing about that month
      finalReply = turn.rest;
      // a scheme's figure is not proven by the same number standing in the mandi record
      if (!turn.fixed) support = withSupply;
      if (asksToOpen(message) && !ctx.uiActions.some((a) => a.type === "navigate")) ctx.uiActions.push({ type: "navigate", route: supply.page, query: {}, label: "Opened Supply outlook" });
      // the page opens on the crop, month and district that were asked about
      const control = ctx.uiActions.find((a) => a.type === "set_ui_control" && a.target === "supply");
      if (supply.known && control?.type === "set_ui_control") control.patch = { ...control.patch, ...supplyPatch(supply) };
      else if (supply.known && ctx.uiActions.some((a) => a.type === "navigate" && a.route.startsWith(supply.page)))
        ctx.uiActions.push({ type: "set_ui_control", target: "supply", patch: supplyPatch(supply), label: "Set the supply outlook" });
    }
    const scheme = guardSchemeReply({ reply: finalReply, message, locale: replyLocale, support, looked, known: snapshot?.schemeFacts });
    const last = scheme.ids.length || looked ? scheme : guardKnowledgeReply({ reply: finalReply, support, best, dose: asksForDose(message), locale: replyLocale, spoken: !!voice });
    finalReply = last.reply;
    // the model's reply held the supply answer too: replacing it for another feature's sake must not lose that
    if (last.replaced && supply?.known && !fixed) fixed = supply.say;
    finalReply = [fixed, finalReply].filter(Boolean).join("\n\n");
    if (scheme.ids.length && (scheme.replaced || results.some((r) => /"schemeRules"/.test(r)))) ctx.cards.push(...schemeCards(scheme.ids, snapshot?.schemeFacts).slice(0, Math.max(0, 4 - ctx.cards.length)));
  }
  if (!finalReply && voice) {
    finalReply = replyLocale === "te"
      ? ctx.confirmations?.length || ctx.confirmation ? "సరేనండి, స్క్రీన్ మీద పెట్టా. ఒకసారి చూసి ఓకే నొక్కండి." : ctx.uiActions.length ? "సరేనండి, స్క్రీన్ మీద చూపిస్తున్నా." : "క్షమించండి, సరిగ్గా అర్థం కాలేదు. ఇంకోసారి చెప్తారా?"
      : ctx.confirmations?.length || ctx.confirmation ? "Done, it's on screen for you to confirm." : ctx.uiActions.length ? "Okay, it's on screen." : "Sorry, I didn't quite get that. Could you say it again?";
  }
  if (!finalReply) {
    finalReply = ctx.steps.length
      ? `Completed: ${ctx.steps.join("; ")}.`
      : "I could not generate a response for that request. Please try rephrasing.";
  }

  if (ctx.steps.length > 0) {
    ctx.contextPatch.lastOperation = ctx.steps.at(-1);
    ctx.contextPatch.lastResultSummary = finalReply.slice(0, 400);
  }

  const response: AssistantTurnResponse = {
    ok: true,
    reply: finalReply,
    language: detectedLang,
    steps: ctx.steps,
    plan: buildPlan(ctx),
    uiActions: ctx.uiActions,
    cards: ctx.cards,
    confirmation: ctx.confirmations?.[0] ?? ctx.confirmation,
    confirmations: ctx.confirmations,
    memoryMutations: ctx.memoryMutations,
    contextPatch: ctx.contextPatch,
    meta: {
      model: finalModel,
      keySlot: finalKeySlot,
      fallbackUsed,
      durationMs: Date.now() - started,
      tools: toolNames,
      promptTokens,
      llmMs,
      toolMs,
    },
  };

  return Response.json(response, { headers: { "cache-control": "no-store" } });
}
