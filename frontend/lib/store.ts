"use client";
/**
 * Local demo state (browser only). Versioned persist with safe parse; corrupt or old data falls back
 * to seed. No PII, no uploads, nothing is ever sent anywhere. Reset restores seed state.
 */
import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { z } from "zod";
import type { LedgerEntry, ActionState } from "./demo/types";
import { LEDGER_SEED } from "./demo/money";

export type MotionPref = "full" | "reduced" | "off";
export type QualityPref = "auto" | "light" | "high";

export interface ActionRecord { state: ActionState; history: { state: ActionState; at: string; note?: string }[]; revision: number }

interface DemoState {
  onboarded: boolean;
  farmId: string;
  seasonId: string;
  motion: MotionPref | null; // null = follow OS preference
  quality: QualityPref;
  fontSize: "normal" | "large";
  ledger: LedgerEntry[];
  taskStatus: Record<string, "todo" | "done" | "snoozed">;
  localTasks: { id: string; fieldId: string; title: string; due: string }[];
  observations: { id: string; fieldId: string; date: string; type: string; value: string; unit: string; note?: string }[];
  actions: Record<string, ActionRecord>;
  groupMember: Record<string, { joined: boolean; qtyKg: number; revision: number }>;
  bookmarks: string[];
  readNotifications: string[];
  dismissed: string[];
  schemeFacts: Record<string, Record<string, string | boolean>>;
  checklist: Record<string, string[]>;
  consent: { anonymisedOutcomes: boolean; groupBuying: boolean };
  // mutations
  set: <K extends keyof DemoState>(k: K, v: DemoState[K]) => void;
  addLedger: (e: LedgerEntry) => void;
  reverseLedger: (id: string, at: string) => { ok: boolean; reason?: string };
  setTask: (id: string, s: "todo" | "done" | "snoozed") => void;
  setAction: (id: string, rec: ActionRecord) => void;
  reset: () => void;
}

const SEED = {
  onboarded: false,
  farmId: "farm-kothapalli",
  seasonId: "ssn-rabi-2026",
  motion: null as MotionPref | null,
  quality: "auto" as QualityPref,
  fontSize: "normal" as const,
  ledger: LEDGER_SEED,
  taskStatus: {},
  localTasks: [],
  observations: [],
  actions: {},
  groupMember: { "grp-urea-kothapalli": { joined: true, qtyKg: 90, revision: 3 } },
  bookmarks: [],
  readNotifications: [],
  dismissed: [],
  schemeFacts: {},
  checklist: {},
  consent: { anonymisedOutcomes: false, groupBuying: true },
};

/** Structural validation of persisted state; anything else → seed. */
const persistedSchema = z.object({
  onboarded: z.boolean(),
  farmId: z.string().max(64),
  seasonId: z.string().max(64),
  motion: z.enum(["full", "reduced", "off"]).nullable(),
  quality: z.enum(["auto", "light", "high"]),
  fontSize: z.enum(["normal", "large"]),
  ledger: z.array(z.object({ id: z.string(), amount: z.number().int().refine(Number.isSafeInteger) }).passthrough()).max(2000),
  taskStatus: z.record(z.string(), z.enum(["todo", "done", "snoozed"])),
}).passthrough();

const VERSION = 3;

export const useDemo = create<DemoState>()(
  persist(
    (set, get) => ({
      ...SEED,
      set: (k, v) => set({ [k]: v } as Partial<DemoState>),
      addLedger: (e) => {
        if (get().ledger.some((x) => x.id === e.id)) return; // idempotent: duplicate submit protection
        set({ ledger: [...get().ledger, e] });
      },
      reverseLedger: (id, at) => {
        const l = get().ledger;
        const orig = l.find((x) => x.id === id);
        if (!orig) return { ok: false, reason: "not-found" };
        if (orig.status !== "posted") return { ok: false, reason: "not-posted" };
        if (orig.basis !== "actual") return { ok: false, reason: "not-actual" };
        const revId = `${id}-rev`;
        if (l.some((x) => x.id === revId)) return { ok: false, reason: "already-reversed" };
        const reversal: LedgerEntry = {
          ...orig, id: revId, date: at, amount: -orig.amount as LedgerEntry["amount"], status: "reversal", reversalOf: id, reversedBy: undefined,
          proof: "none", description: { en: `Reversal of: ${orig.description.en}`, te: orig.description.te && `రద్దు: ${orig.description.te}`, hi: orig.description.hi && `उलटाव: ${orig.description.hi}` },
        };
        set({ ledger: [...l.map((x) => (x.id === id ? { ...x, status: "reversed" as const, reversedBy: revId } : x)), reversal] });
        return { ok: true };
      },
      setTask: (id, s) => set({ taskStatus: { ...get().taskStatus, [id]: s } }),
      setAction: (id, rec) => set({ actions: { ...get().actions, [id]: rec } }),
      reset: () => set({ ...SEED, onboarded: true }),
    }),
    {
      name: "kairos-demo",
      version: VERSION,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== "function")) as Partial<DemoState>,
      migrate: () => SEED as unknown as DemoState, // older shapes are discarded, never trusted
      merge: (persisted, current) => {
        const ok = persistedSchema.safeParse(persisted);
        return ok.success ? { ...current, ...(persisted as Partial<DemoState>) } : current;
      },
    },
  ),
);

/** True after the persisted store has rehydrated on the client (avoid SSR/client mismatch). */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    (cb) => useDemo.persist.onFinishHydration(cb),
    () => useDemo.persist.hasHydrated(),
    () => false,
  );
}
