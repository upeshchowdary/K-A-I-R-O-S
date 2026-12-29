/**
 * One spoken turn, shared by the call and the Ask page. Quick read-only commands (open a
 * page, a reported price) run on the local fast path; everything else goes to the full
 * assistant in voice mode, exactly as if the text had been typed, so its writes still
 * wait for an on-screen tap.
 */
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { voiceCommand } from "@/lib/api/client";
import { executeUiActions, runAssistantTurn } from "@/lib/assistant/executor";
import { buildRouteUrl, isAllowedRoute } from "@/lib/assistant/registry";
import { useAssistant } from "@/lib/assistant/store";
import { uiActionSchema } from "@/lib/assistant/types";
import { apDistrictNames } from "@/lib/market-report";
import type { AssistantUiAction } from "@/lib/assistant/types";
import { fillerLine } from "./lines";
import { voiceCrop } from "./market";
import { voiceSession } from "./session";

/** What a quick turn did, kept in the chat history so the assistant can follow up on it. */
export function describeActions(actions: readonly AssistantUiAction[]): string[] {
  return actions.flatMap(a => a.type === "navigate"
    ? [`Opened ${a.route}${a.query && Object.keys(a.query).length ? `?${new URLSearchParams(a.query as Record<string, string>)}` : ""}`]
    : a.type === "set_ui_control" ? [`Set ${a.target}: ${Object.entries(a.patch ?? {}).filter(([, v]) => v !== "all" && v !== false).map(([k, v]) => `${k}=${String(v)}`).join(", ")}`]
    : []);
}

type Locale = "en" | "te" | "hi";
export type VoiceTurn = {
  text: string;
  locale: Locale;
  router: AppRouterInstance;
  setLocale: (l: Locale) => void;
  /** Spoken as soon as it is known: a filler while the assistant works, a price after the page opens. */
  onFollowUp?: (reply: string) => void;
};

export { fillerLine };

