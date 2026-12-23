/**
 * Popular Andhra Pradesh varieties and their durations (data/grow/varieties.json: ANGRAU, AP Seeds,
 * ICRISAT and Dr YSR Horticultural University sources). A named variety replaces the crop's generic
 * duration, so a 120-day MTU 1010 and a 145-day BPT 5204 are timed apart.
 * Paddy durations are published seed to seed; the engine counts paddy from transplanting, so the
 * ~25-day nursery is taken off.
 */
import varRaw from "@/data/grow/varieties.json";
import type { CropId, Season, SourceLink } from "./types";

export interface Variety { crop: CropId; name: string; aliases: string[]; days: [number, number]; seasons: Season[]; notes: string; source: SourceLink | null }

const NURSERY_DAYS = 25;
const R = varRaw as unknown as {
  sources: Record<string, { title: string; url: string; year?: number }>;
  varieties: { crop: CropId; name: string; aliases?: string[]; durationDays: [number, number]; season?: string[]; notes?: string; src?: string }[];
};
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export const VARIETIES: Variety[] = (R.varieties ?? [])
  .filter((v) => Array.isArray(v.durationDays) && v.durationDays.every((d) => Number.isFinite(d) && d > 0))
  .map((v) => ({
    crop: v.crop, name: v.name, aliases: v.aliases ?? [], days: [Math.min(...v.durationDays), Math.max(...v.durationDays)] as [number, number],
    seasons: (v.season ?? []).filter((s): s is Season => s === "kharif" || s === "rabi" || s === "summer"), notes: v.notes ?? "",
    source: v.src && R.sources[v.src] ? { title: R.sources[v.src]!.title, url: R.sources[v.src]!.url, year: R.sources[v.src]!.year } : null,
  }));

/** find a variety by name or alias ("MTU-1010", "Samba Mahsuri"), preferring the season's own entry */
export function findVariety(crop: CropId, name: string | undefined, season?: Season): Variety | null {
  if (!name) return null;
  const key = squash(name);
  if (!key) return null;
  const hits = VARIETIES.filter((v) => v.crop === crop && [v.name, ...v.aliases].some((n) => squash(n) === key || (key.length >= 4 && squash(n).startsWith(key))));
  return hits.find((v) => season && v.seasons.includes(season)) ?? hits[0] ?? null;
}

/** field days for a variety: paddy from transplanting (nursery off), other crops as published */
export const fieldDaysOf = (v: Variety): [number, number] => (v.crop === "paddy" ? [v.days[0] - NURSERY_DAYS, v.days[1] - NURSERY_DAYS] : v.days);

/** varieties for a crop and season, shortest first (entries without a season are kept) */
export const varietiesFor = (crop: CropId, season?: Season) =>
  VARIETIES.filter((v) => v.crop === crop && (!season || !v.seasons.length || v.seasons.includes(season))).sort((a, b) => a.days[0] - b.days[0]);
