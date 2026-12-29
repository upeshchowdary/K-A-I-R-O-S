import { z } from "zod";
import { getGroqRuntimeConfig } from "@/lib/assistant/server/env";
import { classifyEmergency, emergencyMessage } from "@/lib/assistant/server/emergency";
import { callGroqChat, type GroqMessage } from "@/lib/assistant/server/groq";
import {
  ASSISTANT_TOOLS,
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

import { sayGrow, weekAhead } from "@/lib/assistant/server/grow-facts";
import { guardDose } from "@/lib/assistant/server/dose-guard";
import { asksForDose, type knowledgeFacts } from "@/lib/assistant/server/knowledge-facts";
import { jobPart, moneyPart } from "@/lib/assistant/day";
import { honestMap } from "@/lib/assistant/server/map-claims";
import { datePrices, pricesRead, rightWeekdays } from "@/lib/assistant/server/price-day";
import { marketDay } from "@/lib/market-report";
import { guardForecastReply } from "@/lib/assistant/server/forecast-guard";
import { guardKnowledgeReply, unsupportedWords } from "@/lib/assistant/server/knowledge-guard";
import { asksNearToo, asksToOpen, laterPriceQuestion, supplyFacts, supplyPatch, supplyQuestion, supplyTurn, tooFar } from "@/lib/assistant/server/supply-facts";
import { factsNeeded, guardSchemeReply, schemeCards } from "@/lib/assistant/server/scheme-guard";
import { refused } from "@/lib/server-guard";
import { ACTION_REGISTRY } from "@/lib/assistant/registry";
import { voiceCrop } from "@/lib/voice/market";
import { POST as quickCommand } from "@/app/api/voice/command/route";
import { buildTypedSystemPrompt, buildVoiceSystemPrompt, claimsSaved, guardSpokenClaims, keepFarmerWords, transcriptHints, voiceTools } from "@/lib/assistant/server/voice-brain";

const VOICE_TOOLS = voiceTools(ASSISTANT_TOOLS);

const MAX_TOOL_STEPS = 10;
const GROW_ASKED = /\b(?:what|which)\b.{0,40}\b(?:grow|plant|sow|cultivate)\b|\bintercrop|\b(?:grow|plant|sow)\b.{0,30}\b(?:beside|between|along|with|together)\b/i;
/** Names may stand in the other script; most of an answer may not. */
function wrongScript(reply: string, locale: "en" | "te" | "hi"): boolean {
  const te = (reply.match(/[\u0C00-\u0C7F]/g) ?? []).length, en = (reply.match(/[A-Za-z]/g) ?? []).length;
  return locale === "en" ? te > 8 : locale === "te" ? en > 40 && te === 0 : false;
}
const PRICE_ASKED = "Quick price lookup";

/** "Open markets" and "maize price in Guntur" need no model: the same strict reader that serves calls answers them at once. */
async function quickTurn(message: string, locale: "en" | "te" | "hi", context: ToolRunContext["session"]): Promise<Partial<AssistantTurnResponse> | undefined> {
  if (locale === "hi") return undefined;
  const crop = context.lastCrop ? voiceCrop(context.lastCrop) : undefined;
  const last = context.lastOperation === PRICE_ASKED && context.lastDistrict ? { district: context.lastDistrict, period: "latest", ...(crop ? { crop } : {}) } : undefined;
  const res = await quickCommand(new Request("http://localhost/quick", { method: "POST", body: JSON.stringify({ text: message, locale, currentRoute: context.currentRoute.split("?")[0], last }) })).catch(() => null);
  const r = res?.ok ? ((await res.json()) as { reply?: string; handoff?: boolean; emergency?: boolean; clarification?: unknown; uiActions?: AssistantTurnResponse["uiActions"]; district?: string; crop?: string; period?: string }) : null;
  // a question back, "go back" and "what is this page" are left to the assistant, which knows the chat
  if (!r?.reply || !r.uiActions?.length || r.handoff || r.emergency || r.clarification) return undefined;
  const open = r.uiActions.find((a) => a.type === "navigate"), title = ACTION_REGISTRY.find((x) => open?.type === "navigate" && x.route === open.route)?.title;
  return {
    reply: r.period ? r.reply : locale === "te" ? "సరేనండి, ఓపెన్ చేశా." : `${title ?? "The page"} is open. What would you like to know about it?`,
    uiActions: r.uiActions.map((a) => (a.type === "navigate" ? { ...a, label: `Opened ${title ?? "the page"}` } : a)),
    steps: r.period ? ["Read the reported mandi prices"] : [],
    contextPatch: { currentRoute: open?.type === "navigate" ? open.route : undefined, lastOperation: r.period ? PRICE_ASKED : "Opened a page", ...(r.district ? { lastDistrict: r.district } : {}), ...(r.crop ? { lastCrop: r.crop } : {}) },
  };
}

/** What was done, in fixed words, when the model has no turn left to say it. */
function doneReply(ctx: ToolRunContext, locale: "en" | "te" | "hi"): string | undefined {
  const te = locale === "te", waits = ctx.confirmations?.length ?? (ctx.confirmation ? 1 : 0), open = ctx.uiActions.findLast((a) => a.type === "navigate");
  const title = open?.type === "navigate" ? ACTION_REGISTRY.find((r) => r.route === open.route.split("?")[0])?.title : undefined;
  return [
    ctx.uiActions.length ? (te ? "సరేనండి, స్క్రీన్ మీద చూపిస్తున్నా." : ctx.uiActions.some((a) => a.type === "map_command") ? "It is on the map now." : title ? `${title} is open.` : "Done, it is on your screen.") : "",
    ctx.memoryMutations?.length ? (te ? "సరేనండి, గుర్తుంచుకుంటా." : "Okay, noted in my memory.") : "",
    waits ? (te ? "ఒకసారి చూసి Confirm నొక్కండి." : waits > 1 ? `${waits} things are ready. Check them, then press Yes.` : "It is ready. Check it, then press Yes.") : "",
  ].filter(Boolean).join(" ") || undefined;
}
/** Only a short order can be answered with "done": a question, or a list of things, needs the model's own words. */
const isPlainOrder = (message: string) => message.length <= 90 && !/\?|\b(?:what|how|why|which|when|who|whose|should|can|could|is|are|will|do|does|tell|explain|compare|then|also|and)\b/i.test(message) && !/[\u0C00-\u0C7F]/.test(message);

/** What the browser has kept from earlier turns: too long is cut, not refused, or every later question of that chat would be refused too. */
const short = (most: number) => z.string().transform((x) => x.slice(0, most));
/** The newest of a long list. A farmer of many seasons must still be able to ask. */
const newest = <T extends z.ZodType>(item: T, most: number) => z.array(item).transform((x) => x.slice(-most));
const cashView = z.object({ end: z.number(), low: z.number(), lowDay: z.string().max(10), outDay: z.string().max(10).nullable() });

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
    currentRoute: short(200).default("/app/today"),
    locale: z.enum(["en", "te", "hi"]).default("en"),
    farmId: z.string().max(64).default("farm-kothapalli"),
    seasonId: z.string().max(64).default("ssn-rabi-2026"),
    lastState: short(80).optional(),
    lastDistrict: short(80).optional(),
    lastMarketId: short(80).optional(),
    lastCrop: short(80).optional(),
    lastVariety: short(80).optional(),
    lastGrade: short(80).optional(),
    lastFieldId: short(80).optional(),
    lastWeatherPoint: z
      .object({ lat: z.number(), lon: z.number(), label: short(80) })
      .optional(),
    lastOperation: short(120).optional(),
    lastResultSummary: short(500).optional(),
  }),
  snapshot: z
    .object({
      own: z.boolean().optional(),
      shed: z.array(z.object({ id: z.string().max(64).optional(), name: short(60), haveKg: z.number(), needKg: z.number(), comingKg: z.number().optional() })).max(40).optional(),
      groups: z.array(z.object({ id: z.string().max(64), joined: z.boolean(), mine: z.number(), total: z.number().nullable(), least: z.number(), ready: z.boolean().nullable(), costPaise: z.number().nullable() })).max(20).optional(),
      cash: z.object({ inHand: z.number().nullable(), plan: cashView, late: cashView.nullable() }).optional(),
      here: z.object({ lat: z.number(), lon: z.number(), name: z.string().max(80).nullable() }).optional(),
      movedJobs: z.record(z.string(), z.string().max(10)).optional(),
      ledgerCount: z.number().int().nonnegative(),
      customFields: z
        .array(
          z.object({
            id: z.string(),
            name: short(80),
            areaAcres: z.number(),
            crop: z.string().nullable(),
            stage: z.string(),
            seasonId: z.string(),
          }),
        )
        .max(100),
      localTasks: newest(
        z.object({
          id: z.string(),
          fieldId: z.string(),
          title: z.string(),
          due: z.string(),
          status: z.string(),
        }),
        300,
      ),
      taskStatus: z.record(z.string(), z.enum(["todo", "done", "snoozed"])),
      observations: newest(
        z.object({
          id: z.string(),
          fieldId: z.string(),
          date: z.string(),
          type: z.string(),
          value: z.string(),
          unit: z.string(),
          note: z.string().optional(),
        }),
        300,
      ),
      // the whole book, so that a total is a total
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
            proof: z.string().optional(),
          }),
        )
        .max(5000),
      schemeFacts: z.record(z.string(), z.union([z.string(), z.boolean()])),
      groupMember: z.record(
        z.string(),
        z.object({ joined: z.boolean(), qtyKg: z.number(), revision: z.number() }),
      ),
      bookmarks: newest(z.string(), 200),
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
      name: short(120),
    })
    .optional(),
});