/** Returns the reply still to speak; undefined when it was already said through onFollowUp or there is nothing to say. */
export async function runVoiceTurn({ text: query, locale, router, setLocale, onFollowUp }: VoiceTurn): Promise<string | undefined> {
  if (useAssistant.getState().busy) return;
  const before = window.location.pathname + window.location.search;
  const pathname = window.location.pathname;
  const previous = voiceSession.context(before);
  const signal = voiceSession.beginReport();
  const last = voiceSession.lastMarket();
  const voiceRequest = { text: query, locale, currentRoute: pathname, prior: previous?.period, priorCrop: previous?.crop, pending: voiceSession.question(before), last };
  const request = (planOnly: boolean) => voiceCommand({ ...voiceRequest, planOnly }, signal);
  // The price lookup starts with the plan: it is read-only and usually answered from memory.
  const report = request(false).then(r => r.ok ? r.json() : Promise.reject(new Error("Market report failed")));
  report.catch(() => {});
  const response = await request(true);
  if (!response.ok) throw new Error("Voice command failed");
  const result = await response.json();
  if (signal.aborted) return;
  if (result.handoff === true) {
    voiceSession.clarify(before, undefined);
    // Only if the assistant is slow: a quick answer should not wait behind "one moment".
    const filler = setTimeout(() => { if (!signal.aborted) onFollowUp?.(fillerLine(locale)); }, 900);
    const data = await runAssistantTurn({ message: query, currentRoute: pathname, locale, router, setLocale, voice: true })
      .finally(() => clearTimeout(filler));
    if (signal.aborted) return;
    // A price the assistant looked up can be followed up locally ("and yesterday?").
    const district = data?.contextPatch?.lastDistrict;
    const crop = data?.contextPatch?.lastCrop ? voiceCrop(data.contextPatch.lastCrop) : undefined;
    voiceSession.setLastMarket(data?.meta?.tools?.includes("reported_market_prices") && district && apDistrictNames.includes(district)
      ? { district, period: "latest", ...(crop ? { crop } : {}) } : undefined);
    const reply = useAssistant.getState().messages.at(-1);
    return reply?.who === "kairos" && reply.state !== "pending" && reply.text ? reply.text : undefined;
  }
  if (typeof result.reply !== "string") throw new Error("Invalid voice response");
  const actions = uiActionSchema.array().max(2).safeParse(result.uiActions ?? []);
  if (!actions.success) throw new Error("Invalid voice action");
  let text = result.reply as string;
  let expected = before;
  const period = result.period === "today" || result.period === "yesterday" || result.period === "latest" ? result.period : undefined;
  const crop = typeof result.crop === "string" ? voiceCrop(result.crop) : undefined;
  const { addMessage } = useAssistant.getState();
  // Real history, not ephemeral: the next turn (and the assistant) must know what was said and done.
  const did = describeActions(actions.data);
  const push = (who: "you" | "kairos", content: string) => addMessage({
    id: crypto.randomUUID(), who, text: content, createdAt: new Date().toISOString(),
    ...(who === "kairos" && did.length ? { steps: did, actions: actions.data } : {}),
    ...(who === "kairos" && result.emergency === true ? { emergency: true, state: "done" as const } : {}),
  });
  const district = typeof result.district === "string" ? result.district : undefined;
  voiceSession.setLastMarket(period && district ? { district, period, ...(crop ? { crop } : {}) } : undefined);
  if (period && district) useAssistant.getState().patchContext({ lastDistrict: district, lastCrop: crop, lastOperation: "Spoken price lookup" });
  const clarification = result.clarification;
  const requestedPeriod = clarification?.period;
  voiceSession.clarify(before, requestedPeriod === "today" || requestedPeriod === "yesterday" || requestedPeriod === "latest"
    ? { period: requestedPeriod, crop: typeof clarification.crop === "string" ? voiceCrop(clarification.crop) : undefined }
    : undefined);
  push("you", query);
  // Speak first, then change the page: the reply's audio is prepared while the page renders.
  let spoken = false;
  const sayNow = (line: string) => { push("kairos", line); if (onFollowUp) { onFollowUp(line); spoken = true; } };
  let quick: { reply?: unknown } | null | undefined;
  if (period) {
    // Then say the price itself, not "checking".
    quick = await Promise.race([report.catch(() => null), new Promise(done => setTimeout(done, 500, undefined))]) as typeof quick;
    if (signal.aborted) return;
  }
  const quickReply = quick && typeof quick.reply === "string" ? quick.reply : undefined;
  if (result.back === true) {
    const target = voiceSession.back(before);
    if (!(target && isAllowedRoute(target.split("?")[0] ?? ""))) text = locale === "te" ? "వెనక్కి తీసుకెళ్లడానికి ఇటీవల ఏమీ ఓపెన్ చేయలేదండి." : "There's nothing I opened recently to go back from.";
    sayNow(text);
    if (target && isAllowedRoute(target.split("?")[0] ?? "")) router.push(target);
    return spoken ? undefined : text;
  }
  sayNow(quickReply ?? text);
  if (actions.data.length) {
    const next = actions.data.find(a => a.type === "navigate");
    if (next?.type === "navigate" && isAllowedRoute(next.route)) {
      expected = buildRouteUrl(next.route, next.query);
      voiceSession.apply(before, expected, period ? { period, crop } : undefined);
    }
    executeUiActions(actions.data, router, pathname, setLocale);
  }
  if (period && !quickReply) {
    void report.then(full => {
      const here = window.location.pathname + window.location.search;
      if (signal.aborted || (here !== before && here !== expected) || typeof full?.reply !== "string") return;
      push("kairos", full.reply);
      onFollowUp?.(full.reply);
    }).catch(() => {
      if (signal.aborted) return;
      const message = locale === "te" ? "మార్కెట్ రిపోర్ట్ తెరవలేకపోయానండి. ఏ రేటూ ఊహించి చెప్పను." : "I couldn't load the price report, so I won't guess a price.";
      push("kairos", message);
      onFollowUp?.(message);
    });
  }
  return spoken ? undefined : quickReply ?? text;
}
