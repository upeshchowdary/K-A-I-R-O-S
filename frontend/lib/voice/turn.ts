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
import { voiceCrop } from "./market";
import { voiceSession } from "./session";

type Locale = "en" | "te" | "hi";
export type VoiceTurn = {
  text: string;
  locale: Locale;
  router: AppRouterInstance;
  setLocale: (l: Locale) => void;
  /** Spoken as soon as it is known: a filler while the assistant works, a price after the page opens. */
  onFollowUp?: (reply: string) => void;
};

export const fillerLine = (locale: Locale) => locale === "te" ? "ఒక్క నిమిషం అండి, చూస్తున్నా." : "Give me a sec, checking.";

/** Returns the reply still to speak; undefined when it was already said through onFollowUp or there is nothing to say. */
export async function runVoiceTurn({ text: query, locale, router, setLocale, onFollowUp }: VoiceTurn): Promise<string | undefined> {
  if (useAssistant.getState().busy) return;
  const before = window.location.pathname + window.location.search;
  const pathname = window.location.pathname;
  const previous = voiceSession.context(before);
  const signal = voiceSession.beginReport();
  const voiceRequest = { text: query, locale, currentRoute: pathname, prior: previous?.period, priorCrop: previous?.crop, pending: voiceSession.question(before) };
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
    // The full assistant takes a second or more: say so out loud instead of going silent.
    onFollowUp?.(fillerLine(locale));
    await runAssistantTurn({ message: query, currentRoute: pathname, locale, router, setLocale, voice: true });
    const last = useAssistant.getState().messages.at(-1);
    return last?.who === "kairos" && last.state !== "pending" && last.text ? last.text : undefined;
  }
  if (typeof result.reply !== "string") throw new Error("Invalid voice response");
  const actions = uiActionSchema.array().max(2).safeParse(result.uiActions ?? []);
  if (!actions.success) throw new Error("Invalid voice action");
  let text = result.reply as string;
  let expected = before;
  const period = result.period === "today" || result.period === "yesterday" || result.period === "latest" ? result.period : undefined;
  const crop = typeof result.crop === "string" ? voiceCrop(result.crop) : undefined;
  const { addMessage } = useAssistant.getState();
  const push = (who: "you" | "kairos", content: string) => addMessage({
    id: crypto.randomUUID(), who, text: content, ephemeral: true, createdAt: new Date().toISOString(),
  });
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
