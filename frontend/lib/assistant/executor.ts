"use client";

import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { catalog } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { DEMO_NOW, parseRupees } from "@/lib/format";
import { useDemo } from "@/lib/store";
import { useMapControl, type MapCommandRequest } from "@/lib/maps/mapControlStore";
import { postAssistantTurn } from "@/lib/api/client";
import type { BaseStyleId, DrawToolMode, MapLayerId, SatelliteProviderId } from "@/lib/maps/types";
import { buildRouteUrl, isAllowedRoute } from "./registry";
import { useAssistant } from "./store";
import type {
  AssistantTurnRequest,
  AssistantTurnResponse,
  AssistantUiAction,
  ClientSnapshot,
  ConfirmationProposal,
} from "./types";

export function buildClientSnapshot(): ClientSnapshot {
  const st = useDemo.getState();
  const knownFacts = (st.schemeFacts._known ?? {}) as Record<string, string | boolean>;
  return {
    ledgerCount: st.ledger.length,
    customFields: st.customFields.map((f) => ({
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
    localLedger: st.ledger.map((x) => ({
      id: x.id,
      seasonId: x.seasonId,
      date: x.date,
      kind: x.kind,
      basis: x.basis,
      category: x.category,
      amount: x.amount,
      status: x.status,
      description: lt(x.description, "en"),
    })),
    schemeFacts: knownFacts,
    groupMember: st.groupMember,
    bookmarks: st.bookmarks,
    actionStates: Object.fromEntries(
      Object.entries(st.actions).map(([id, rec]) => [id, rec.state]),
    ),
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

export function executeUiActions(
  actions: AssistantUiAction[],
  router: AppRouterInstance,
  currentPathname: string,
  setLocale?: (l: "en" | "te" | "hi") => void,
): string[] {
  const executed: string[] = [];
  const assistant = useAssistant.getState();
  const demo = useDemo.getState();

  for (const act of actions) {
    if (act.type === "navigate") {
      if (!isAllowedRoute(act.route)) continue;
      const targetUrl = buildRouteUrl(act.route, act.query);
      if (targetUrl !== currentPathname) {
        router.push(targetUrl);
      }
      executed.push(act.label);
      continue;
    }

    if (act.type === "set_ui_control") {
      // Handle global store controls directly so they work regardless of which page is mounted
      if (typeof act.patch.farmId === "string" && catalog.FARMS.some((f) => f.id === act.patch.farmId)) {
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
      if (act.target === "entry_new") {
        demo.set("draftEntry", {
          kind: act.patch.kind === "sale" ? "sale" : "expense",
          category: typeof act.patch.category === "string" ? act.patch.category : "inputs",
          amount: act.patch.amount !== undefined && act.patch.amount !== null ? String(act.patch.amount) : undefined,
          vendor: typeof act.patch.vendor === "string" ? act.patch.vendor : undefined,
          date: typeof act.patch.date === "string" ? act.patch.date : DEMO_NOW.toISOString().slice(0, 10),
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
      assistant.setPageControl(act.target, act.patch);
      executed.push(act.label);
      continue;
    }

    if (act.type === "map_command") {
      if (!currentPathname.startsWith("/app/maps")) {
        router.push("/app/maps?mode=live");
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

export function executeConfirmedProposal(proposal: ConfirmationProposal): { ok: boolean; message: string } {
  const demo = useDemo.getState();
  const p = proposal.payload;

  switch (proposal.operation) {
    case "add_ledger_entry": {
      const amountNum = Number(p.amountRupees ?? p.amount);
      const paise = parseRupees(String(Number.isFinite(amountNum) ? amountNum : ""));
      if (!paise || paise <= 0) {
        return { ok: false, message: "Invalid amount — nothing was posted to the ledger." };
      }
      const desc = String(p.description ?? p.note ?? "Assistant entry").trim().slice(0, 140);
      const kind = p.kind === "sale" ? "sale" : "expense";
      const rawCat = typeof p.category === "string" ? p.category.trim().toLowerCase() : "";
      const validCats = new Set(["inputs", "labour", "irrigation", "transport", "interest", "harvest", "other", "sale"]);
      const category = validCats.has(rawCat)
        ? rawCat
        : kind === "sale"
          ? "sale"
          : rawCat.includes("fuel") || rawCat.includes("diesel") || rawCat.includes("pump")
            ? "irrigation"
            : "other";
      const date = typeof p.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : DEMO_NOW.toISOString().slice(0, 10);
      demo.addLedger({
        id: `led-ai-${Date.now().toString(36)}`,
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
      return { ok: true, message: `Posted ${kind} of ₹${(paise / 100).toFixed(2)} ("${desc}") to your demo ledger.` };
    }
    case "add_farm_task": {
      const title = String(p.title ?? "").trim().slice(0, 120);
      const fieldId = typeof p.fieldId === "string" && p.fieldId ? p.fieldId : "fld-canal";
      const due = typeof p.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.due) ? p.due : DEMO_NOW.toISOString().slice(0, 10);
      if (!title) return { ok: false, message: "Task title is required." };
      demo.set("localTasks", [...demo.localTasks, { id: `ltask-${Date.now().toString(36)}`, fieldId, title, due }]);
      return { ok: true, message: `Added task "${title}" due ${due}.` };
    }
    case "complete_farm_task": {
      const taskId = String(p.taskId ?? "").trim();
      const status = p.status === "todo" ? "todo" : "done";
      if (!taskId) return { ok: false, message: "Task ID is missing." };
      demo.setTask(taskId, status);
      return { ok: true, message: `Updated task ${taskId} to ${status}.` };
    }
    case "add_observation": {
      const fieldId = typeof p.fieldId === "string" && p.fieldId ? p.fieldId : "fld-east";
      const type = String(p.type ?? "Other").slice(0, 60);
      const value = String(p.value ?? "").trim().slice(0, 40);
      const unit = String(p.unit ?? "").slice(0, 12);
      const date = typeof p.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : DEMO_NOW.toISOString().slice(0, 10);
      if (!value) return { ok: false, message: "Observation value is required." };
      demo.set("observations", [
        ...demo.observations,
        {
          id: `lobs-${Date.now().toString(36)}`,
          fieldId,
          date,
          type,
          value,
          unit,
          note: typeof p.note === "string" ? p.note.slice(0, 280) : undefined,
        },
      ]);
      return { ok: true, message: `Recorded observation (${type}: ${value} ${unit}) on ${fieldId}.` };
    }
    case "set_group_intent": {
      const groupId = String(p.groupId ?? "").trim();
      const joined = p.joined !== false;
      const qty = Math.max(0, Number(p.qty ?? 0));
      if (!groupId || !catalog.GROUPS.some((g) => g.id === groupId)) {
        return { ok: false, message: "Unknown buying group." };
      }
      demo.setGroupMember(groupId, joined, qty);
      return { ok: true, message: joined ? `Updated group buying intent (${groupId}: ${qty}).` : `Withdrew intent from ${groupId}.` };
    }
    case "update_scheme_fact": {
      const key = String(p.factKey ?? "").trim();
      if (!key) return { ok: false, message: "Missing fact key." };
      const prev = (demo.schemeFacts._known ?? {}) as Record<string, string | boolean>;
      const val = typeof p.value === "boolean" ? p.value : p.value === "true" ? true : p.value === "false" ? false : String(p.value ?? "");
      demo.set("schemeFacts", { ...demo.schemeFacts, _known: { ...prev, [key]: val } });
      return { ok: true, message: `Updated scheme fact "${key}" to ${String(val)}.` };
    }
    case "reset_demo_data": {
      demo.reset();
      return { ok: true, message: "Demo workspace reset to initial sample data." };
    }
  }
}

export async function runAssistantTurn(params: {
  message: string;
  currentRoute: string;
  locale: "en" | "te" | "hi";
  router: AppRouterInstance;
  setLocale: (l: "en" | "te" | "hi") => void;
  attachment?: { kind: "photo" | "document"; name: string; previewUrl?: string };
}): Promise<void> {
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
  store.setBusy(true, "Understanding your request…");
  store.addMessage({
    id: botMsgId,
    who: "kairos",
    text: "",
    createdAt: new Date().toISOString(),
    state: "pending",
    steps: ["Understanding your request…"],
  });

  const demo = useDemo.getState();
  const history = useAssistant
    .getState()
    .messages.filter((m) => m.id !== botMsgId && m.id !== userMsgId && m.state !== "pending" && m.text)
    .slice(-10)
    .map((m) => ({ role: (m.who === "you" ? "user" : "assistant") as "user" | "assistant", content: m.text }));

  const body: AssistantTurnRequest = {
    message: query,
    history,
    context: {
      ...store.context,
      currentRoute: params.currentRoute,
      locale: params.locale,
      farmId: demo.farmId,
      seasonId: demo.seasonId,
    },
    snapshot: buildClientSnapshot(),
    attachment: params.attachment ? { kind: params.attachment.kind, name: params.attachment.name } : undefined,
  };

  try {
    const data = await postAssistantTurn<AssistantTurnResponse>(body);

    if (data.contextPatch) {
      useAssistant.getState().patchContext(data.contextPatch);
    }

    const executedSteps =
      data.ok && data.uiActions?.length
        ? executeUiActions(data.uiActions, params.router, params.currentRoute, params.setLocale)
        : [];

    const mergedSteps = [...new Set([...(data.steps ?? []), ...executedSteps])];

    useAssistant.getState().updateMessage(botMsgId, {
      text: data.reply,
      state: data.ok ? "done" : "error",
      steps: mergedSteps,
      actions: data.uiActions,
      cards: data.cards,
      confirmation: data.confirmation,
      confirmationStatus: data.confirmation ? "pending" : undefined,
      emergency: data.emergency,
    });
  } catch {
    useAssistant.getState().updateMessage(botMsgId, {
      text: "Could not reach the assistant backend right now. Please try again.",
      state: "error",
      steps: ["Request failed"],
    });
  } finally {
    useAssistant.getState().setBusy(false, null);
  }
}
