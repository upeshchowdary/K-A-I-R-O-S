/** The towns that head Andhra Pradesh's districts, found by name even with a slip in the spelling. */
import { AP_DISTRICTS } from "./apRegistry";
import type { SearchPlaceResult } from "./types";

const letters = (x: string) => x.toLowerCase().replace(/[^a-z]/g, "");
/** How many letters must change to turn one word into the other. */
function apart(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) row = row.reduce<number[]>((next, up, j) => { next.push(j === 0 ? i : Math.min(up + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))); return next; }, []);
  return row[b.length]!;
}
/** One wrong letter in a short name, two in a long one. Fewer than five letters are too little to guess from. */
export function townsLike(q: string): SearchPlaceResult[] {
  const w = letters(q);
  if (w.length < 5) return [];
  return AP_DISTRICTS.map((d) => ({ d, off: Math.min(apart(w, letters(d.hq)), letters(d.hq).startsWith(w) ? 0 : 9) }))
    .filter(({ off }) => off <= (w.length >= 8 ? 2 : 1))
    .sort((a, b) => a.off - b.off).slice(0, 2)
    .map(({ d }) => ({ id: d.id, kind: "place", label: d.hq, subtitle: `${d.name} district, Andhra Pradesh`, center: d.hqCenter, geojson: null, source: "Andhra Pradesh districts", inAgriculturalCoverage: true }));
}
