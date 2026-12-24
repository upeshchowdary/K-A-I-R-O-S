"use client";
/**
 * Knowledge data adapter: the only module the knowledge pages read from.
 *
 * The cards are in data/knowledge (collected from the sources on each card; no agronomist has
 * checked them). The farm's crops, dates and stages come from the sample farm. A live backend can
 * later serve GET /api/v1/knowledge/search with the same shapes; the pages do not change.
 */
import { useMemo, useSyncExternalStore } from "react";
import photos from "@/data/knowledge/photos.json";
import { useFields } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { fitFor, usefulNow, type Fit } from "@/lib/knowledge/fit";
import { COLLECTED_ON, PRACTICES, practiceById, sourcesOf } from "@/lib/knowledge/library";
import { searchPractices, type Filters } from "@/lib/knowledge/search";
import { cropTagOf, seasonNow, type SeasonNow } from "@/lib/knowledge/season";
import type { CropTag, Photo, Practice, Source } from "@/lib/knowledge/types";
import type { LText, Result, SourceRef } from "@/lib/demo/types";

export type { Filters } from "@/lib/knowledge/search";
export { COLLECTED_ON };
export const KNOWLEDGE_SOURCE: SourceRef = {
  id: "knowledge-library", kind: "official-link",
  name: { en: "KAIROS practice library, collected from the sources on each card. Not yet checked by an agronomist." },
};

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
/** today's date in India; the server renders the collection date, the phone then shows its own day */
function useToday(): string {
  return useSyncExternalStore((changed) => {
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, todayIST, () => COLLECTED_ON);
}

export interface FieldSeason extends SeasonNow { id: string; name: LText; transplanted: boolean }
/** what stands on the farm today, field by field */
export function useFarmSeason(): FieldSeason[] {
  const fields = useFields().data;
  const today = useToday();
  return useMemo(() => (fields ?? []).map((f) => ({
    id: f.id, name: f.name, transplanted: !!f.transplantDate,
    ...seasonNow({ crop: cropTagOf(f.crop?.en), stage: f.stage, plantedOn: f.transplantDate ?? f.sowDate }, today),
  })), [fields, today]);
}

export interface Card { p: Practice; fit: Fit; saved: boolean; photo: Photo | null }
const photoOf = (id: string): Photo | null => (photos as Record<string, Photo>)[id] ?? null;
function useCard(): (p: Practice) => Card {
  const farm = useFarmSeason();
  const saved = useDemo((s) => s.bookmarks);
  return useMemo(() => (p: Practice) => ({ p, fit: fitFor(p, farm), saved: saved.includes(p.id), photo: photoOf(p.id) }), [farm, saved]);
}

export interface Library { cards: Card[]; claims: Card[]; now: Card[]; nowField: FieldSeason | null; total: number; crops: CropTag[] }
export function useLibrary(f: Filters): Result<Library> {
  const farm = useFarmSeason();
  const card = useCard();
  const { q, crop, stage, strength } = f;
  const data = useMemo<Library>(() => {
    const rows = searchPractices({ q, crop, stage, strength });
    const now = usefulNow(farm, 4);
    const lead = now[0];
    return {
      // with a query the best match comes first, claim or not; without one, claims get their own list
      cards: rows.filter((p) => q || p.verdict !== "weak").map(card),
      claims: q ? [] : rows.filter((p) => p.verdict === "weak").map(card),
      now: now.map(card),
      nowField: (lead && farm.find((x) => x.crop && lead.crops.includes(x.crop) && x.stages.some((s) => lead.stages.includes(s)))) || farm[0] || null,
      total: PRACTICES.length,
      crops: [...new Set(PRACTICES.flatMap((p) => p.crops))].filter((c) => c !== "all"),
    };
  }, [farm, card, q, crop, stage, strength]);
  return { status: data.cards.length || data.claims.length ? "ok" : "empty", data, source: KNOWLEDGE_SOURCE, asOf: COLLECTED_ON, demoOnly: true };
}

export interface PracticeView extends Card { sources: Source[]; related: Card[]; fields: FieldSeason[] }
export function usePractice(id: string): Result<PracticeView> {
  const farm = useFarmSeason();
  const card = useCard();
  const data = useMemo<PracticeView | null>(() => {
    const p = practiceById(id);
    if (!p) return null;
    const related = p.related.map(practiceById).filter((x): x is Practice => !!x).map(card);
    return { ...card(p), sources: sourcesOf(p), related, fields: farm.filter((x) => x.crop && p.crops.includes(x.crop)) };
  }, [id, card, farm]);
  return data ? { status: "ok", data, source: KNOWLEDGE_SOURCE, asOf: COLLECTED_ON, demoOnly: true } : { status: "empty", data: null, demoOnly: true };
}

/** the title of a card, for pages that only link to one (Ask KAIROS) */
export const practiceTitle = (id: string | null): { id: string; title: string } | null => {
  const p = id ? practiceById(id) : undefined;
  return p ? { id: p.id, title: p.title } : null;
};

export function useSavePractice(): (id: string) => void {
  const st = useDemo();
  return (id) => st.set("bookmarks", st.bookmarks.includes(id) ? st.bookmarks.filter((x) => x !== id) : [...st.bookmarks, id]);
}
