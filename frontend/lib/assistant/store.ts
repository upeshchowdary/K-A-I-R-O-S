"use client";

import { useEffect, useRef } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type {
  AssistantCardLink,
  AssistantDataCard,
  AssistantUiAction,
  ConfirmationProposal,
  MemoryMutation,
  SessionContext,
  TaskPlanItem,
  UiTarget,
} from "./types";

export interface AssistantChatMessage {
  id: string;
  who: "you" | "kairos";
  text: string;
  createdAt: string;
  state?: "pending" | "done" | "error";
  steps?: string[];
  plan?: TaskPlanItem[];
  actions?: AssistantUiAction[];
  cards?: AssistantDataCard[];
  links?: AssistantCardLink[];
  confirmation?: ConfirmationProposal | null;
  confirmationStatus?: "pending" | "confirmed" | "cancelled";
  confirmations?: ConfirmationProposal[];
  confirmationStatuses?: Record<string, "pending" | "confirmed" | "cancelled">;
  memoryMutations?: MemoryMutation[];
  attachmentName?: string;
  attachmentUrl?: string;
  emergency?: boolean;
  ephemeral?: boolean;
}

export interface AssistantThread {
  id: string;
  title: string;
  updatedAt: string;
  messages: AssistantChatMessage[];
  context: Partial<SessionContext>;
}

export interface PageControlEntry {
  seq: number;
  issuedAt: number;
  patch: Record<string, string | number | boolean | null>;
}

const PAGE_CONTROL_TTL_MS = 30_000;
let nextPageControlSeq = 1;

interface AssistantStoreState {
  drawerOpen: boolean;
  /** What is half written. It goes along from the Ask page to the small chat and back. */
  draft: string;
  busy: boolean;
  activeStatus: string | null;
  messages: AssistantChatMessage[];
  recentQueries: string[];
  threads: AssistantThread[];
  activeThreadId: string | null;
  context: Partial<SessionContext>;
  pageControl: Partial<Record<UiTarget, PageControlEntry>>;
  setDrawerOpen: (open: boolean) => void;
  setDraft: (draft: string) => void;
  setBusy: (busy: boolean, status?: string | null) => void;
  addMessage: (msg: AssistantChatMessage) => void;
  updateMessage: (id: string, patch: Partial<AssistantChatMessage>) => void;
  setProposalStatus: (msgId: string, proposalId: string, status: "confirmed" | "cancelled") => void;
  pushRecentQuery: (q: string) => void;
  patchContext: (patch: Partial<SessionContext>) => void;
  setPageControl: (target: UiTarget, patch: Record<string, string | number | boolean | null>) => void;
  clearPageControlIfSeq: (target: UiTarget, seq: number) => void;
  clearChat: (options?: { archive?: boolean }) => void;
  restoreThread: (threadId: string) => void;
  deleteThread: (threadId: string) => void;
}

const INITIAL_CONTEXT: Partial<SessionContext> = {
  lastState: "Andhra Pradesh",
};

function sanitizeMessagesForPersist(msgs: AssistantChatMessage[]): AssistantChatMessage[] {
  return msgs
    .filter((m) => !m.ephemeral && m.state !== "pending")
    .slice(-40)
    .map((m) => (m.attachmentUrl?.startsWith("blob:") ? { ...m, attachmentUrl: undefined } : m));
}

function deriveThreadTitle(msgs: AssistantChatMessage[]): string {
  const firstUser = msgs.find((m) => m.who === "you" && m.text.trim());
  const raw = firstUser?.text.trim() ?? "Conversation";
  return raw.length > 64 ? `${raw.slice(0, 61)}…` : raw;
}

