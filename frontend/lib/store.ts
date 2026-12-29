"use client";
/**
 * Local demo state (browser only). Versioned persist with safe parse; corrupt or old data falls back
 * to seed. No PII, no uploads, nothing is ever sent anywhere unless backend bridge is explicitly invoked.
 */
import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { z } from "zod";
import type { LedgerEntry, ActionState, Field } from "./demo/types";
import type { Scenario } from "./demo/decide";
import { LEDGER_SEED } from "./demo/money";

export type MotionPref = "full" | "reduced" | "off";
export type QualityPref = "auto" | "light" | "high";

export interface ActionRecord { state: ActionState; history: { state: ActionState; at: string; note?: string }[]; revision: number }
export interface QuoteRequest { id: string; productId: string; qtyKg: number; maxUnitPrice: string; deliveryWindow: string; note?: string; createdAt: string }
export interface BackendJobEntry { id: string; kind: string; status: "queued" | "running" | "succeeded" | "cancelled"; note: string; createdAt: string; source: "backend" | "demo" }
export interface BackendConsentEntry { id: string; scope: string; purpose: string; grantedAt: string; active: boolean }
export interface EntryDraft { kind?: "expense" | "sale"; category?: string; amount?: string; vendor?: string; date?: string; note?: string; proofFile?: string }
export interface CheckDraft { productId?: string; qtyKg?: string; quoteInr?: string }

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
  // extended interactive persistence
  customFields: Field[];
  customScenarios: Scenario[];
  seasonNotes: Record<string, { sowDate?: string; targetMoisture?: string; note?: string }>;
  quoteRequests: QuoteRequest[];
  draftEntry: EntryDraft | null;
  draftCheck: CheckDraft | null;
  jobs: BackendJobEntry[];
  customConsents: BackendConsentEntry[];
  // mutations
  set: <K extends keyof DemoState>(k: K, v: DemoState[K]) => void;
  addLedger: (e: LedgerEntry) => void;
  reverseLedger: (id: string, at: string) => { ok: boolean; reason?: string };
  setTask: (id: string, s: "todo" | "done" | "snoozed") => void;
  setAction: (id: string, rec: ActionRecord) => void;
  addField: (f: Field) => void;
  addScenario: (s: Scenario) => void;
  saveSeasonNote: (seasonId: string, note: { sowDate?: string; targetMoisture?: string; note?: string }) => void;
  addQuoteRequest: (q: QuoteRequest) => void;
  setGroupMember: (groupId: string, joined: boolean, qtyKg: number) => void;
  addJob: (j: BackendJobEntry) => void;
  updateJob: (id: string, status: BackendJobEntry["status"]) => void;
  grantBackendConsent: (c: BackendConsentEntry) => void;
  revokeBackendConsent: (id: string) => void;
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
  consent: { anonymisedOutcomes: false, groupBuying: false },
  customFields: [] as Field[],
  customScenarios: [] as Scenario[],
  seasonNotes: {},
  quoteRequests: [] as QuoteRequest[],
  draftEntry: null as EntryDraft | null,
  draftCheck: null as CheckDraft | null,
  jobs: [] as BackendJobEntry[],
  customConsents: [
    { id: "cns-outcome-agg", scope: "outcomes:anonymised", purpose: "Regional cohort learning (de-identified)", grantedAt: "2026-11-18", active: true },
    { id: "cns-group-pool", scope: "collective:demand", purpose: "Anonymous fertiliser group pooling", grantedAt: "2026-11-22", active: true },
  ] as BackendConsentEntry[],
};

/** A farm of their own with nothing in it: how an account starts, and what "Delete everything" leaves in one. */
export const BARE = { onboarded: true, farmId: "farm-empty", seasonId: "ssn-own-rabi-2026", ledger: [] as LedgerEntry[], groupMember: {}, customConsents: [] as BackendConsentEntry[] };

const entrySchema = z.object({ id: z.string(), amount: z.number().int().refine(Number.isSafeInteger) }).passthrough();
/** One damaged entry must not cost a farmer the whole book: a fraction of a paisa is rounded, an entry that cannot be read is left out. */
function mended(persisted: unknown): unknown {
  const p = persisted as { ledger?: unknown } | null;
  if (!p || !Array.isArray(p.ledger)) return persisted;
  return { ...p, ledger: p.ledger.map((e) => (e && typeof e.amount === "number" ? { ...e, amount: Math.round(e.amount) } : e)).filter((e) => entrySchema.safeParse(e).success) };
}
/** Structural validation of persisted state; anything else → seed. */
const persistedSchema = z.object({
  onboarded: z.boolean(),
  farmId: z.string().max(64),
  seasonId: z.string().max(64),
  motion: z.enum(["full", "reduced", "off"]).nullable(),
  quality: z.enum(["auto", "light", "high"]),
  fontSize: z.enum(["normal", "large"]),
  ledger: z.array(entrySchema), // no longest length: one entry too many would swap a farmer's whole book for the sample's
  taskStatus: z.record(z.string(), z.enum(["todo", "done", "snoozed"])),
}).passthrough();

const VERSION = 4;

export const useDemo = create<DemoState>()(
  persist(
    (set, get) => ({
      ...SEED,
      set: (k, v) => set({ [k]: v } as Partial<DemoState>),
      addLedger: (e) => {
        if (get().ledger.some((x) => x.id === e.id)) return;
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
          proof: "none", description: { en: `Reversal of: ${orig.description.en}` },
        };
        set({ ledger: [...l.map((x) => (x.id === id ? { ...x, status: "reversed" as const, reversedBy: revId } : x)), reversal] });
        return { ok: true };
      },
      setTask: (id, s) => set({ taskStatus: { ...get().taskStatus, [id]: s } }),
      setAction: (id, rec) => set({ actions: { ...get().actions, [id]: rec } }),
      addField: (f) => {
        if (get().customFields.some((x) => x.id === f.id)) return;
        set({ customFields: [...get().customFields, f] });
      },
      addScenario: (s) => {
        if (get().customScenarios.some((x) => x.id === s.id)) return;
        set({ customScenarios: [s, ...get().customScenarios] });
      },
      saveSeasonNote: (seasonId, note) => set({ seasonNotes: { ...get().seasonNotes, [seasonId]: { ...get().seasonNotes[seasonId], ...note } } }),
      addQuoteRequest: (q) => set({ quoteRequests: [q, ...get().quoteRequests] }),
      setGroupMember: (groupId, joined, qtyKg) => {
        const prev = get().groupMember[groupId];
        set({ groupMember: { ...get().groupMember, [groupId]: { joined, qtyKg, revision: (prev?.revision ?? 0) + 1 } } });
      },
      addJob: (j) => set({ jobs: [j, ...get().jobs].slice(0, 30) }),
      updateJob: (id, status) => set({ jobs: get().jobs.map((j) => (j.id === id ? { ...j, status } : j)) }),
      grantBackendConsent: (c) => set({ customConsents: [c, ...get().customConsents] }),
      revokeBackendConsent: (id) => set({ customConsents: get().customConsents.map((c) => (c.id === id ? { ...c, active: false } : c)) }),
      reset: () => set({ ...SEED, onboarded: true }),
    }),
    {
      name: "kairos-demo",
      version: VERSION,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== "function")) as Partial<DemoState>,
      migrate: (raw) => {
        const persisted = mended(raw);
        const ok = persistedSchema.safeParse(persisted);
        return (ok.success ? { ...SEED, ...(persisted as Partial<DemoState>) } : SEED) as unknown as DemoState;
      },
      merge: (raw, current) => {
        const persisted = mended(raw);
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
