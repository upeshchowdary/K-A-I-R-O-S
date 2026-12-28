"use client";

import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { isMine } from "@/lib/mine/who";
import { catalog } from "@/lib/data";
import { lt, type CropStage } from "@/lib/demo/types";
import { formatMoney, formatShort, parseRupees } from "@/lib/format";
import { help } from "@/lib/i18n/inside-help";
import { useDemo } from "@/lib/store";
import { bookSeason, fieldOf, OWN } from "@/inside/land/own";
import { useSupply } from "@/inside/supply/store";
import { LEDGER_SEED } from "@/lib/demo/money";
import { readLand } from "@/inside/maps/land";
import { cleanAnswers, isPrivate, parseAnswer, shareable } from "@/lib/schemes/facts";
import { useMapControl, type MapCommandRequest } from "@/lib/maps/mapControlStore";
import { postAssistantTurn } from "@/lib/api/client";
import type { BaseStyleId, DrawToolMode, MapLayerId, SatelliteProviderId } from "@/lib/maps/types";
import { forgetBook } from "@/lib/farmbook/store";
import { sameDay, withNamedDay } from "./day";
import { useAssistantMemory } from "./memory";
import { ACTION_REGISTRY, buildRouteUrl, isAllowedRoute } from "./registry";
import { useAssistant, type AssistantChatMessage } from "./store";
import type {
  AssistantTurnRequest,
  AssistantTurnResponse,
  AssistantUiAction,
  ClientSnapshot,
  ConfirmationProposal,
} from "./types";
import { HISTORY_CONTENT_MAX } from "./types";

const say = help.ask.say;
const put = (text: string, v: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));
/** The calendar day in India. What a person writes down belongs to the day they write it. */
const todayIn = () => new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
const dayOf = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : todayIn());
/** What went wrong, said plainly. The words of the service itself speak of keys and models. */
const PLAIN: Record<string, string> = { GROQ_UNCONFIGURED: say.off, GROQ_RATE_LIMITED: say.busy, INVALID_JSON: say.invalid, INVALID_REQUEST: say.invalid };

let activeTurnController: AbortController | null = null;
let activeTurnBotMsgId: string | null = null;

export function cancelActiveAssistantTurn(): boolean {
  if (!activeTurnController) return false;
  activeTurnController.abort();
  activeTurnController = null;
  if (activeTurnBotMsgId) {
    useAssistant.getState().updateMessage(activeTurnBotMsgId, {
      text: say.stopped,
      state: "done",
      steps: [say.stoppedStep],
    });
    activeTurnBotMsgId = null;
  }
  useAssistant.getState().setBusy(false, null);
  return true;
}

const SEEDS = new Set(LEDGER_SEED.map((e) => e.id));
export function buildClientSnapshot(): ClientSnapshot {
  const st = useDemo.getState(), own = st.farmId === OWN.farmId, ledger = own ? st.ledger.filter((x) => !SEEDS.has(x.id)) : st.ledger;
  return {
    ...(own ? { own, shed: useSupply.getState().own.map((x) => ({ name: x.name, haveKg: x.haveG / 1000, needKg: x.needG / 1000 })) } : {}),
    ledgerCount: ledger.length,
    // on the farmer's own farm the fields marked on the map count too: their names, sizes and crops, never where they lie
    customFields: [...(st.farmId === OWN.farmId ? readLand().map((l) => fieldOf(l, todayIn())) : []), ...st.customFields].slice(0, 50).map((f) => ({
      id: f.id,
      name: lt(f.name, "en"),
      areaAcres: f.areaAcres,
      crop: f.crop ? lt(f.crop, "en") : null,
      stage: f.stage,
      seasonId: f.seasonId,
    })),
    localTasks: st.localTasks.map((t) => ({
      id: t.id,
      fieldId: t.fieldId,
      title: t.title,
      due: t.due,
      status: st.taskStatus[t.id] ?? "todo",
    })),
    taskStatus: st.taskStatus,
    observations: st.observations,
    localLedger: ledger.map((x) => ({
      id: x.id,
      seasonId: own ? bookSeason(x.seasonId) : x.seasonId,
      date: x.date,
      kind: x.kind,
      basis: x.basis,
      category: x.category,
      amount: x.amount,
      status: x.status,
      description: lt(x.description, "en"),
    })),
    // tax, job, pension and caste answers stay on the phone: only the fact that they were answered is sent
    schemeFacts: shareable(cleanAnswers(st.schemeFacts._known)),
    groupMember: st.groupMember,
    bookmarks: st.bookmarks,
    actionStates: Object.fromEntries(
      Object.entries(st.actions).map(([id, rec]) => [id, rec.state]),
    ),
    seasonNotes: st.seasonNotes,
    customScenariosCount: st.customScenarios.length,
    mapTelemetry: (() => {
      const mt = useMapControl.getState().telemetry;
      return {
        center: mt.center,
        zoom: mt.zoom,
        baseStyle: mt.baseStyle,
        activeLayers: mt.activeLayers,
        satelliteProvider: mt.satelliteProvider,
        selectedField: mt.selectedField
          ? {
              id: mt.selectedField.id,
              name: mt.selectedField.name,
              centroid: mt.selectedField.centroid,
              bbox: mt.selectedField.bbox,
              areaAcres: mt.selectedField.areaAcres,
              crop: mt.selectedField.crop,
            }
          : null,
      };
    })(),
  };
}