export const useAssistant = create<AssistantStoreState>()(
  persist(
    (set, get) => ({
      drawerOpen: false,
      draft: "",
      busy: false,
      activeStatus: null,
      messages: [],
      recentQueries: [],
      threads: [],
      activeThreadId: null,
      context: INITIAL_CONTEXT,
      pageControl: {},
      setDrawerOpen: (open) => set({ drawerOpen: open }),
      setDraft: (draft) => set({ draft }),
      setBusy: (busy, status = null) => set({ busy, activeStatus: status }),
      addMessage: (msg) => set({ messages: [...get().messages.slice(-59), msg] }),
      updateMessage: (id, patch) =>
        set({
          messages: get().messages.map((m) => (m.id === id ? { ...m, ...patch } : m)),
        }),
      setProposalStatus: (msgId, proposalId, status) =>
        set({
          messages: get().messages.map((m) => {
            if (m.id !== msgId) return m;
            const nextStatuses = { ...(m.confirmationStatuses ?? {}), [proposalId]: status };
            const isPrimary = m.confirmation?.id === proposalId || (!m.confirmationStatuses && m.confirmations?.[0]?.id === proposalId);
            return {
              ...m,
              confirmationStatuses: nextStatuses,
              confirmationStatus: isPrimary ? status : m.confirmationStatus,
            };
          }),
        }),
      pushRecentQuery: (q) =>
        set({
          recentQueries: [q, ...get().recentQueries.filter((x) => x !== q)].slice(0, 10),
        }),
      patchContext: (patch) =>
        set({ context: { ...get().context, ...patch } }),
      setPageControl: (target, patch) => {
        set({
          pageControl: {
            ...get().pageControl,
            [target]: { seq: nextPageControlSeq++, issuedAt: Date.now(), patch },
          },
        });
      },
      clearPageControlIfSeq: (target, seq) => {
        const cur = get().pageControl[target];
        if (!cur || cur.seq !== seq) return;
        const next = { ...get().pageControl };
        delete next[target];
        set({ pageControl: next });
      },
      clearChat: (options) => {
        const curMsgs = sanitizeMessagesForPersist(get().messages);
        const shouldArchive = options?.archive !== false && curMsgs.length > 0;
        let nextThreads = get().threads;
        if (shouldArchive) {
          const threadId = get().activeThreadId ?? `thr-${Date.now().toString(36)}`;
          const archived: AssistantThread = {
            id: threadId,
            title: deriveThreadTitle(curMsgs),
            updatedAt: new Date().toISOString(),
            messages: curMsgs.slice(-30),
            context: get().context,
          };
          nextThreads = [archived, ...nextThreads.filter((t) => t.id !== threadId)].slice(0, 8);
        }
        set({
          messages: [],
          threads: nextThreads,
          activeThreadId: null,
          context: INITIAL_CONTEXT,
          busy: false,
          activeStatus: null,
          pageControl: {},
        });
      },
      restoreThread: (threadId) => {
        if (get().busy) return;
        const target = get().threads.find((t) => t.id === threadId);
        if (!target) return;
        const curMsgs = sanitizeMessagesForPersist(get().messages);
        let nextThreads = get().threads.filter((t) => t.id !== threadId);
        if (curMsgs.length > 0) {
          const prevId = get().activeThreadId ?? `thr-${Date.now().toString(36)}`;
          if (prevId !== threadId) {
            nextThreads = [
              {
                id: prevId,
                title: deriveThreadTitle(curMsgs),
                updatedAt: new Date().toISOString(),
                messages: curMsgs.slice(-30),
                context: get().context,
              },
              ...nextThreads.filter((t) => t.id !== prevId),
            ].slice(0, 8);
          }
        }
        set({
          messages: target.messages,
          context: { ...INITIAL_CONTEXT, ...target.context },
          activeThreadId: target.id,
          threads: nextThreads,
          busy: false,
          activeStatus: null,
        });
      },
      deleteThread: (threadId) =>
        set({
          threads: get().threads.filter((t) => t.id !== threadId),
          activeThreadId: get().activeThreadId === threadId ? null : get().activeThreadId,
        }),
    }),
    {
      name: "kairos-assistant-session",
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({
        drawerOpen: s.drawerOpen,
        messages: sanitizeMessagesForPersist(s.messages),
        recentQueries: s.recentQueries,
        threads: s.threads,
        activeThreadId: s.activeThreadId,
        context: s.context,
      }),
    },
  ),
);

/**
 * React hook for workspace pages to subscribe to validated AI assistant UI control commands.
 * Consumes each queued command once within its TTL so stale commands never re-apply later.
 */
export function usePageControl(
  target: UiTarget,
  apply: (patch: Record<string, string | number | boolean | null>) => void,
): void {
  const entry = useAssistant((s) => s.pageControl[target]);
  const lastSeq = useRef(0);
  const applyRef = useRef(apply);

  useEffect(() => {
    applyRef.current = apply;
  }, [apply]);

  useEffect(() => {
    if (!entry || entry.seq <= lastSeq.current) return;
    lastSeq.current = entry.seq;
    const isFresh = Date.now() - entry.issuedAt <= PAGE_CONTROL_TTL_MS;
    if (isFresh) {
      applyRef.current(entry.patch);
    }
    const seq = entry.seq;
    const timer = window.setTimeout(() => {
      useAssistant.getState().clearPageControlIfSeq(target, seq);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [entry, target]);
}