function detectLanguage(text: string, fallback: "en" | "te" | "hi"): "en" | "te" | "hi" | "other" {
  if (/[\u0C00-\u0C7F]/.test(text)) return "te";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/^[a-zA-Z0-9\s.,?!'"₹\-:/()%]+$/.test(text)) return "en";
  return fallback;
}

const LAYER_WORDS: Record<string, string> = { sat_true_colour: "photo", surface_water: "water", irrigation_canals: "canals", terrain_3d: "3D" };
function sanitizeReply(raw: string): string {
  // Remove stray CJK characters, normalize non-breaking spaces/hyphens,
  // strip markdown bold/headings, and preserve intentional newlines for multi-step replies.
  return raw
    .replace(/\s*\[(?:Steps|Proposals|Turn context|Reply in|Heard as)\b[^\]]*\]/gi, "")
    .replace(/\b(?:sat_[a-z_]+|surface_water|irrigation_canals|terrain_3d)\b/g, (id) => LAYER_WORDS[id] ?? "crops")
    .replace(/[\u4E00-\u9FFF]+/g, "")
    .replace(/[\u00A0\u2009\u202F]/g, " ")
    .replace(/\u2011/g, "-")
    .replace(/\s*[([](?:(?:field|entry|task|job)?\s*(?:id)?\s*[:=]?\s*)?(?:land|fld|led|tsk|ltask|lobs|mkt|grp|ssn|act)-[\w-]+[)\]]/gi, "") // our own short names say nothing to a farmer
    .replace(/\*\*|__|`+/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/!?\[([^\]\n]+)\]\([^)\s]*\)/g, "$1") // a link in words: the page's own buttons go to pages
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, "")
    .replace(/^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/gm, "")
    .replace(/^\s*\|(.+)\|\s*$/gm, (_, row: string) => `- ${row.split("|").map((x) => x.trim()).filter(Boolean).join(", ")}`)
    .replace(/(^|[\s(])\*(\S(?:[^*\n]*\S)?)\*(?=[\s).,;:!?]|$)/gm, "$1$2")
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

/** The half of "add 1200 for diesel, and remind me to weed on Monday" that has no slip yet, in the farmer's words. */
function leftOut(message: string, ctx: ToolRunContext): string | null {
  const has = (op: string) => !!ctx.confirmations?.some((c) => c.operation === op), money = moneyPart(message), job = jobPart(message);
  if (!money || !job || has("add_ledger_entry") === has("add_farm_task")) return null;
  return has("add_farm_task") ? `add_ledger_entry for: ${money}` : `add_farm_task for: ${job}`;
}

export async function GET(): Promise<Response> {
  const cfg = getGroqRuntimeConfig();
  return Response.json(
    {
      ok: true,
      configured: cfg.keys.length > 0,
    },
    { headers: { "cache-control": "no-store" } },
  );
}

/** The whole answer, waits included. The chat then says that it could not finish, instead of hanging. */
const DEADLINE_MS = 90_000;

export async function POST(request: Request): Promise<Response> {
  const started = Date.now();
  const no = refused(request, "assistant", 20);
  if (no) return no;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(DEADLINE_MS)]);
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

  if (!voice && !attachment) {
    const quick = await quickTurn(message, replyLocale, context);
    if (quick) return Response.json({
      ok: true, reply: "", language: detectedLang, steps: [], uiActions: [], cards: [], confirmation: null, confirmations: [], memoryMutations: [], contextPatch: {}, ...quick,
      meta: { model: null, keySlot: null, fallbackUsed: false, durationMs: Date.now() - started, tools: ["quick"] },
    } satisfies AssistantTurnResponse, { headers: { "cache-control": "no-store" } });
  }

  // 2. Build tool context and initial message list
  const ctx: ToolRunContext = {
    message,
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
  const hints = voice ? [transcriptHints(message), `[Reply in ${replyLocale === "te" ? "Telugu" : "English"}]`].filter(Boolean).join(" ") : `[Reply in ${replyLocale === "te" ? "Telugu" : replyLocale === "hi" ? "Hindi" : "English"}]`;
  const userPrompt = attachment
    ? `${message}\n[Attached ${attachment.kind}, named "${attachment.name.replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim()}". You cannot see it: only its name was sent. Say so, invent nothing about it, and offer /app/eye for a leaf or a pack, or /app/inputs/documents for a bill.]`
    : hints ? `${message}\n${hints}` : message;

  const formattedHistory: GroqMessage[] = history.slice(-14).map((m) => ({
    role: m.role,
    content: m.meta ? `${m.content}\n[${m.meta}]` : m.content,
  }));

  // Both brains are compact: a free key allows 8,000 tokens a minute, and a chat is more than one question.
  const messages: GroqMessage[] = [
    voice
      ? { role: "system", content: buildVoiceSystemPrompt(context, memory, snapshot) }
      : { role: "system", content: buildTypedSystemPrompt(context, memory, weekAhead(), snapshot) },
    ...formattedHistory.slice(-10),
    { role: "user", content: userPrompt },
  ];

  let finalModel: string | null = null;
  let finalKeySlot: number | null = null;
  let fallbackUsed = false;
  let finalReply = "";
  const toolNames: string[] = [];
  let asked = false; // for the right language, once
  let failedWrite = false; // a slip was refused for a reason the farmer must hear, such as a missing price
  let nudged = false; // two things in one sentence and one slip: the other is asked for, once
  let unsaid = false; // a tool refused, or has something that must be told in words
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
      tools: useTools ? (VOICE_TOOLS) : undefined,
      temperature: 0.15,
      maxTokens: 900,
      signal,
      reasoningEffort: "low",
      ...(voice ? { maxWaitMs: 2500 } : {}),
    });

    if (!completion.ok || !completion.message) {
      // the work itself was done and only the closing sentence is missing: say it in fixed words rather than call it a failure
      const done = step > 0 && !unsaid ? doneReply(ctx, replyLocale) : undefined;
      if (done) { finalReply = done; break; }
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
    const toolCalls = (msg.tool_calls ?? []).slice(0, 8); // every call that is sent back must have its result beside it

    // Answered without looking anything up, though the library or the scheme rules cover it: look it
    // up here and let the model answer again from that.
    const missing = toolCalls.length === 0 && useTools && !nudged && !failedWrite ? leftOut(message, ctx) : null;
    if (missing) {
      nudged = true;
      messages.push({ role: "assistant", content: msg.content || "One is ready." }, { role: "user", content: `One part is not on the screen yet. Now call propose_consequential_action with ${missing}` });
      continue;
    }
    const need = toolCalls.length === 0 && useTools && !toolNames.length && !attachment ? factsNeeded(message) : null;
    if (need) {
      const args = JSON.stringify(need), id = `facts-${step}`;
      toolNames.push("query_knowledge_and_schemes");
      messages.push({ role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name: "query_knowledge_and_schemes", arguments: args } }] });
      messages.push({ role: "tool", tool_call_id: id, name: "query_knowledge_and_schemes", content: await executeTool("query_knowledge_and_schemes", args, ctx) });
      continue;
    }

    // The same for what to grow: seen live, "mustard as a cover crop" from the model's memory, though the farm's own page works it out.
    if (toolCalls.length === 0 && useTools && !toolNames.length && !attachment && GROW_ASKED.test(message)) {
      const id = `grow-${step}`, args = JSON.stringify({ about: message.slice(0, 60) });
      toolNames.push("grow_suggestions");
      messages.push({ role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name: "grow_suggestions", arguments: args } }] });
      messages.push({ role: "tool", tool_call_id: id, name: "grow_suggestions", content: await executeTool("grow_suggestions", args, ctx) });
      continue;
    }

    if (toolCalls.length === 0 || !useTools) {
      finalReply = sanitizeReply(msg.content ?? "");
      // now and then the model answers an English question in Telugu, or the other way round: ask once more
      if (!asked && useTools && wrongScript(finalReply, replyLocale)) {
        asked = true;
        messages.push({ role: "assistant", content: finalReply }, { role: "user", content: `Say exactly that again in ${replyLocale === "te" ? "Telugu" : "English"}, only in that language.` });
        continue;
      }
      break;
    }

    messages.push({
      role: "assistant",
      content: msg.content ?? null,
      tool_calls: toolCalls,
    });

    let failed = false;
    for (const tc of toolCalls) {
      toolNames.push(tc.function.name);
      if (tc.function.name === "reported_market_prices") lastPriceArgs = tc.function.arguments;
      if (tc.function.name === "supply_outlook") lastSupplyArgs = tc.function.arguments;
      const toolStarted = Date.now();
      const toolOutput = await executeTool(tc.function.name, tc.function.arguments, ctx);
      toolMs[tc.function.name] = (toolMs[tc.function.name] ?? 0) + Date.now() - toolStarted;
      // a refusal, or something that must be said in words, cannot be answered with "it's on screen now"
      if (/"(?:error|mustSay)"\s*:/.test(toolOutput)) { failed = true; if (tc.function.name === "propose_consequential_action") failedWrite = true; }
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        name: tc.function.name,
        content: toolOutput,
      });
    }
    unsaid ||= failed;
    // A turn that only changed the screen, proposed a write or saved a memory needs no
    // second model call to say so: answer at once, in fixed words that cannot overclaim.
    const said = failed || (!nudged && leftOut(message, ctx)) ? undefined : voice ? screenOnlyReply(toolCalls, replyLocale, ctx) : isPlainOrder(message) && screenOnlyReply(toolCalls, replyLocale, ctx) ? doneReply(ctx, replyLocale) : undefined;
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
  finalReply = datePrices(finalReply, pricesRead(messages.filter((m) => m.role === "tool").map((m) => m.content ?? "")), marketDay());
  // asked twice and still in the other language: say less, but in theirs
  if (asked && wrongScript(finalReply, replyLocale)) finalReply = doneReply(ctx, replyLocale) ?? (replyLocale === "te" ? "వివరాలు స్క్రీన్ మీద ఉన్నాయండి." : "I have put what I found on your screen.");
  finalReply = rightWeekdays(finalReply, marketDay());
  if (replyLocale === "en") finalReply = honestMap(finalReply, messages.filter((m) => m.role === "tool").map((m) => m.content ?? ""));
  if (voice) finalReply = keepFarmerWords(finalReply, message);
  const waiting = ctx.confirmations?.length || (ctx.confirmation ? 1 : 0);
  const remembered = !!ctx.memoryMutations?.length; // "I've saved that" is true of what it was told to remember
  if (voice) { if (waiting || !remembered) finalReply = guardSpokenClaims(finalReply, replyLocale, waiting); }
  // typed: "added" while a slip still waits for a yes is untrue, whatever else the sentence says
  else if (waiting && guardSpokenClaims(finalReply, replyLocale, waiting) !== finalReply) finalReply = doneReply(ctx, replyLocale) ?? finalReply;
  // and with no slip at all nothing was written, whatever the model believes
  else if (!waiting && !remembered && !ctx.uiActions.length && claimsSaved(finalReply)) finalReply = guardSpokenClaims(finalReply, replyLocale, 0);
  // A reply about government schemes or farm practice leaves only if every figure, plant, product and
  // place in it is in this turn's data and it promises nothing. Otherwise the page's own words go out.
  if (finalReply) {
    const results = messages.filter((m) => m.role === "tool").map((m) => m.content ?? "");
    let support = [message, ...(memory?.facts ?? []).map((f) => f.text), ...history.filter((m) => m.role === "user").map((m) => m.content), ...results].join("\n");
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
    // a crop to plant that no record names is never passed on (the word list is English, like the check for practices)
    if (replyLocale === "en" && toolNames.some((n) => n === "grow_suggestions" || n === "crop_pair_check") && unsupportedWords(finalReply, support).length) finalReply = sayGrow(results);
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
  // the model's own door in the face, often beside a card on something else: say what can be asked instead
  if (!voice && replyLocale === "en" && /^i(?:.m| am) (?:really |very )?sorry,? but i can(?:.t|not) (?:help|assist) (?:you )?with (?:that|this)(?: request)?\.?$/i.test(finalReply)) { if (!asksForDose(message)) finalReply = "I can't help with that one. Ask me about prices, weather, your fields, your money, farm practices or government schemes. For your health, ask a doctor."; ctx.cards = []; }
  if (finalReply) finalReply = guardDose({ reply: finalReply, message, results: messages.filter((m) => m.role === "tool").map((m) => m.content ?? ""), locale: replyLocale });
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
