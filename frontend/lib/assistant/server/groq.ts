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
}

type CooldownReason = "rate" | "auth" | "upstream";

/** Per-(model, key) cooldown state so exhausted keys are skipped automatically. */
const keyCooldowns = new Map<string, { until: number; reason: CooldownReason }>();
let roundRobinCursor = 0;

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
  roundRobinCursor = 0;
}

export async function callGroqChat(params: {
  messages: GroqMessage[];
  tools?: GroqToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  /** gpt-oss reasoning depth; spoken turns use "low" to answer within about a second. */
  reasoningEffort?: "low" | "medium" | "high";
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

  const modelsToTry = [cfg.model, ...cfg.fallbackModels];
  const startOffset = roundRobinCursor++ % cfg.keys.length;
  const rotatedKeys = cfg.keys.map((_, idx) => {
    const actualIdx = (startOffset + idx) % cfg.keys.length;
    return { key: cfg.keys[actualIdx]!, slot: actualIdx + 1 };
  });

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
        .sort((a, b) => (a.until <= now ? 0 : 1) - (b.until <= now ? 0 : 1) || a.until - b.until);

      for (const entry of orderedKeys) {
        if (params.signal?.aborted) {
          return {
            ok: false,
            fallbackUsed: mIdx > 0,
            errorCode: "GROQ_UPSTREAM_ERROR",
            errorDetail: "Request cancelled",
          };
        }

        const waitMs = entry.until - Date.now();
        if (waitMs > 0 && entry.reason === "auth") {
          if (lastErrorCode === "GROQ_UPSTREAM_ERROR") {
            lastErrorCode = "GROQ_AUTH_FAILED";
            lastErrorDetail = "Groq key rejected.";
          }
          continue;
        }
        if (waitMs > 0 && waitMs <= 3000) {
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
          messages: params.messages,
          temperature: params.temperature ?? 0.15,
          max_tokens: params.maxTokens ?? 700,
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

          if (res.ok) {
            keyCooldowns.delete(cooldownKey(model, entry.key));
            const data = (await res.json()) as {
              choices?: { message?: GroqMessage }[];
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
              fallbackUsed: mIdx > 0 || entry.slot > 1 || pass > 0,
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
      const delay = process.env.VITEST ? 10 : Math.min(Math.max(4000, soonestRateWaitMs === Infinity ? 6000 : soonestRateWaitMs), 8000);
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
