import { getGroqRuntimeConfig } from "./env";

const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_COOLDOWN_MS = 20_000;
const AUTH_COOLDOWN_MS = 300_000;

export interface GroqMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: GroqToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface GroqToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface GroqToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface GroqCompletionResult {
  ok: boolean;
  message?: GroqMessage;
  model?: string;
  keySlot?: number;
  fallbackUsed: boolean;
  errorCode?: "GROQ_UNCONFIGURED" | "GROQ_RATE_LIMITED" | "GROQ_AUTH_FAILED" | "GROQ_UPSTREAM_ERROR";
  errorDetail?: string;
  usage?: { promptTokens: number; completionTokens: number };
}

type CooldownReason = "rate" | "auth" | "upstream";

/** Per-(model, key) cooldown state so exhausted keys are skipped automatically. */
const keyCooldowns = new Map<string, { until: number; reason: CooldownReason }>();
let roundRobinCursor = 0;

/**
 * Tokens-per-minute left on each (model, key), from Groq's x-ratelimit headers. A free
 * key allows about 8k tokens a minute per model, so a request goes where it fits instead
 * of being sent, refused with 429 and retried after a wait.
 */
const tokenBudgets = new Map<string, { limit: number; remaining: number; refillMs: number; seenAt: number }>();

/** "7.66s", "1m2.5s", "450ms" → milliseconds. */
export function parseGroqDuration(v: string | null): number | undefined {
  if (!v) return undefined;
  let ms = 0; let matched = false;
  for (const [, n, unit] of v.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)) {
    matched = true;
    ms += Number(n) * (unit === "ms" ? 1 : unit === "s" ? 1000 : unit === "m" ? 60_000 : 3_600_000);
  }
  return matched ? Math.ceil(ms) : undefined;
}

function noteBudget(ck: string, headers: Headers): void {
  const limit = Number(headers.get("x-ratelimit-limit-tokens"));
  const remaining = Number(headers.get("x-ratelimit-remaining-tokens"));
  if (!Number.isFinite(limit) || !Number.isFinite(remaining) || limit <= 0) return;
  tokenBudgets.set(ck, { limit, remaining, refillMs: parseGroqDuration(headers.get("x-ratelimit-reset-tokens")) ?? 60_000, seenAt: Date.now() });
}

/** Tokens likely free on this (model, key) now; unknown buckets count as full. */
function projectedBudget(ck: string, now: number): number {
  const b = tokenBudgets.get(ck);
  if (!b) return Infinity;
  const refilled = b.refillMs > 0 ? (b.limit - b.remaining) * Math.min(1, (now - b.seenAt) / b.refillMs) : b.limit;
  return Math.min(b.limit, b.remaining + refilled);
}

/**
 * Rough request size as Groq counts it against tokens per minute: the prompt plus the whole
 * max_tokens allowance (Groq's 413 "Requested" figure includes it). Telugu packs fewer characters per token.
 */
export function estimateRequestTokens(messages: GroqMessage[], tools: GroqToolDefinition[] | undefined, maxTokens: number): number {
  const text = JSON.stringify(messages);
  const telugu = (text.match(/[\u0C00-\u0C7F]/g) ?? []).length;
  return Math.ceil((text.length - telugu) / 3.6 + telugu / 1.6 + (tools ? JSON.stringify(tools).length / 3.8 : 0) + maxTokens);
}

/** A free Groq key allows 8,000 tokens a minute per model; Groq refuses (413) any single request above it. */
const DEFAULT_TPM_LIMIT = 8_000;

/** The largest per-minute token limit any key has reported for this model (free keys: 8,000). */
function tokenLimitFor(model: string): number {
  let limit = 0;
  for (const [ck, b] of tokenBudgets) if (ck.startsWith(model + ":")) limit = Math.max(limit, b.limit);
  return limit || DEFAULT_TPM_LIMIT;
}

/**
 * Shrinks a request that no key could ever accept, so a long chat is answered instead of failing.
 * Order: clip older chat messages, then drop the oldest, then shorten this turn's largest tool
 * results. The system prompt and the farmer's latest message are never changed.
 */
export function fitMessagesToBudget(
  messages: GroqMessage[], tools: GroqToolDefinition[] | undefined, maxTokens: number, limit: number,
): GroqMessage[] {
  const target = Math.floor(limit * 0.92);
  const size = (ms: GroqMessage[]) => estimateRequestTokens(ms, tools, maxTokens);
  if (size(messages) <= target) return messages;
  let out = messages.map((m) => ({ ...m }));
  const lastUser = () => out.findLastIndex((m) => m.role === "user");
  const isHistory = (i: number) => i > 0 && i < lastUser() && out[i]!.role !== "system";

  for (let i = 1; i < lastUser() && size(out) > target; i++) {
    const c = out[i]!.content;
    if (isHistory(i) && c && c.length > 400) out[i]!.content = `${c.slice(0, 400)} …[earlier message shortened]`;
  }
  while (size(out) > target) {
    const i = out.findIndex((_, idx) => isHistory(idx));
    if (i < 0) break;
    out = out.filter((_, idx) => idx !== i);
  }
  // Each cut halves a result's original text and keeps at least 800 characters of it, so every
  // pass shrinks something and the loop ends (a cut that re-adds the note must never grow it back).
  const CUT_NOTE = " …[cut to fit; ask for fewer markets or crops for the full list]";
  const kept = new Map<GroqMessage, string>();
  while (size(out) > target) {
    let big: GroqMessage | null = null;
    for (let idx = lastUser() + 1; idx < out.length; idx++) {
      const m = out[idx]!;
      const text = kept.get(m) ?? m.content ?? "";
      if (m.role === "tool" && Math.floor(text.length / 2) >= 800 && (!big || text.length > (kept.get(big) ?? big.content ?? "").length)) big = m;
    }
    if (!big) break;
    const text = kept.get(big) ?? big.content ?? "";
    const half = text.slice(0, Math.floor(text.length / 2));
    kept.set(big, half);
    big.content = half + CUT_NOTE;
  }
  return out;
}

