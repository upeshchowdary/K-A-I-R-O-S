/**
 * Grains on a sheet, worked out once and then played by scroll.
 * Lengths are in grain lengths; x runs right, y up, z toward the reader. Nothing here knows about three.
 */
export interface Spot { x: number; y: number; yaw: number }
export interface Plan {
  /** Grains in all; those in no row are kept. */
  total: number;
  /** Where the loose grains may lie, and the ground the heading keeps clear. */
  field: { x0: number; x1: number; y0: number; y1: number };
  /** One row per cost: n places, left to right. */
  rows: Spot[][];
  /** Where what is left is gathered. */
  home: { x: number; y: number; r: number };
  /** How far a row travels when it is swept away. */
  away: number;
  /** Rows stand above the scatter (phones): take the uppermost grains first, so no row lands on loose ones. */
  above?: boolean;
  /** Everything already in its place, as one picture. */
  still?: boolean;
}
export interface Take { frames: number; n: number; /** x, y, yaw, roll for every grain in every frame. */ data: Float32Array; /** Row of each grain, or -1 for the ones kept. */ row: Int8Array; order: Int16Array }

/** Phases of the take, 0..1: five hands, then the sweep and the gathering. */
export const HAND = (k: number, rows: number) => { const w = 0.72 / rows; return [k * w, k * w + w * 0.94] as const; };
export const SWEEP = [0.76, 0.93] as const, GATHER = [0.78, 1] as const;

const C = [[-0.35, 0.07], [-0.17, 0.122], [0, 0.142], [0.17, 0.126], [0.35, 0.07]] as const;
const ease = (t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * t * (t * (t * 6 - 15) + 10); };
/** A hand starts quickly and slows as it lets go. */
const push = (t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return 1 - Math.pow(1 - ease(Math.pow(t, 0.82)), 1.25); };
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** A grain has no front for lying straight: turn by the shorter way to either end. */
const halfTurn = (a: number) => { a = turn(a); return a > Math.PI / 2 ? a - Math.PI : a < -Math.PI / 2 ? a + Math.PI : a; };

