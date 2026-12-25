"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { z } from "zod";
import {
  memoryCategorySchema,
  type EpisodeSummary,
  type MemoryCategory,
  type MemoryFact,
  type MemoryMutation,
} from "./types";

const factSchema = z.object({
  id: z.string().min(1).max(80),
  key: z.string().min(1).max(80),
  category: memoryCategorySchema,
  text: z.string().min(1).max(240),
  createdAt: z.string(),
  updatedAt: z.string(),
  source: z.enum(["user", "auto"]),
});

const episodeSchema = z.object({
  id: z.string().min(1).max(80),
  summary: z.string().min(1).max(280),
  operations: z.array(z.string()).max(12),
  route: z.string().max(120),
  createdAt: z.string(),
});

const persistedMemorySchema = z.object({
  facts: z.array(factSchema).max(40),
  episodes: z.array(episodeSchema).max(15),
});

function normalizeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

interface AssistantMemoryState {
  facts: MemoryFact[];
  episodes: EpisodeSummary[];
  upsertFact: (input: {
    key: string;
    category?: MemoryCategory;
    text: string;
    source?: "user" | "auto";
  }) => void;
  removeFact: (idOrKey: string) => void;
  applyMutations: (mutations: MemoryMutation[]) => MemoryMutation[];
  addEpisode: (summary: string, operations: string[], route: string) => void;
  clearMemory: () => void;
}

const INITIAL_MEMORY = {
  facts: [] as MemoryFact[],
  episodes: [] as EpisodeSummary[],
};

export const useAssistantMemory = create<AssistantMemoryState>()(
  persist(
    (set, get) => ({
      ...INITIAL_MEMORY,
      upsertFact: (input) => {
        const key = normalizeKey(input.key || input.text.slice(0, 32));
        const text = input.text.trim().slice(0, 240);
        if (!key || !text) return;
        const now = new Date().toISOString();
        const existing = get().facts.find((f) => f.key === key);
        const updated: MemoryFact = existing
          ? {
              ...existing,
              category: input.category ?? existing.category,
              text,
              updatedAt: now,
              source: input.source ?? existing.source,
            }
          : {
              id: `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
              key,
              category: input.category ?? "farm_fact",
              text,
              createdAt: now,
              updatedAt: now,
              source: input.source ?? "user",
            };
        const rest = get().facts.filter((f) => f.key !== key);
        set({ facts: [updated, ...rest].slice(0, 40) });
      },
      removeFact: (idOrKey) => {
        const norm = normalizeKey(idOrKey);
        set({
          facts: get().facts.filter((f) => f.id !== idOrKey && f.key !== norm && f.key !== idOrKey),
        });
      },
      applyMutations: (mutations) => {
        const applied: MemoryMutation[] = [];
        for (const m of mutations) {
          if (m.action === "save" && m.text?.trim()) {
            get().upsertFact({
              key: m.key,
              category: m.category ?? "farm_fact",
              text: m.text,
              source: m.source ?? "auto",
            });
            applied.push(m);
          } else if (m.action === "forget" && m.key) {
            get().removeFact(m.key);
            applied.push(m);
          }
        }
        return applied;
      },
      addEpisode: (summary, operations, route) => {
        const clean = summary.trim().slice(0, 280);
        if (!clean) return;
        const entry: EpisodeSummary = {
          id: `ep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          summary: clean,
          operations: operations.slice(0, 10),
          route: route.slice(0, 120),
          createdAt: new Date().toISOString(),
        };
        set({ episodes: [entry, ...get().episodes].slice(0, 15) });
      },
      clearMemory: () => set({ ...INITIAL_MEMORY }),
    }),
    {
      name: "kairos-assistant-memory",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      migrate: (persisted) => {
        const parsed = persistedMemorySchema.safeParse(persisted);
        return (parsed.success ? parsed.data : INITIAL_MEMORY) as unknown as AssistantMemoryState;
      },
      merge: (persisted, current) => {
        const parsed = persistedMemorySchema.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);
