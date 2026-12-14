import { z } from "zod";
import { getGroqRuntimeConfig } from "@/lib/assistant/server/env";
import { classifyEmergency, emergencyMessage } from "@/lib/assistant/server/emergency";
import { callGroqChat, type GroqMessage } from "@/lib/assistant/server/groq";
import {
  ASSISTANT_TOOLS,
  buildSystemPrompt,
  executeTool,
  type ToolRunContext,
} from "@/lib/assistant/server/tools";
import type { AssistantTurnResponse } from "@/lib/assistant/types";

const MAX_TOOL_STEPS = 5;

const requestSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(2000),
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
  // Remove stray CJK characters if an upstream multilingual model emits an accidental token
  return raw.replace(/[\u4E00-\u9FFF]+/g, "").replace(/\*\*/g, "").replace(/\s{2,}/g, " ").trim();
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

  const { message, history, context, snapshot, attachment } = parsed.data;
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
      uiActions: [],
      cards: [],
      confirmation: null,
      contextPatch: { lastOperation: `emergency:${emergency}` },
      meta: { model: null, keySlot: null, fallbackUsed: false, durationMs: Date.now() - started },
    };
    return Response.json(out, { headers: { "cache-control": "no-store" } });
  }

  // 2. Build tool context and initial message list
  const ctx: ToolRunContext = {
    session: context,
    snapshot,
    steps: [],
    uiActions: [],
    cards: [],
    confirmation: null,
    contextPatch: {},
  };

  const userPrompt = attachment
    ? `${message}\n[Attached ${attachment.kind}: ${attachment.name}. Note: image bytes stay local on the device; do not diagnose crop disease or invent OCR values — guide to /app/inputs/documents for receipt/label review or /app/farm/fields for observation.]`
    : message;

  const messages: GroqMessage[] = [
    { role: "system", content: buildSystemPrompt(context) },
    ...history.slice(-10).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: userPrompt },
  ];

  let finalModel: string | null = null;
  let finalKeySlot: number | null = null;
  let fallbackUsed = false;
  let finalReply = "";

  // 3. Bounded tool-calling loop
  for (let step = 0; step <= MAX_TOOL_STEPS; step++) {
    const useTools = step < MAX_TOOL_STEPS;
    const completion = await callGroqChat({
      messages,
      tools: useTools ? ASSISTANT_TOOLS : undefined,
      temperature: 0.15,
      maxTokens: 900,
    });

    if (!completion.ok || !completion.message) {
      const errorMsg =
        completion.errorCode === "GROQ_UNCONFIGURED"
          ? "Assistant AI service is not configured on the server (missing GROQ_API_KEY)."
          : completion.errorCode === "GROQ_RATE_LIMITED"
            ? "The AI service is currently busy across configured API keys. Please try again in a moment."
            : "The AI service could not complete this request right now. No data was modified.";

      const errOut: AssistantTurnResponse = {
        ok: false,
        reply: errorMsg,
        language: detectedLang,
        steps: ctx.steps,
        uiActions: ctx.uiActions,
        cards: ctx.cards,
        confirmation: ctx.confirmation,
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

    finalModel = completion.model ?? finalModel;
    finalKeySlot = completion.keySlot ?? finalKeySlot;
    fallbackUsed = fallbackUsed || completion.fallbackUsed;

    const msg = completion.message;
    const toolCalls = msg.tool_calls ?? [];

    if (toolCalls.length === 0 || !useTools) {
      finalReply = sanitizeReply(msg.content ?? "");
      break;
    }

    messages.push({
      role: "assistant",
      content: msg.content ?? null,
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls.slice(0, 4)) {
      const toolOutput = await executeTool(tc.function.name, tc.function.arguments, ctx);
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        name: tc.function.name,
        content: toolOutput,
      });
    }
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
    uiActions: ctx.uiActions,
    cards: ctx.cards,
    confirmation: ctx.confirmation,
    contextPatch: ctx.contextPatch,
    meta: {
      model: finalModel,
      keySlot: finalKeySlot,
      fallbackUsed,
      durationMs: Date.now() - started,
    },
  };

  return Response.json(response, { headers: { "cache-control": "no-store" } });
}
