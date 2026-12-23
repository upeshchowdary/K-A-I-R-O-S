/** Camera for the delta flight. Plain math, so the ground marker and the still picture need no WebGL. Units: kilometres, x east, y up, z south. */
export type V3 = readonly [number, number, number];
export interface Shot { pos: V3; look: V3; /** degrees, positive leans right */ roll: number; /** vertical, degrees */ fov: number; /** lens shift in half screens: moves the subject, not the horizon */ sx: number; sy: number }
export interface View { pos: V3; right: V3; up: V3; fwd: V3; fx: number; fy: number; sx: number; sy: number; vp: number[] }
type Key = readonly [p: number, px: number, py: number, pz: number, lx: number, lz: number, roll: number, fov: number, sx: number, sy: number];

const WIDE: readonly Key[] = [
  [0.00, -13.4, 11.4, -10.6, -3.4, -4.2, 0.0, 30, 0.00, 0.00],
  [0.12, -12.2, 8.6, -10.0, -2.6, -3.5, 0.6, 30, 0.00, 0.00],
  [0.27, -10.4, 5.9, -9.0, -1.0, -2.0, 3.0, 30, 0.06, 0.00],
  [0.39, -8.0, 6.1, -7.0, 0.9, -0.2, 2.4, 30, 0.04, 0.00],
  [0.52, -4.6, 7.8, -2.2, 2.3, 2.0, -1.2, 30, 0.07, 0.00],
  [0.65, -2.2, 8.8, 1.1, 2.4, 3.7, -0.6, 30, 0.12, 0.00],
  [0.88, -1.4, 8.5, 1.5, 2.9, 4.0, 0.0, 30, 0.12, 0.00],
  [1.00, -0.8, 9.0, 2.0, 3.3, 4.4, 0.0, 30, 0.10, 0.00],
];
const TALL: readonly Key[] = [
  [0.00, -12.6, 12.4, -10.2, -3.8, -4.4, 0.0, 42, 0.00, 0.00],
  [0.12, -11.6, 9.6, -9.8, -3.2, -4.0, 0.6, 42, 0.00, 0.00],
  [0.27, -10.0, 7.0, -8.8, -2.6, -3.2, 2.2, 42, 0.00, 0.00],
  [0.39, -7.6, 7.2, -6.6, 0.2, -0.8, 1.6, 42, 0.00, 0.00],
  [0.52, -3.8, 8.4, -1.4, 2.2, 2.6, -0.8, 42, 0.00, 0.00],
  [0.65, -1.2, 9.2, 2.2, 2.4, 4.2, -0.4, 42, 0.00, 0.00],
  [0.88, -0.6, 8.8, 2.6, 2.7, 4.5, 0.0, 42, 0.00, 0.00],
  [1.00, 0.0, 9.3, 3.0, 3.0, 4.8, 0.0, 42, 0.00, 0.00],
];

/** One smooth path through the keys: Hermite, with each key's speed taken from its neighbours. */
export function shot(p: number, tall: boolean): Shot {
  const K = tall ? TALL : WIDE; const last = K.length - 1; let i = 0; while (i < last - 1 && p > K[i + 1]![0]) i++;
  const a = K[i]!, b = K[i + 1]!, z = K[Math.max(0, i - 1)]!, c = K[Math.min(last, i + 2)]!; const h = b[0] - a[0], t = Math.min(1, Math.max(0, (p - a[0]) / h)), t2 = t * t, t3 = t2 * t;
  const at = (k: number) => { const m0 = ((b[k]! - z[k]!) / (b[0] - z[0])) * h, m1 = ((c[k]! - a[k]!) / (c[0] - a[0])) * h; return (2 * t3 - 3 * t2 + 1) * a[k]! + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * b[k]! + (t3 - t2) * m1; };
  return { pos: [at(1), at(2), at(3)], look: [at(4), 0, at(5)], roll: at(6), fov: at(7), sx: at(8), sy: at(9) };
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const NEAR = 1, FAR = 900;

export function view(s: Shot, aspect: number): View {
  const fwd = unit(sub(s.look, s.pos)), r0 = unit(cross(fwd, [0, 1, 0])), u0 = cross(r0, fwd), q = (s.roll * Math.PI) / 180, c = Math.cos(q), n = Math.sin(q);
  const mixv = (a: V3, b: V3, x: number, y: number): V3 => [a[0] * x + b[0] * y, a[1] * x + b[1] * y, a[2] * x + b[2] * y];
  const right = mixv(r0, u0, c, -n), up = mixv(r0, u0, n, c); const fy = 1 / Math.tan((s.fov * Math.PI) / 360), fx = fy / aspect;
  const A = (FAR + NEAR) / (FAR - NEAR), B = (-2 * FAR * NEAR) / (FAR - NEAR);
  const rows = [mixv(right, fwd, fx, s.sx), mixv(up, fwd, fy, s.sy), mixv(fwd, fwd, A, 0), fwd] as const; const off = [0, 0, B, 0] as const;
  const vp: number[] = []; for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) { const R = rows[row as 0 | 1 | 2 | 3]; vp.push(col < 3 ? R[col as 0 | 1 | 2] : -dot(R, s.pos) + off[row as 0 | 1 | 2 | 3]); }
  return { pos: s.pos, right, up, fwd, fx, fy, sx: s.sx, sy: s.sy, vp };
}
/** World to screen, both axes -1..1, y up. */
export function project(v: View, w: V3): readonly [number, number] { const d = sub(w, v.pos), z = dot(d, v.fwd); return [(dot(d, v.right) * v.fx) / z + v.sx, (dot(d, v.up) * v.fy) / z + v.sy]; }
/** Screen to the ground: the plain first, then a few steps to meet a hill side. Null above the horizon. */
export function pick(v: View, x: number, y: number, height: (x: number, z: number) => number): V3 | null {
  const a = (x - v.sx) / v.fx, b = (y - v.sy) / v.fy; const d: V3 = [v.fwd[0] + v.right[0] * a + v.up[0] * b, v.fwd[1] + v.right[1] * a + v.up[1] * b, v.fwd[2] + v.right[2] * a + v.up[2] * b];
  if (d[1] > -0.02) return null; let t = -v.pos[1] / d[1]; for (let i = 0; i < 4; i++) t = (height(v.pos[0] + d[0] * t, v.pos[2] + d[2] * t) - v.pos[1]) / d[1];
  return [v.pos[0] + d[0] * t, v.pos[1] + d[1] * t, v.pos[2] + d[2] * t];
}
