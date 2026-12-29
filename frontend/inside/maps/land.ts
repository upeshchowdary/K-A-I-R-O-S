/** The farmer's own fields, drawn on the real map and kept on this phone. They make up the farmer's own farm (../land/own.ts) and are never mixed with the sample farm. */
import { useSyncExternalStore } from "react";
import { validateFieldPolygon } from "@/lib/maps/geometry";
import type { Point } from "./data";

/** What the farmer said about a field. Missing until they say it. */
export interface About { crop: string | null; variety: string; planted: string; water: string }
/** Where it lies, by name, and what a wide soil map says of the ground there. Looked up once. */
export interface Place { village: string | null; mandal: string | null; district: string | null }
export interface Soil { texture: string | null; ph: number | null; clay: number | null; day: string }
export interface Land { id: string; name: string; ring: Point[]; acres: number; made: string; about?: About; place?: Place; soil?: Soil }
const KEY = "kairos.my-land";
const ears = new Set<() => void>();
const none: Land[] = [];
let memo: { raw: string | null; all: Land[] } = { raw: null, all: none };
export function readLand(): Land[] {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { return memo.all; }
  if (raw === memo.raw) return memo.all;
  let all = none;
  try { const x = JSON.parse(raw ?? "[]") as Land[]; if (Array.isArray(x)) all = x.filter((l) => l && typeof l.id === "string" && Array.isArray(l.ring) && l.ring.length >= 3 && Number.isFinite(l.acres)); } catch { /* an unreadable note counts as no fields */ }
  memo = { raw, all };
  return all;
}
function keep(all: Land[]) {
  const raw = JSON.stringify(all);
  try { localStorage.setItem(KEY, raw); } catch { /* private window: kept until the page closes */ }
  memo = { raw, all };
  ears.forEach((f) => f());
}
/** A field marked in one tab shows in the others too. */
const elsewhere = (e: StorageEvent) => { if (e.key === KEY || e.key === null) ears.forEach((f) => f()); };
export const subscribeLand = (f: () => void) => { if (!ears.size && typeof window !== "undefined") addEventListener("storage", elsewhere); ears.add(f); return () => { ears.delete(f); if (!ears.size) removeEventListener("storage", elsewhere); }; };
export const useLand = () => useSyncExternalStore(subscribeLand, readLand, () => none);
export const land = {
  /** With an `id`, a field that was only a name and a size gets its shape, and keeps its jobs and notes. */
  add: ({ id, ...l }: Omit<Land, "id" | "made"> & { id?: string }) => { const one: Land = { ...l, id: id ?? `land-${Date.now().toString(36)}`, made: new Date().toISOString() }; keep([...readLand().filter((x) => x.id !== one.id), one]); return one; },
  remove: (id: string) => { const before = readLand(), at = before.findIndex((l) => l.id === id), gone = before[at];
    keep(before.filter((l) => l.id !== id));
    // back to its place, beside whatever was marked or renamed in between
    return () => { const now = readLand(); if (gone && !now.some((l) => l.id === id)) keep([...now.slice(0, at), gone, ...now.slice(at)]); }; },
  rename: (id: string, name: string) => keep(readLand().map((l) => (l.id === id ? { ...l, name } : l))),
  /** Hands back the way to how it was. */
  change: (id: string, x: Partial<Omit<Land, "id">>) => { const old = readLand().find((l) => l.id === id); keep(readLand().map((l) => (l.id === id ? { ...l, ...x } : l))); return () => { if (old) keep(readLand().map((l) => (l.id === id ? old : l))); }; },
  /** New corners: the names and the soil are looked up again for them. */
  reshape: (id: string, ring: Point[], acres: number) => land.change(id, { ring, acres, place: undefined, soil: undefined }),
};

/** What the corners enclose: how much land, and what is wrong with the shape in plain words. */
export function measure(ring: Point[]): { acres: number; round: number; wrong: "few" | "cross" | "small" | "big" | null } {
  if (ring.length < 3) return { acres: 0, round: 0, wrong: "few" };
  const v = validateFieldPolygon(ring);
  if (v.valid) return { acres: v.areaAcres, round: v.perimeterM, wrong: null };
  return { acres: 0, round: 0, wrong: /cross/i.test(v.reason ?? "") ? "cross" : /exceed/i.test(v.reason ?? "") ? "big" : "small" };
}
/** One more corner in a finished shape: it goes into the edge it lies nearest to, so the edges do not cross. */
export function withCorner(ring: Point[], at: Point): Point[] {
  const flat = Math.cos((at[1] * Math.PI) / 180), way = (a: Point, b: Point) => Math.hypot((a[0] - b[0]) * flat, a[1] - b[1]);
  const longer = ring.map((p, i) => { const q = ring[(i + 1) % ring.length]!; return way(p, at) + way(at, q) - way(p, q); });
  const i = longer.indexOf(Math.min(...longer)) + 1;
  return [...ring.slice(0, i), at, ...ring.slice(i)];
}
export const within = (ring: Point[], [x, y]: Point) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) { const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
export const middle = (ring: Point[]): Point => [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
export const boxOf = (ring: Point[]): [number, number, number, number] => [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))];
