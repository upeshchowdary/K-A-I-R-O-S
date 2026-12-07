"use client";
import { useCatalog } from "@/lib/data";
import { useDemo, type ActionRecord } from "@/lib/store";
import type { ActionState } from "@/lib/demo/types";

export const IN_PROGRESS: ActionState[] = ["APPROVED", "QUEUED", "SUBMITTING", "SUBMITTED", "PARTIALLY_CONFIRMED", "RECONCILIATION_REQUIRED"];
export const DONE: ActionState[] = ["CONFIRMED", "RECONCILED", "CANCELLED", "EXPIRED", "FAILED"];
export const toneOf = (s: ActionState) =>
  s === "PREVIEWED" ? "info" : s === "RECONCILIATION_REQUIRED" || s === "FAILED" ? "bad" : s === "PARTIALLY_CONFIRMED" || s === "EXPIRED" ? "warn" : s === "CANCELLED" ? "none" : "ok";

/** Effective action record: local demo state overrides the seeded history. */
export function useActionRecords() {
  const { ACTIONS } = useCatalog();
  const local = useDemo((s) => s.actions);
  return ACTIONS.map((a) => {
    const rec: ActionRecord = local[a.id] ?? { state: a.initial, history: a.history.map((h) => ({ state: h.state, at: h.at, note: h.note?.en })), revision: 1 };
    return { a, rec };
  });
}
