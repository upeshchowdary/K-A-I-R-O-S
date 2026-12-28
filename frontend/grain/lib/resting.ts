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
