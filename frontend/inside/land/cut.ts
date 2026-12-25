/**
 * How marked fields are cut from the map and laid on a page. Sums only, no screen, so each can be tested on its own.
 *
 * Fields that lie side by side stay together, exactly as they lie. Fields far from each other would be specks on one map,
 * so each becomes a piece of its own, and the pieces are packed into the room there is. Every piece keeps north up and carries its own scale bar.
 */
export type LngLat = [lng: number, lat: number];
export type XY = [x: number, y: number];
export interface Box { x: number; y: number; w: number; h: number }
export interface Marked { id: string; ring: LngLat[]; acres: number }
export interface CutField { id: string; lnglat: LngLat[]; ring: XY[]; box: Box; acres: number }
export interface Piece { id: string; fields: CutField[]; box: Box; acres: number }
export interface Spot extends Box { k: number }

/** Metres east and south of a point. Good to a hand's width over a farm. */
export const metres = (o: LngLat) => { const e = 111_195 * Math.cos((o[1] * Math.PI) / 180); return (p: LngLat): XY => [(p[0] - o[0]) * e, (o[1] - p[1]) * 111_195]; };
export const boxOf = (points: XY[]): Box => { const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }; };
export const inRing = (r: XY[], x: number, y: number) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i, i += 1) { const [xi, yi] = r[i]!, [xj, yj] = r[j]!; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const toEdge = ([px, py]: XY, [ax, ay]: XY, [bx, by]: XY) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
/** Metres between two outlines; 0 when one reaches into the other. */
export function gapOf(a: XY[], b: XY[]): number {
  if (a.some(([x, y]) => inRing(b, x, y)) || b.some(([x, y]) => inRing(a, x, y))) return 0;
  let best = Infinity;
  for (const [p, q] of [[a, b], [b, a]] as const) for (const v of p) for (let i = 0; i < q.length; i += 1) best = Math.min(best, toEdge(v, q[i]!, q[(i + 1) % q.length]!));
  return best;
}
/** Everything that is linked, directly or through others. */
function linked<T extends object>(all: T[], near: (a: T, b: T) => boolean): T[][] {
  const left = [...all], out: T[][] = [];
  while (left.length) { const group = [left.shift()!]; for (let i = 0; i < group.length; i += 1) for (let j = left.length - 1; j >= 0; j -= 1) if (near(group[i]!, left[j]!)) group.push(left.splice(j, 1)[0]!); out.push(all.filter((x) => group.includes(x))); }
  return out;
}

/** Together while the ground between them is narrower than the fields themselves, and never more than 250 m. */
export function piecesOf(marked: Marked[]): Piece[] {
  const side = (m: Marked) => Math.sqrt(m.acres * 4046.86);
  const near = (a: Marked, b: Marked) => { const to = metres(a.ring[0]!), [x, y] = to(b.ring[0]!); return Math.hypot(x, y) < 20_000 && gapOf(a.ring.map(to), b.ring.map(to)) <= Math.min(250, Math.max(30, 0.45 * (side(a) + side(b)))); };
  return linked(marked, near).map((group) => {
    const to = metres(group[0]!.ring[0]!);
    const fields = group.map((m): CutField => { const ring = m.ring.map(to); return { id: m.id, lnglat: m.ring, ring, box: boxOf(ring), acres: m.acres }; });
    return { id: group.map((m) => m.id).join("+"), fields, box: boxOf(fields.flatMap((f) => f.ring)), acres: group.reduce((a, m) => a + m.acres, 0) };
  });
}

/** Neighbouring land, up to three kilometres apart, shares one village name and one forecast. */
export interface Where<T> { id: string; at: LngLat; lands: T[]; acres: number }
export const middle = (ring: LngLat[]): LngLat => [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
export function placesOf<T extends Marked>(marked: T[]): Where<T>[] {
  return linked(marked, (a, b) => apart(middle(a.ring), middle(b.ring)) < 3000).map((lands) => ({ id: lands[0]!.id, at: middle(lands.map((l) => middle(l.ring))), lands, acres: lands.reduce((a, l) => a + l.acres, 0) })).sort((a, b) => b.acres - a.acres);
}
/** Metres between two places, over any distance. */
export const apart = (a: LngLat, b: LngLat) => { const r = Math.PI / 180, s = Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2; return 12_742_000 * Math.asin(Math.sqrt(s)); };

/**
 * Lays pieces out in rows, as large as the room allows. One scale for all while they are of like size; when one is many times
 * larger, the small ones are drawn larger than they would be, so that no field becomes a speck. `head` and `foot` keep room for names.
 */
export function pack(sizes: { w: number; h: number }[], room: Box, o: { gap: number; head: number; foot: number; least: number; most: number }): Spot[] {
  if (!sizes.length) return [];
  const size = sizes.map((s) => Math.max(1, s.w, s.h)), ratio = Math.max(...size) / Math.min(...size), power = ratio > 2.2 ? Math.log(2.2) / Math.log(ratio) : 1;
  const unit = sizes.map((s, i) => { const q = size[i]! ** (power - 1); return { w: Math.max(1, s.w) * q, h: Math.max(1, s.h) * q, q }; });
  const wide = (i: number, f: number) => Math.max(o.least, unit[i]!.w * f);
  const rows = (f: number, limit: number) => { const out: number[][] = [[]]; let x = 0; unit.forEach((_, i) => { const w = wide(i, f); if (out.at(-1)!.length && x + o.gap + w > limit) { out.push([]); x = 0; } x += (out.at(-1)!.length ? o.gap : 0) + w; out.at(-1)!.push(i); }); return out; };
  const width = (r: number[], f: number) => r.reduce((a, i) => a + wide(i, f), 0) + o.gap * (r.length - 1), high = (r: number[], f: number) => Math.max(...r.map((i) => unit[i]!.h * f)) + o.head + o.foot;
  const fits = (rs: number[][], f: number) => rs.every((r) => width(r, f) <= room.w + 0.5) && rs.reduce((a, r) => a + high(r, f), 0) <= room.h + 0.5;
  let lo = 0, hi = o.most / Math.min(...unit.map((u) => u.q));
  for (let i = 0; i < 40; i += 1) { const f = (lo + hi) / 2; if (fits(rows(f, room.w), f)) lo = f; else hi = f; }
  const f = Math.max(lo, 1e-3);
  let best = rows(f, room.w);
  // the same number of rows, as even as they can be
  for (let l = 0, h = room.w, i = 0; i < 24; i += 1) { const mid = (l + h) / 2, r = rows(f, mid); if (r.length <= best.length && fits(r, f)) { best = r; h = mid; } else l = mid; }
  let y = room.y + Math.max(0, (room.h - best.reduce((a, r) => a + high(r, f), 0)) / 2);
  const out: Spot[] = [];
  for (const r of best) {
    const base = y + high(r, f) - o.foot;
    let x = room.x + (room.w - width(r, f)) / 2;
    for (const i of r) { const w = unit[i]!.w * f, h = unit[i]!.h * f, col = wide(i, f); out[i] = { x: x + (col - w) / 2, y: base - h, w, h, k: f * unit[i]!.q }; x += col + o.gap; }
    y += high(r, f);
  }
  return out;
}
/** One field alone, as large as it fits. */
export function alone(box: Box, room: Box, most: number): Spot { const k = Math.min(room.w / Math.max(1, box.w), room.h / Math.max(1, box.h), most); return { x: room.x + (room.w - box.w * k) / 2, y: room.y + (room.h - box.h * k) / 2, w: box.w * k, h: box.h * k, k }; }

/** A round number of metres whose line is easy to read. */
export function scaleBar(k: number): { m: number; px: number } { const m = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((n) => n * k >= 34) ?? 10_000; return { m, px: m * k }; }

export interface SignAt { id: string; x: number; y: number; /** how far the stem stands from the middle of the sign */ stem: number; shut: boolean; /** it stands on its own field, so it needs no stem */ on: boolean }
/** `own` is the field itself, `others` the ground a name should leave free. */
export interface Named { id: string; x: number; y: number; w: number; h: number; own?: Box; others?: Box[] }
/** Names stand above their fields and never on each other; where that would hide a neighbour, on the field itself. One that finds no free place becomes a dot that opens when pointed at. */
export function placeSigns(all: Named[], room: { w: number; h: number }): SignAt[] {
  const over = (b: Box, t: Box) => Math.max(0, Math.min(b.x + b.w, t.x + t.w) - Math.max(b.x, t.x)) * Math.max(0, Math.min(b.y + b.h, t.y + t.h) - Math.max(b.y, t.y));
  const taken: Box[] = [], hits = (b: Box) => b.x < 4 || b.x + b.w > room.w - 4 || b.y < 4 || taken.some((t) => b.x < t.x + t.w + 5 && b.x + b.w + 5 > t.x && b.y < t.y + t.h + 5 && b.y + b.h + 5 > t.y);
  return [...all].sort((a, b) => a.y - b.y).map((s) => {
    const edge = Math.max(4 - (s.x - s.w / 2), Math.min(0, room.w - 4 - (s.x + s.w / 2)));
    const above = { x: s.x + edge - s.w / 2, y: s.y - 17 - s.h, w: s.w, h: s.h }, own = s.own;
    if (own && own.h > s.h * 2 && own.w > s.w * 0.7 && s.others?.some((o) => over(above, o) > 0.12 * s.w * s.h)) {
      const b = { x: own.x + own.w / 2 - s.w / 2, y: own.y + own.h * 0.5 - s.h / 2, w: s.w, h: s.h };
      if (!hits(b)) { taken.push(b); return { id: s.id, x: own.x + own.w / 2, y: b.y + s.h + 17, stem: 0, shut: false, on: true }; }
    }
    for (const dx of [edge, -s.w * 0.36, s.w * 0.36]) for (const up of [0, s.h + 7]) { const b = { x: s.x + dx - s.w / 2, y: s.y - 17 - s.h - up, w: s.w, h: s.h }; if (Math.abs(dx) <= s.w * 0.46 && !hits(b)) { taken.push(b); return { id: s.id, x: s.x + dx, y: s.y - up, stem: -dx, shut: false, on: false }; } }
    taken.push({ x: s.x - 9, y: s.y - 26, w: 18, h: 18 });
    return { id: s.id, x: s.x, y: s.y, stem: 0, shut: true, on: false };
  });
}