function parseRetryAfterMs(headerVal: string | null): number {
  if (!headerVal) return DEFAULT_COOLDOWN_MS;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs > 0) {
    return Math.min(Math.ceil(secs * 1000), 120_000);
  }
  return DEFAULT_COOLDOWN_MS;
}

function cooldownKey(model: string, key: string): string {
  // Never store or expose raw keys; short suffix is enough for slot mapping.
  return `${model}:k_${key.length}_${key.slice(-4)}`;
}

export function resetGroqCooldownsForTest(): void {
  keyCooldowns.clear();
  tokenBudgets.clear();
  roundRobinCursor = 0;
}

export async function callGroqChat(params: {
  messages: GroqMessage[];
  tools?: GroqToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  /** gpt-oss reasoning depth; spoken turns use "low" to answer within about a second. */
  reasoningEffort?: "low" | "medium" | "high";
  /** Longest wait for a rate-limit window; a live call would rather hear "busy" than silence. */
  maxWaitMs?: number;
  signal?: AbortSignal;
}): Promise<GroqCompletionResult> {
  const cfg = getGroqRuntimeConfig();
  if (cfg.keys.length === 0) {
    return {
      ok: false,
      fallbackUsed: false,
      errorCode: "GROQ_UNCONFIGURED",
      errorDetail: "No GROQ_API_KEY configured on the server.",
    };
  }

  const startOffset = roundRobinCursor++ % cfg.keys.length;
  const rotatedKeys = cfg.keys.map((_, idx) => {
    const actualIdx = (startOffset + idx) % cfg.keys.length;
    return { key: cfg.keys[actualIdx]!, slot: actualIdx + 1 };
  });
  const maxTokens = params.maxTokens ?? 700;
  const messages = fitMessagesToBudget(params.messages, params.tools, maxTokens, tokenLimitFor(cfg.model));
  const need = estimateRequestTokens(messages, params.tools, maxTokens);
  const fits = (model: string, key: string, now: number) => projectedBudget(cooldownKey(model, key), now) >= need;
  // The preferred model first, unless none of its keys has room this minute and a fallback does.
  const modelsToTry = [cfg.model, ...cfg.fallbackModels]
    .map((model, priority) => ({ model, priority, room: rotatedKeys.some(k => fits(model, k.key, Date.now())) }))
    .sort((a, b) => Number(b.room) - Number(a.room) || a.priority - b.priority)
    .map(m => m.model);
  const anyRoom = modelsToTry.some(m => rotatedKeys.some(k => fits(m, k.key, Date.now())));

  let lastErrorCode: GroqCompletionResult["errorCode"] = "GROQ_UPSTREAM_ERROR";
  let lastErrorDetail = "Groq request failed";
  let waitedAfterBurst = false;

  for (let pass = 0; pass < 2; pass++) {
    let sawRateCooldown = false;
    let soonestRateWaitMs = Infinity;

    for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
      const model = modelsToTry[mIdx]!;
      const now = Date.now();
      const orderedKeys = rotatedKeys
        .map((item) => {
          const cd = keyCooldowns.get(cooldownKey(model, item.key));
          return { ...item, until: cd?.until ?? 0, reason: cd?.reason };
        })
        .sort((a, b) => (a.until <= now ? 0 : 1) - (b.until <= now ? 0 : 1) || a.until - b.until
          || projectedBudget(cooldownKey(model, b.key), now) - projectedBudget(cooldownKey(model, a.key), now));

      for (const entry of orderedKeys) {
        if (params.signal?.aborted) {
          return {
            ok: false,
            fallbackUsed: mIdx > 0,
            errorCode: "GROQ_UPSTREAM_ERROR",
            errorDetail: "Request cancelled",
          };
        }

        // First pass: skip a key that would refuse this request for size while another has room.
        if (pass === 0 && anyRoom && !fits(model, entry.key, Date.now())) continue;
        const waitMs = entry.until - Date.now();
        if (waitMs > 0 && entry.reason === "auth") {
          if (lastErrorCode === "GROQ_UPSTREAM_ERROR") {
            lastErrorCode = "GROQ_AUTH_FAILED";
            lastErrorDetail = "Groq key rejected.";
          }
          continue;
        }
        if (waitMs > 0 && waitMs <= Math.min(3000, params.maxWaitMs ?? 3000)) {
          await new Promise((r) => setTimeout(r, waitMs + 100));
        } else if (waitMs > 3000 && pass === 0) {
          if (entry.reason === "rate") {
            sawRateCooldown = true;
            if (waitMs < soonestRateWaitMs) soonestRateWaitMs = waitMs;
          }
          continue;
        }

        const body: Record<string, unknown> = {
          model,
          messages,
          temperature: params.temperature ?? 0.15,
          max_tokens: maxTokens,
        };
        if (params.reasoningEffort && model.startsWith("openai/gpt-oss")) body.reasoning_effort = params.reasoningEffort;
        if (params.tools && params.tools.length > 0) {
          body.tools = params.tools;
          body.tool_choice = "auto";
        }

        const timeoutCtrl = AbortSignal.timeout(25_000);
        const signal = params.signal ? AbortSignal.any([params.signal, timeoutCtrl]) : timeoutCtrl;

        try {
          const res = await fetch(GROQ_CHAT_URL, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${entry.key}`,
            },
            body: JSON.stringify(body),
            signal,
          });

          noteBudget(cooldownKey(model, entry.key), res.headers);
          if (res.ok) {
            keyCooldowns.delete(cooldownKey(model, entry.key));
            const data = (await res.json()) as {
              choices?: { message?: GroqMessage }[];
              usage?: { prompt_tokens?: number; completion_tokens?: number };
            };
            const msg = data.choices?.[0]?.message;
            if (!msg) {
              lastErrorCode = "GROQ_UPSTREAM_ERROR";
              lastErrorDetail = "Empty response from Groq";
              continue;
            }
            return {
              ok: true,
              message: msg,
              model,
              keySlot: entry.slot,
              fallbackUsed: model !== cfg.model || entry.slot > 1 || pass > 0,
              usage: { promptTokens: data.usage?.prompt_tokens ?? 0, completionTokens: data.usage?.completion_tokens ?? 0 },
            };
          }

          const errText = await res.text().catch(() => "");
          const ck = cooldownKey(model, entry.key);

          if (res.status === 429) {
            const cooldown = parseRetryAfterMs(res.headers.get("retry-after"));
            keyCooldowns.set(ck, { until: Date.now() + cooldown, reason: "rate" });
            lastErrorCode = "GROQ_RATE_LIMITED";
            lastErrorDetail = "Groq rate limit reached across configured keys.";
            sawRateCooldown = true;
            if (cooldown < soonestRateWaitMs) soonestRateWaitMs = cooldown;
            continue;
          }

          if (res.status === 401 || res.status === 403) {
            keyCooldowns.set(ck, { until: Date.now() + AUTH_COOLDOWN_MS, reason: "auth" });
            lastErrorCode = "GROQ_AUTH_FAILED";
            lastErrorDetail = "Groq key rejected.";
            continue;
          }

          if (res.status === 400 && errText.includes("tool_use_failed")) {
            lastErrorCode = "GROQ_UPSTREAM_ERROR";
            lastErrorDetail = "Model tool call formatting error.";
            break;
          }

          if (res.status === 404 || errText.includes("model_not_found")) {
            lastErrorCode = "GROQ_UPSTREAM_ERROR";
            lastErrorDetail = `Model ${model} unavailable.`;
            break;
          }

          if (res.status >= 500) {
            keyCooldowns.set(ck, { until: Date.now() + 15_000, reason: "upstream" });
            lastErrorCode = "GROQ_UPSTREAM_ERROR";
            lastErrorDetail = `Upstream Groq error (${res.status}).`;
            continue;
          }

          lastErrorCode = "GROQ_UPSTREAM_ERROR";
          lastErrorDetail = `Groq request error (${res.status}).`;
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Network error";
          lastErrorCode = "GROQ_UPSTREAM_ERROR";
          lastErrorDetail = msg.includes("abort") || msg.includes("timeout") ? "Groq request timed out." : "Could not reach Groq service.";
        }
      }
    }

    if (sawRateCooldown && lastErrorCode === "GROQ_UPSTREAM_ERROR") {
      lastErrorCode = "GROQ_RATE_LIMITED";
      lastErrorDetail = "Groq rate limit reached across configured keys.";
    }

    if (!waitedAfterBurst && (lastErrorCode === "GROQ_RATE_LIMITED" || sawRateCooldown) && !params.signal?.aborted) {
      waitedAfterBurst = true;
      const delay = process.env.VITEST ? 10 : Math.min(Math.max(4000, soonestRateWaitMs === Infinity ? 6000 : soonestRateWaitMs), 20_000); // someone typing would rather wait a little than be sent away
      if (params.maxWaitMs !== undefined && delay > params.maxWaitMs) break;
      await new Promise((r) => setTimeout(r, delay));
      continue;
    }
    break;
  }

  return {
    ok: false,
    fallbackUsed: true,
    errorCode: lastErrorCode,
    errorDetail: lastErrorDetail,
  };
}