export function rehearse(plan: Plan, rnd: () => number, frames = 260): Take {
  const N = plan.total;
  const x = new Float64Array(N), y = new Float64Array(N), yaw = new Float64Array(N), roll = new Float64Array(N); const w = new Float64Array(N).fill(1);
  const f = plan.field, W = f.x1 - f.x0, H = f.y1 - f.y0;
  // loose scatter: thrown by hand, so it clumps in places and opens in others
  for (let i = 0; i < N; i++) {
    let bx = 0, by = 0, bd = -1;
    for (let k = 0; k < 7; k++) { const cx = f.x0 + rnd() * W, cy = f.y0 + rnd() * H; let d = 9; for (let j = 0; j < i; j++) d = Math.min(d, Math.hypot(cx - x[j]!, cy - y[j]!)); d *= 0.72 + rnd() * 0.56; if (d > bd) { bd = d; bx = cx; by = cy; } }
    x[i] = bx; y[i] = by; yaw[i] = rnd() * Math.PI * 2; roll[i] = (rnd() < 0.5 ? 0 : Math.PI) + (rnd() - 0.5) * 0.5;
  }
  const settle = (times: number) => {
    for (let q = 0; q < times; q++) for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      const dx = x[j]! - x[i]!, dy = y[j]! - y[i]!; if (dx * dx + dy * dy > 1.05) continue; if (w[i]! + w[j]! === 0) continue;
      const ci = Math.cos(yaw[i]!), si = Math.sin(yaw[i]!), cj = Math.cos(yaw[j]!), sj = Math.sin(yaw[j]!);
      for (const [a, ra] of C) for (const [b, rb] of C) {
        const ax = x[i]! + ci * a, ay = y[i]! + si * a, bx = x[j]! + cj * b, by = y[j]! + sj * b; let ex = bx - ax, ey = by - ay; const L = Math.hypot(ex, ey) || 1e-6, o = ra + rb - L; if (o <= 0) continue;
        ex /= L; ey /= L; const s = (o * 0.5) / (w[i]! + w[j]!), pi = s * w[i]!, pj = s * w[j]!;
        x[i]! -= ex * pi; y[i]! -= ey * pi; x[j]! += ex * pj; y[j]! += ey * pj;
        yaw[i]! -= ((ax - x[i]!) * ey - (ay - y[i]!) * ex) * pi * 5; yaw[j]! += ((bx - x[j]!) * ey - (by - y[j]!) * ex) * pj * 5;
      }
    }
  };
  settle(14);

  // which grains each hand takes: the nearest ones, and first of all those lying where the row has to go
  const row = new Int8Array(N).fill(-1); const goal: Spot[] = new Array(N); const rank = new Float64Array(N); const free = new Set(Array.from({ length: N }, (_, i) => i));
  plan.rows.forEach((r, k) => {
    const cx = r.reduce((a, s) => a + s.x, 0) / r.length, cy = r.reduce((a, s) => a + s.y, 0) / r.length, end = r.at(-1)!.x;
    const pick = [...free].map((i) => ({ i, d: plan.above ? -y[i]! + rnd() * 0.5 : Math.hypot((x[i]! - Math.max(cx, end - 1)) * 0.8, y[i]! - cy) - (Math.abs(y[i]! - cy) < 0.9 && x[i]! < end + 0.9 ? 40 : 0) })).sort((a, b) => a.d - b.d).slice(0, r.length).map((p) => p.i);
    pick.forEach((i) => { free.delete(i); row[i] = k; }); pick.sort((a, b) => x[a]! - x[b]!);
    pick.forEach((i, j) => { goal[i] = r[j]!; rank[i] = j / Math.max(1, r.length - 1); });
  });
  // the kept grains: a small loose handful, packed as grains pack when cupped hands let go
  const left = [...free].sort((a, b) => Math.atan2(y[a]! - plan.home.y, x[a]! - plan.home.x) - Math.atan2(y[b]! - plan.home.y, x[b]! - plan.home.x)); const spots: Spot[] = left.map((_, j) => { const r = plan.home.r * Math.sqrt((j + 0.6) / left.length), a = j * 2.39996; return { x: plan.home.x + Math.cos(a) * r * 1.16, y: plan.home.y + Math.sin(a) * r * 0.92, yaw: rnd() * Math.PI * 2 }; });
  const taken = new Set<number>(); left.forEach((i) => { let b = -1, bd = 1e9; spots.forEach((s, j) => { const d = Math.hypot(s.x - x[i]!, s.y - y[i]!); if (!taken.has(j) && d < bd) { bd = d; b = j; } }); taken.add(b); goal[i] = spots[b]!; rank[i] = rnd(); });

  if (plan.still) { frames = 1; for (let i = 0; i < N; i++) { x[i] = goal[i]!.x; y[i] = goal[i]!.y; yaw[i] = goal[i]!.yaw; w[i] = row[i]! < 0 ? 1 : 0; } settle(40); w.fill(0); }
  const data = new Float32Array(frames * N * 4); const from: Spot[] = Array.from({ length: N }, () => ({ x: 0, y: 0, yaw: 0 })); const begun = new Uint8Array(N); const swept = new Uint8Array(N); const px = new Float64Array(N), py = new Float64Array(N); const jig = Float64Array.from({ length: N }, () => rnd() - 0.5);
  for (let q = 0; q < frames; q++) {
    const t = plan.still ? 0 : q / (frames - 1); px.set(x); py.set(y);
    for (let i = 0; i < N; i++) {
      if (plan.still) break; const k = row[i]!; w[i] = 1; const g = goal[i]!;
      if (k >= 0 && t < SWEEP[0]) {
        const [a, b] = HAND(k, plan.rows.length); const lag = rank[i]! * 0.34 * (b - a), s = (t - a - lag) / ((b - a) * 0.66); if (s <= 0) continue;
        if (!begun[i]) { begun[i] = 1; from[i] = { x: x[i]!, y: y[i]!, yaw: yaw[i]! }; }
        const o = from[i]!, e = push(s), bow = Math.sin(Math.PI * e) * (0.35 * jig[i]! + 0.18); const dx = g.x - o.x, dy = g.y - o.y, L = Math.hypot(dx, dy) || 1, d = halfTurn(g.yaw - o.yaw);
        const tx = o.x + dx * e - (dy / L) * bow, ty = o.y + dy * e + (dx / L) * bow; w[i] = s >= 1 ? 0 : 0.18; const m = s >= 1 ? 1 : 0.55 + 0.45 * e; x[i]! += (tx - x[i]!) * m; y[i]! += (ty - y[i]!) * m; yaw[i]! += turn(o.yaw + d * ease(s * 1.15) + Math.sin(e * 9 + jig[i]! * 9) * 0.10 * (1 - e) - yaw[i]!) * m;
      } else if (k >= 0) {
        const s = (t - SWEEP[0] - k * 0.012 - (1 - rank[i]!) * 0.02) / (SWEEP[1] - SWEEP[0] - 0.08); if (s <= 0) { w[i] = 0; continue; }
        if (!swept[i]) { swept[i] = 1; from[i] = { x: x[i]!, y: y[i]!, yaw: yaw[i]! }; }
        const o = from[i]!, e = Math.pow(Math.min(1, s), 1.7); x[i] = o.x - plan.away * e; y[i] = o.y + jig[i]! * 1.4 * e; yaw[i] = o.yaw + jig[i]! * 2.6 * e; w[i] = 0.05;
      } else if (t > GATHER[0]) {
        const s = (t - GATHER[0]) / (GATHER[1] - GATHER[0]); if (!begun[i]) { begun[i] = 1; from[i] = { x: x[i]!, y: y[i]!, yaw: yaw[i]! }; }
        const e = push(Math.min(1, s * 1.12 - rank[i]! * 0.12)), o = from[i]!; const m = s > 0.9 ? 0 : 0.6; x[i]! += (o.x + (g.x - o.x) * e - x[i]!) * m; y[i]! += (o.y + (g.y - o.y) * e - y[i]!) * m; yaw[i]! += turn(o.yaw + halfTurn(g.yaw - o.yaw) * 0.45 * e - yaw[i]!) * m * 0.3;
      }
    }
    settle(4);
    for (let i = 0; i < N; i++) {
      // a grain pushed across its length rolls a little and slips a lot; let go, it falls back on its flat side
      const dx = q ? x[i]! - px[i]! : 0, dy = q ? y[i]! - py[i]! : 0, side = -dx * Math.sin(yaw[i]!) + dy * Math.cos(yaw[i]!), moving = Math.min(1, Math.hypot(dx, dy) * 30);
      roll[i]! += (side / 0.125) * 0.42; const flat = Math.round(roll[i]! / Math.PI) * Math.PI + jig[i]! * 0.36; roll[i]! += (flat - roll[i]!) * (q ? 0.16 * (1 - moving * 0.8) : 1);
      const o = (q * N + i) * 4; data[o] = x[i]!; data[o + 1] = y[i]!; data[o + 2] = yaw[i]!; data[o + 3] = roll[i]!;
    }
  }
  const order = new Int16Array(N); [...Array(N).keys()].sort(() => rnd() - 0.5).forEach((i, k) => { order[i] = k; });
  return { frames, n: N, data, row, order };
}
