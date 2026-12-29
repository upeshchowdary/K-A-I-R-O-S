/** What the search shows: names that begin with the words typed, then names that hold them, then pages known by such a word. Without words, the first pages of the menu. */
export function found<T extends { name: string; also: string }>(all: T[], q: string): T[] {
  const w = q.trim().toLowerCase().replace(/\s+/g, " "); if (!w) return all.slice(0, 8);
  const rank = (r: T) => { const n = r.name.toLowerCase(), a = ` ${r.also.toLowerCase()}`; return n.startsWith(w) ? 0 : n.includes(w) ? 1 : a.includes(` ${w}`) ? 2 : a.includes(w) && w.length > 3 ? 3 : 9; };
  return all.map((r) => [rank(r), r] as const).filter(([n]) => n < 9).sort((x, y) => x[0] - y[0]).map(([, r]) => r).slice(0, 9);
}