/** Choices that hold everywhere: they need no page to be open. */
const EVERYWHERE = new Set(["farmId", "seasonId", "locale", "fontSize", "motion", "quality"]);

export function executeUiActions(
  actions: AssistantUiAction[],
  router: AppRouterInstance,
  currentPathname: string,
  setLocale?: (l: "en" | "te" | "hi") => void,
): string[] {
  const executed: string[] = [];
  const assistant = useAssistant.getState();
  const demo = useDemo.getState();
  let activePath = currentPathname;

  for (const act of actions) {
    if (act.type === "navigate") {
      if (!isAllowedRoute(act.route)) continue;
      const targetUrl = buildRouteUrl(act.route, act.query);
      if (targetUrl !== activePath) {
        if (activePath === "/app/ask" && !targetUrl.startsWith("/app/ask")) {
          assistant.setDrawerOpen(true);
        }
        router.push(targetUrl);
        activePath = targetUrl;
      }
      executed.push(act.label);
      continue;
    }

    if (act.type === "set_ui_control") {
      if (typeof act.patch.farmId === "string" && !isMine() && catalog.FARMS.some((f) => f.id === act.patch.farmId)) {
        demo.set("farmId", act.patch.farmId);
        const firstSeason = catalog.SEASONS.find((s) => s.farmId === act.patch.farmId);
        if (firstSeason) demo.set("seasonId", firstSeason.id);
      }
      if (typeof act.patch.seasonId === "string" && catalog.SEASONS.some((s) => s.id === act.patch.seasonId)) {
        demo.set("seasonId", act.patch.seasonId);
      }
      if (
        setLocale &&
        typeof act.patch.locale === "string" &&
        (act.patch.locale === "en" || act.patch.locale === "te" || act.patch.locale === "hi")
      ) {
        setLocale(act.patch.locale);
      }
      if (act.patch.fontSize === "normal" || act.patch.fontSize === "large") {
        demo.set("fontSize", act.patch.fontSize);
      }
      if (act.patch.motion === "full" || act.patch.motion === "reduced" || act.patch.motion === "off") {
        demo.set("motion", act.patch.motion);
      }
      if (act.patch.quality === "auto" || act.patch.quality === "light" || act.patch.quality === "high") {
        demo.set("quality", act.patch.quality);
      }
      if (act.target === "entry_new") {
        demo.set("draftEntry", {
          kind: act.patch.kind === "sale" ? "sale" : "expense",
          category: typeof act.patch.category === "string" ? act.patch.category : "inputs",
          amount: act.patch.amount !== undefined && act.patch.amount !== null ? String(act.patch.amount) : undefined,
          vendor: typeof act.patch.vendor === "string" ? act.patch.vendor : undefined,
          date: dayOf(act.patch.date),
          note: typeof act.patch.note === "string" ? act.patch.note : undefined,
        });
      }
      if (act.target === "inputs_check") {
        demo.set("draftCheck", {
          productId: typeof act.patch.productId === "string" ? act.patch.productId : undefined,
          qtyKg: act.patch.qtyKg !== undefined && act.patch.qtyKg !== null ? String(act.patch.qtyKg) : undefined,
          quoteInr: act.patch.quoteInr !== undefined && act.patch.quoteInr !== null ? String(act.patch.quoteInr) : undefined,
        });
      }
      // a filter means nothing on another page: open the one it belongs to, or the reply would claim what nobody sees
      const home = ACTION_REGISTRY.find((r) => r.target === act.target)?.route;
      if (home && !home.includes("[") && activePath.split("?")[0] !== home && Object.keys(act.patch).some((k) => !EVERYWHERE.has(k))) {
        if (activePath === "/app/ask") assistant.setDrawerOpen(true);
        router.push(home);
        activePath = home;
      }
      assistant.setPageControl(act.target, act.patch);
      executed.push(act.label);
      continue;
    }

    if (act.type === "map_command") {
      if (!activePath.startsWith("/app/maps")) {
        if (activePath === "/app/ask") {
          assistant.setDrawerOpen(true);
        }
        router.push("/app/maps?mode=live");
        activePath = "/app/maps?mode=live";
      }
      const cmd: Omit<MapCommandRequest, "id"> = {
        searchQuery: act.command.searchQuery,
        focusCoords: act.command.focusCoords,
        focusFieldQuery: act.command.focusFieldQuery,
        baseStyle: act.command.baseStyle as BaseStyleId | undefined,
        enableLayers: act.command.enableLayers as MapLayerId[] | undefined,
        disableLayers: act.command.disableLayers as MapLayerId[] | undefined,
        resetLayers: act.command.resetLayers,
        layerOpacity: act.command.layerOpacity
          ? { layer: act.command.layerOpacity.layer as MapLayerId, opacity: act.command.layerOpacity.opacity }
          : undefined,
        satelliteProvider: act.command.satelliteProvider as SatelliteProviderId | undefined,
        satelliteDate: act.command.satelliteDate,
        compareDates: act.command.compareDates,
        threeD: act.command.threeD,
        triggerLocate: act.command.triggerLocate,
        drawMode: act.command.drawMode as DrawToolMode | undefined,
        fitSavedFields: act.command.fitSavedFields,
      };
      useMapControl.getState().enqueueCommand(cmd);
      executed.push(act.label);
    }
  }
  return executed;
}

