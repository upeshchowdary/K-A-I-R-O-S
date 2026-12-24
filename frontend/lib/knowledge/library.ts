/**
 * The library itself: the cards in data/knowledge/*.json with their sources, checked by
 * tests/unit/knowledge.test.ts. No card is written by a model at run time.
 */
import paddy from "@/data/knowledge/paddy.json";
import cash from "@/data/knowledge/cash-crops.json";
import other from "@/data/knowledge/other-crops.json";
import type { Practice, Source } from "./types";

const parts = [paddy, cash, other] as unknown as { sources: Source[]; practices: Practice[] }[];

export const PRACTICES: Practice[] = parts.flatMap((p) => p.practices);
export const SOURCES: Record<string, Source> = Object.fromEntries(parts.flatMap((p) => p.sources).map((s) => [s.id, s]));
/** the day the sources were read */
export const COLLECTED_ON = "2026-12-24";

const BY_ID = new Map(PRACTICES.map((p) => [p.id, p]));
/** ids that older links and saved bookmarks may still carry */
const MOVED: Record<string, string> = { "kn-zinc-nursery": "kn-zinc-paddy" };
export const practiceById = (id: string): Practice | undefined => BY_ID.get(MOVED[id] ?? id);

/** every source a card leans on, in the order the reader meets them */
export function sourceIdsOf(p: Practice): string[] {
  const lines = [p.answer, p.why, p.tested.note, ...p.findings, ...p.steps, ...(p.amount ? [p.amount] : []), ...p.dont, ...p.risks, ...p.signs, p.costNote, ...p.unknown];
  return [...new Set(lines.flatMap((l) => l.s ?? []))];
}
export const sourcesOf = (p: Practice): Source[] => sourceIdsOf(p).map((id) => SOURCES[id]!).filter(Boolean);
