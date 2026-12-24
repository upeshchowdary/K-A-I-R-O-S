/**
 * Fields in rows, beyond the recorded farm: one field on its own, and fields the farmer added, which have a size but no shape yet.
 * Those are drawn as plain plots of the right size. The drawing itself (plants, wind, ground) is the farm's own, from ../desk/farm.
 */
import { FIELD_GEOMETRY } from "@/lib/demo/geo.generated";
import { layFarm, view, type Farm, type Plot } from "../desk/farm";

type P = [number, number];
export interface Box { x: number; y: number; w: number; h: number }
export interface Bed { plot: Plot; acres: number }
export const shaped = (id: string) => id in FIELD_GEOMETRY;
const M2 = 4046.8564224;
/** Big fields would need too many plants, so there one plant stands for more ground. The page says how much. */
export const perPlant = (beds: Bed[]) => { const m2 = beds.reduce((a, b) => a + b.acres * M2, 0); return [10, 20, 50, 100, 200, 500, 1000].find((k) => m2 / k <= 3200) ?? 2000; };
const seeded = (n: number) => () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };
const code = (id: string) => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 1_000_003, 7);

/** Plots of the right size side by side, all on one scale. */
export function layRow(beds: Bed[], box: Box, tall: boolean): Farm {
  const to = view(false), each = perPlant(beds), gap = Math.sqrt(each), cols = tall ? (beds.length > 2 ? 2 : 1) : Math.min(4, beds.length), space = 9;
  const size = beds.map((b) => { const m2 = Math.max(40, b.acres * M2), w = Math.sqrt(m2 * 1.5); return { w, h: m2 / w }; });
  const rings: P[][] = [];
  let y = 0;
  for (let i = 0; i < beds.length; i += cols) {
    const row = size.slice(i, i + cols), high = Math.max(...row.map((s) => s.h));
    let x = 0;
    for (const s of row) { rings.push([[x, y], [x + s.w, y], [x + s.w, y - s.h], [x, y - s.h]]); x += s.w + space; }
    y -= high + space * 1.6;
  }
  const all = rings.flatMap((r) => r.map(([a, b]) => to(a, b)));
  const lo = [Math.min(...all.map((a) => a[0])), Math.min(...all.map((a) => a[1]))] as P, hi = [Math.max(...all.map((a) => a[0])), Math.max(...all.map((a) => a[1]))] as P;
  const k = Math.min(box.w / (hi[0] - lo[0]), box.h / (hi[1] - lo[1]), 7);
  const ox = box.x + (box.w - (hi[0] - lo[0]) * k) / 2 - lo[0] * k, oy = box.y + (box.h - (hi[1] - lo[1]) * k) / 2 - lo[1] * k;
  const at = (a: number, b: number): P => { const [p, q] = to(a, b); return [ox + p * k, oy + q * k]; };
  const fields = beds.map(({ plot: p }, i) => {
    const r = rings[i]!, rnd = seeded(code(p.id)), tallness = (p.crop === "rest" ? 0.9 : p.crop === "ready" ? 6.2 : 1.8 + p.grown * 4) * k * Math.min(2.2, gap / 3.16);
    const plants: Farm["fields"][number]["plants"] = [];
    for (let b = r[2]![1] + gap / 2; b < r[0]![1]; b += gap) for (let a = r[0]![0] + gap / 2; a < r[1]![0]; a += gap) {
      const [x, y2] = at(a + (rnd() - 0.5) * gap * 0.28, b + (rnd() - 0.5) * gap * 0.28);
      plants.push({ x, y: y2, h: tallness * (0.86 + rnd() * 0.28), s: rnd(), far: Math.hypot(a, b) / 130 });
    }
    plants.sort((a, b) => a.y - b.y);
    return { ...p, ring: r.map(([a, b]) => at(a, b)), plants, centre: at((r[0]![0] + r[1]![0]) / 2, (r[0]![1] + r[2]![1]) / 2), top: Math.max(0, ...plants.slice(0, 40).map((q) => q.h)) };
  }).sort((a, b) => a.centre[1] - b.centre[1]);
  return { fields, others: [], canal: [[-999, -999], [-999, -998]], palms: [], k, at };
}
/** The recorded shapes when there are any, plain plots otherwise. A single field never grows larger than a plant still looks like a plant. */
export function lay(beds: Bed[], box: Box, tall: boolean): Farm {
  const known = beds.filter((b) => shaped(b.plot.id));
  if (!known.length) return layRow(beds, box, tall);
  const farm = layFarm(known.map((b) => b.plot), box, tall);
  const most = 7;
  if (farm.k <= most) return farm;
  const f = most / farm.k;
  return layFarm(known.map((b) => b.plot), { x: box.x + (box.w * (1 - f)) / 2, y: box.y + (box.h * (1 - f)) / 2, w: box.w * f, h: box.h * f }, tall);
}
/** Which field lies under a point. */
export function under(farm: Farm, x: number, y: number): string | null {
  for (const f of [...farm.fields].reverse()) { let c = false; const r = f.ring; for (let i = 0, j = r.length - 1; i < r.length; j = i, i += 1) { const [xi, yi] = r[i]!, [xj, yj] = r[j]!; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } if (c) return f.id; }
  return null;
}