const VALID_STAGES = new Set<CropStage>([
  "fallow",
  "nursery",
  "transplanting",
  "tillering",
  "panicle",
  "flowering",
  "grain-fill",
  "mature",
  "harvested",
  "sown",
]);

const COSTS = new Set(["inputs", "labour", "irrigation", "transport", "interest", "harvest", "other", "sale"]);
/** The kind of cost an entry is saved under. The slip shows the same one, so what is agreed is what is written. */
export function categoryOf(kind: "sale" | "expense", raw: unknown): string {
  const c = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return COSTS.has(c) ? c : kind === "sale" ? "sale" : /fuel|diesel|pump/.test(c) ? "irrigation" : "other";
}

export function executeConfirmedProposal(proposal: ConfirmationProposal): { ok: boolean; message: string } {
  const demo = useDemo.getState();
  const p = proposal.payload;

  switch (proposal.operation) {
    case "add_ledger_entry": {
      const amountNum = Number(p.amountRupees ?? p.amount);
      const paise = parseRupees(String(Number.isFinite(amountNum) ? amountNum : ""));
      if (!paise || paise <= 0) {
        return { ok: false, message: say.amount };
      }
      const desc = String(p.description ?? p.note ?? "Assistant entry").trim().slice(0, 140);
      const kind = p.kind === "sale" ? "sale" : "expense";
      const category = categoryOf(kind, p.category);
      const date = dayOf(p.date);
      demo.addLedger({
        id: `led-ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        seasonId: demo.seasonId || "ssn-rabi-2026",
        date,
        kind,
        basis: "actual",
        category,
        amount: paise,
        proof: "reported",
        status: "posted",
        description: { en: desc },
        counterparty: typeof p.vendor === "string" && p.vendor.trim() ? { en: p.vendor.trim().slice(0, 80) } : undefined,
      });
      return { ok: true, message: put(say.wrote[kind], { amount: formatMoney(paise), what: desc, day: formatShort(date) }) };
    }
    case "reverse_ledger_entry": {
      const entryId = String(p.entryId ?? "").trim();
      if (!entryId) return { ok: false, message: say.noEntry };
      const today = todayIn();
      const entry = demo.ledger.find((x) => x.id === entryId);
      const res = demo.reverseLedger(entryId, today);
      if (!res.ok) {
        return { ok: false, message: res.reason === "not-found" ? say.noEntry : say.noReverse };
      }
      return { ok: true, message: put(say.reversed, { what: entry ? lt(entry.description, "en") : "", day: formatShort(today) }) };
    }
    case "add_farm_task": {
      const title = String(p.title ?? "").trim().slice(0, 120);
      const fieldId = typeof p.fieldId === "string" && p.fieldId ? p.fieldId : "fld-canal";
      const due = dayOf(p.due);
      if (!title) return { ok: false, message: say.noTitle };
      demo.set("localTasks", [...demo.localTasks, { id: `ltask-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, fieldId, title, due }]);
      return { ok: true, message: put(say.job, { title, day: formatShort(due) }) };
    }
    case "complete_farm_task": {
      const taskId = String(p.taskId ?? "").trim();
      const status = p.status === "todo" ? "todo" : "done";
      if (!taskId) return { ok: false, message: say.noJob };
      demo.setTask(taskId, status);
      return { ok: true, message: status === "done" ? say.jobDone : say.jobTodo };
    }
    case "add_observation": {
      const fieldId = typeof p.fieldId === "string" && p.fieldId ? p.fieldId : "fld-east";
      const type = String(p.type ?? "Other").slice(0, 60);
      const value = String(p.value ?? "").trim().slice(0, 40);
      const unit = String(p.unit ?? "").slice(0, 12);
      const date = dayOf(p.date);
      if (!value) return { ok: false, message: say.noReading };
      demo.set("observations", [
        ...demo.observations,
        {
          id: `lobs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          fieldId,
          date,
          type,
          value,
          unit,
          note: typeof p.note === "string" ? p.note.slice(0, 280) : undefined,
        },
      ]);
      return { ok: true, message: put(say.noted, { what: type, value: `${value} ${unit}`.trim() }) };
    }
    case "create_field_draft": {
      const name = String(p.name ?? "").trim().slice(0, 80);
      const areaAcres = Number(p.areaAcres);
      if (!name || !Number.isFinite(areaAcres) || areaAcres <= 0) {
        return { ok: false, message: say.noField };
      }
      const rawStage = typeof p.stage === "string" ? p.stage.trim().toLowerCase() : "sown";
      const stage: CropStage = VALID_STAGES.has(rawStage as CropStage) ? (rawStage as CropStage) : "sown";
      const cropText = typeof p.crop === "string" && p.crop.trim() ? p.crop.trim().slice(0, 60) : null;
      const irrigation = typeof p.irrigation === "string" && p.irrigation.trim() ? p.irrigation.trim().slice(0, 60) : "Canal";
      const soilType = typeof p.soilType === "string" && p.soilType.trim() ? p.soilType.trim().slice(0, 60) : "Alluvial clay loam";
      const seasonId = typeof p.seasonId === "string" && p.seasonId.trim() ? p.seasonId.trim() : demo.seasonId || "ssn-rabi-2026";
      const id = `fld-ai-${Date.now().toString(36)}`;
      const varietyText = typeof p.variety === "string" && p.variety.trim() ? p.variety.trim().slice(0, 60) : null;
      demo.addField({
        id,
        farmId: demo.farmId || "farm-kothapalli",
        name: { en: name },
        areaAcres: Math.round(areaAcres * 100) / 100,
        recordedAreaUnit: "acre",
        crop: cropText ? { en: cropText } : null,
        variety: varietyText ? { en: varietyText } : null,
        stage,
        seasonId,
        irrigation: { en: irrigation },
        soilType: { en: soilType },
        quality: "fair",
        geometryVersion: 1,
        geometryUpdated: todayIn(),
      });
      return { ok: true, message: put(say.field, { name, n: Math.round(areaAcres * 100) / 100 }) };
    }
    case "set_group_intent": {
      const groupId = String(p.groupId ?? "").trim();
      const joined = p.joined !== false;
      const qty = Math.max(0, Number(p.qty ?? 0));
      if (!groupId || !catalog.GROUPS.some((g) => g.id === groupId)) {
        return { ok: false, message: say.noGroup };
      }
      demo.setGroupMember(groupId, joined, qty);
      return { ok: true, message: joined ? say.group : say.left };
    }
    case "update_scheme_fact": {
      const answer = parseAnswer(String(p.factKey ?? "").trim(), p.value);
      if (!answer) return { ok: false, message: say.badAnswer };
      if (isPrivate(answer.key)) return { ok: false, message: say.private };
      demo.set("schemeFacts", { ...demo.schemeFacts, _known: { ...cleanAnswers(demo.schemeFacts._known), [answer.key]: answer.value } as Record<string, string | boolean> });
      return { ok: true, message: say.fact };
    }
    case "reset_demo_data": {
      void forgetBook();
      demo.reset();
      return { ok: true, message: say.reset };
    }
  }
}

/** The last 12 settled messages as the route expects them, each clipped to what the route accepts. */
export function historyForRequest(messages: AssistantChatMessage[]): AssistantTurnRequest["history"] {
  return messages
    .filter((m) => !m.ephemeral && m.state !== "pending" && m.text)
    .slice(-12)
    .map((m) => ({
      role: (m.who === "you" ? "user" : "assistant") as "user" | "assistant",
      content: m.text.slice(0, HISTORY_CONTENT_MAX),
      meta: summarizeHistoryMeta(m),
    }));
}

function summarizeHistoryMeta(m: AssistantChatMessage): string | undefined {
  if (m.who !== "kairos") return undefined;
  const parts: string[] = [];
  if (m.steps?.length) parts.push(`Steps: ${m.steps.slice(0, 5).join("; ")}`);
  const proposals = m.confirmations?.length ? m.confirmations : m.confirmation ? [m.confirmation] : [];
  if (proposals.length) {
    const statuses = proposals.map((p) => {
      const st = m.confirmationStatuses?.[p.id] ?? m.confirmationStatus ?? "pending";
      return `${p.operation}:${st}`;
    });
    parts.push(`Proposals: ${statuses.join(", ")}`);
  }
  return parts.length ? parts.join(" | ").slice(0, 500) : undefined;
}

export async function runAssistantTurn(params: {
  message: string;
  currentRoute: string;
  locale: "en" | "te" | "hi";
  router: AppRouterInstance;
  setLocale: (l: "en" | "te" | "hi") => void;
  attachment?: { kind: "photo" | "document"; name: string; previewUrl?: string };
  voice?: boolean;
}): Promise<AssistantTurnResponse | undefined> {
  const store = useAssistant.getState();
  const query = params.message.trim().slice(0, 2000);
  if (!query || store.busy) return;

  const userMsgId = `u-${Date.now().toString(36)}`;
  const botMsgId = `k-${Date.now().toString(36)}`;

  store.addMessage({
    id: userMsgId,
    who: "you",
    text: query,
    createdAt: new Date().toISOString(),
    attachmentName: params.attachment?.name,
    attachmentUrl: params.attachment?.previewUrl,
  });
  store.pushRecentQuery(query);
  store.setBusy(true, help.ask.working);
  store.addMessage({
    id: botMsgId,
    who: "kairos",
    text: "",
    createdAt: new Date().toISOString(),
    state: "pending",
    steps: [help.ask.working],
  });

  const controller = new AbortController();
  activeTurnController = controller;
  activeTurnBotMsgId = botMsgId;

  const demo = useDemo.getState();
  const memState = useAssistantMemory.getState();
  const history = historyForRequest(
    useAssistant.getState().messages.filter((m) => m.id !== botMsgId && m.id !== userMsgId),
  );

  const body: AssistantTurnRequest = {
    message: query,
    voice: params.voice || undefined,
    history,
    context: {
      ...store.context,
      currentRoute: params.currentRoute,
      locale: params.locale,
      farmId: demo.farmId,
      seasonId: demo.seasonId,
    },
    snapshot: buildClientSnapshot(),
    memory: {
      facts: memState.facts.slice(0, 30).map((f) => ({
        key: f.key,
        category: f.category,
        text: f.text,
      })),
      episodes: memState.episodes.slice(0, 8).map((e) => ({
        summary: e.summary,
        createdAt: e.createdAt,
      })),
    },
    attachment: params.attachment ? { kind: params.attachment.kind, name: params.attachment.name } : undefined,
  };

  try {
    const data = await postAssistantTurn<AssistantTurnResponse>(body, controller.signal);
    if (controller.signal.aborted) return;

    if (data.contextPatch) {
      useAssistant.getState().patchContext(data.contextPatch);
    }

    const appliedMemory =
      data.ok && data.memoryMutations?.length
        ? useAssistantMemory.getState().applyMutations(data.memoryMutations)
        : [];

    const executedSteps =
      data.ok && data.uiActions?.length
        ? executeUiActions(data.uiActions, params.router, params.currentRoute, params.setLocale)
        : [];

    const mergedSteps = [...new Set([...(data.steps ?? []), ...executedSteps])];
    const written = data.confirmations?.length ? data.confirmations : data.confirmation ? [data.confirmation] : [];
    const proposals = written.map((p) => withNamedDay(p, query, todayIn()));
    const reply = written.reduce((text, p, i) => sameDay(text, p, proposals[i]!), data.reply ?? "");
    const confirmationStatuses = proposals.length
      ? Object.fromEntries(proposals.map((p) => [p.id, "pending" as const]))
      : undefined;

    if (data.ok && mergedSteps.length >= 2) {
      useAssistantMemory.getState().addEpisode(
        `${query.slice(0, 110)} -> ${mergedSteps.slice(0, 3).join(", ")}`,
        mergedSteps,
        data.contextPatch?.currentRoute ?? params.currentRoute,
      );
    }

    // a cry for help is not a question to offer again
    if (data.emergency) useAssistant.setState({ recentQueries: useAssistant.getState().recentQueries.filter((q) => q !== query) });
    useAssistant.getState().updateMessage(botMsgId, {
      // an error is said plainly; an answer, and everything its safety checks put into it, stays word for word
      text: data.ok || params.voice || params.locale !== "en" || data.language === "te" ? reply : data.cards?.length || proposals.length ? say.partly : PLAIN[data.errorCode ?? ""] ?? say.failed,
      state: data.ok ? "done" : "error",
      steps: mergedSteps,
      plan: data.plan,
      actions: data.uiActions,
      cards: data.cards,
      confirmation: proposals[0] ?? null,
      confirmationStatus: proposals[0] ? "pending" : undefined,
      confirmations: proposals,
      confirmationStatuses,
      memoryMutations: appliedMemory,
      emergency: data.emergency,
    });
    return data;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return;
    }
    useAssistant.getState().updateMessage(botMsgId, {
      text: params.voice && params.locale === "te"
        ? "అసిస్టెంట్ ఇప్పుడు అందట్లేదండి. ఏదీ మారలేదు. ఇంకోసారి అడగండి."
        : say.offline,
      state: "error",
      steps: [say.failedStep],
    });
  } finally {
    if (activeTurnController === controller) {
      activeTurnController = null;
      activeTurnBotMsgId = null;
    }
    // a question asked right after this one was stopped is still being answered: leave its state alone
    if (!activeTurnController) useAssistant.getState().setBusy(false, null);
  }
}
