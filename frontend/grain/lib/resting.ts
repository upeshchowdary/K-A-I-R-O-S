/** Two moments further apart than this many screens do not belong together. */
const FAR = 2.35;
type Free = readonly (readonly [number, number])[];

/** The finished moments on either side of `y`, or null where the page is to be left alone. Standing on one, it is neither side. */
function sides(y: number, all: number[], vh: number, free: Free) {
  if (free.some(([a, b]) => y > a + 3 && y < b - 3)) return null;
  const on = all.find((s) => Math.abs(s - y) <= 3), next = all.find((s) => s > y + 3), prev = all.findLast((s) => s < y - 3);
  return { on, next, prev, vh };
}
/** Where to go from `y`, or null to stay. A nudge of a few pixels is no wish to travel: it goes back to where it was. */
export function restFor(y: number, dir: number, all: number[], vh: number, from: number, free: Free = []): number | null {
  const s = sides(y, all, vh, free); if (!s || s.on !== undefined || s.next === undefined || s.prev === undefined || s.next - s.prev > FAR * vh) return null;
  if (Math.abs(y - from) < vh * 0.035) return Math.abs(s.prev - from) <= Math.abs(s.next - from) ? s.prev : s.next;
  return dir >= 0 ? s.next : s.prev;
}
/**
 * The wheel asks for `want` pixels from where the page stood (`from`). The answer is the finished moment that wish reaches, known at the first turn, so the page
 * sets off for it at once: one turn goes to the next one, a longer pull further. Null: nothing ahead, scroll as usual.
 */
export function aimFor(from: number, want: number, all: number[], vh: number, free: Free = []): number | null {
  const dir = Math.sign(want); if (!dir) return null;
  let at = from, to: number | null = null;
  for (;;) {
    if (free.some(([a, b]) => (dir > 0 ? at >= a - 3 && at < b - 3 : at > a + 3 && at <= b + 3))) return to;     // a stretch to be read freely begins here
    const next = dir > 0 ? all.find((s) => s > at + 3) : all.findLast((s) => s < at - 3); if (next === undefined || Math.abs(next - at) > FAR * vh) return to;
    // the first is reached by any wish; each one after it only when the wish goes a good part of the way there
    if (to !== null && Math.abs(want) < Math.abs(at - from) + Math.abs(next - at) * 0.35) return to;
    to = at = next;
  }
}
/**
 * The same question for a page that is on its way (`going`): nothing the hand asks for is thrown away. Pixels asked for beyond the last moment, where a stretch to be
 * read freely begins, are added to it, no further than the end of that stretch. A stretch that is left stops at its end first. Null: the page stands and nothing is ahead, scroll as usual.
 */
export function reach(from: number, want: number, all: number[], vh: number, free: Free, going: boolean): number | null {
  const dir = Math.sign(want), aim = aimFor(from, want, all, vh, free); if (!dir) return null;
  const base = aim ?? from, left = Math.abs(want) - Math.abs(base - from), open = free.find(([a, b]) => (dir > 0 ? base >= a - 3 && base < b - 3 : base > a + 3 && base <= b + 3));
  if (aim !== null && (!open || left <= 0)) return aim;
  const end = open && open[dir > 0 ? 1 : 0], past = end !== undefined && left >= Math.abs(end - base); if (past) return end;
  return aim !== null || going ? base + dir * left : null;
}
/**
 * Tells a new push from the rest of the last one. A wheel turns in single notches; a touch pad sends a long run of ever smaller steps after the fingers have left it.
 * New is what comes after a pause, or a run that had died down and swells again.
 */
export function pushes(pause = 90) {
  let last = -1e9, peak = 0, low = 0;
  return (now: number, size: number) => {
    const fresh = now - last > pause || (low < peak * 0.5 && size > 8 && size > low * 1.9); last = now;
    if (fresh || size >= peak) { peak = low = size; } else low = Math.min(low, size);
    return fresh;
  };
}
/** How tightly a way of this length is held: a long one takes a little longer, a short one is brisk. */
const hold = (leg: number, vh: number) => Math.min(8, Math.max(5.4, 8.3 - (leg / vh) * 1.25));
/** The speed a glide of `way` pixels may set off with. Any faster and it would swing past its end and come back. */
export const setOff = (way: number, speed: number, vh: number) => (Math.sign(speed) === Math.sign(way) ? Math.sign(way) * Math.min(Math.abs(speed), hold(Math.abs(way), vh) * Math.abs(way)) : 0);
/** One frame of the glide: a weight on a spring damped just enough never to swing past. It tightens on the way (`leg` is the whole way), so the page arrives instead of creeping in. */
export function glide(x: number, v: number, to: number, leg: number, vh: number, dt: number): [x: number, v: number] {
  const left = Math.min(1, Math.abs(x - to) / Math.max(1, leg)), s = hold(leg, vh) * (1 + (1 - left) ** 2), d = x - to, k = v + s * d, e = Math.exp(-s * dt);
  return [to + (d + k * dt) * e, (v - s * k * dt) * e];
}
