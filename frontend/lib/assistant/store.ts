"use client";

import { useEffect, useRef } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type {
  AssistantCardLink,
  AssistantDataCard,
  AssistantUiAction,
  ConfirmationProposal,
  SessionContext,
  UiTarget,
} from "./types";

export interface AssistantChatMessage {
  id: string;
  who: "you" | "kairos";
  text: string;
  createdAt: string;
  state?: "pending" | "done" | "error";
  steps?: string[];
  actions?: AssistantUiAction[];
  cards?: AssistantDataCard[];
  links?: AssistantCardLink[];
  confirmation?: ConfirmationProposal | null;
  confirmationStatus?: "pending" | "confirmed" | "cancelled";
  attachmentName?: string;
  attachmentUrl?: string;
  emergency?: boolean;
}

export interface PageControlEntry {
  seq: number;
  patch: Record<string, string | number | boolean | null>;
}

interface AssistantStoreState {
  drawerOpen: boolean;
  busy: boolean;
  activeStatus: string | null;
  messages: AssistantChatMessage[];
  recentQueries: string[];
  context: Partial<SessionContext>;
  pageControl: Partial<Record<UiTarget, PageControlEntry>>;
  setDrawerOpen: (open: boolean) => void;
  setBusy: (busy: boolean, status?: string | null) => void;
  addMessage: (msg: AssistantChatMessage) => void;
  updateMessage: (id: string, patch: Partial<AssistantChatMessage>) => void;
  pushRecentQuery: (q: string) => void;
  patchContext: (patch: Partial<SessionContext>) => void;
  setPageControl: (target: UiTarget, patch: Record<string, string | number | boolean | null>) => void;
  clearChat: () => void;
}

const INITIAL_CONTEXT: Partial<SessionContext> = {
  lastState: "Andhra Pradesh",
};

export const useAssistant = create<AssistantStoreState>()(
  persist(
    (set, get) => ({
      drawerOpen: false,
      busy: false,
      activeStatus: null,
      messages: [],
      recentQueries: [],
      context: INITIAL_CONTEXT,
      pageControl: {},
      setDrawerOpen: (open) => set({ drawerOpen: open }),
      setBusy: (busy, status = null) => set({ busy, activeStatus: status }),
      addMessage: (msg) => set({ messages: [...get().messages.slice(-40), msg] }),
      updateMessage: (id, patch) =>
        set({
          messages: get().messages.map((m) => (m.id === id ? { ...m, ...patch } : m)),
        }),
      pushRecentQuery: (q) =>
        set({
          recentQueries: [q, ...get().recentQueries.filter((x) => x !== q)].slice(0, 6),
        }),
      patchContext: (patch) =>
        set({ context: { ...get().context, ...patch } }),
      setPageControl: (target, patch) => {
        const prev = get().pageControl[target];
        set({
          pageControl: {
            ...get().pageControl,
            [target]: { seq: (prev?.seq ?? 0) + 1, patch },
          },
        });
      },
      clearChat: () =>
        set({
          messages: [],
          context: INITIAL_CONTEXT,
          busy: false,
          activeStatus: null,
        }),
    }),
    {
      name: "kairos-assistant-session",
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({
        drawerOpen: s.drawerOpen,
        messages: s.messages.filter((m) => m.state !== "pending").slice(-30),
        recentQueries: s.recentQueries,
        context: s.context,
      }),
    },
  ),
);

/**
 * React hook for workspace pages to subscribe to validated AI assistant UI control commands.
 * Runs `apply` whenever a new command arrives for `target` (including if dispatched right before navigation).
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
    applyRef.current(entry.patch);
  }, [entry]);
}
