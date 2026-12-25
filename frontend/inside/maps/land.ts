/** The farmer's own fields, drawn on the real map and kept on this phone. They are never mixed with the sample farm. */
import { useSyncExternalStore } from "react";
import { validateFieldPolygon } from "@/lib/maps/geometry";
import type { Point } from "./data";

export interface Land { id: string; name: string; ring: Point[]; acres: number; made: string }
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
export const subscribeLand = (f: () => void) => { ears.add(f); return () => { ears.delete(f); }; };
export const useLand = () => useSyncExternalStore(subscribeLand, readLand, () => none);
export const land = {
  add: (l: Omit<Land, "id" | "made">) => { const one = { ...l, id: `land-${Date.now().toString(36)}`, made: new Date().toISOString() }; keep([...readLand(), one]); return one; },
  remove: (id: string) => { const before = readLand(); keep(before.filter((l) => l.id !== id)); return () => keep(before); },
  rename: (id: string, name: string) => keep(readLand().map((l) => (l.id === id ? { ...l, name } : l))),
};

/** What the corners enclose: how much land, and what is wrong with the shape in plain words. */
export function measure(ring: Point[]): { acres: number; round: number; wrong: "few" | "cross" | "small" | "big" | null } {
  if (ring.length < 3) return { acres: 0, round: 0, wrong: "few" };
  const v = validateFieldPolygon(ring);
  if (v.valid) return { acres: v.areaAcres, round: v.perimeterM, wrong: null };
  return { acres: 0, round: 0, wrong: /cross/i.test(v.reason ?? "") ? "cross" : /exceed/i.test(v.reason ?? "") ? "big" : "small" };
}
export const within = (ring: Point[], [x, y]: Point) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) { const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
export const middle = (ring: Point[]): Point => [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
export const boxOf = (ring: Point[]): [number, number, number, number] => [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))];
