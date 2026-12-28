/**
 * Two devices wrote while apart. Joins them entry by entry: `was` is the last copy both had, `mine` this device's, `theirs` the server's.
 * What only one side changed is taken from that side; what one side added stays; what one side removed goes, unless the other changed it since.
 * If both changed the very same value, this device's stands: it is the one in the farmer's hand.
 */
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true; if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isObj(a) && isObj(b)) { const k = Object.keys(a).filter((x) => a[x] !== undefined), l = Object.keys(b).filter((x) => b[x] !== undefined); return k.length === l.length && k.every((x) => same(a[x], b[x])); } return false;
};
const idOf = (x: unknown) => (isObj(x) && typeof x.id === "string" ? x.id : typeof x === "string" ? x : null);
const listed = (x: unknown): x is unknown[] => Array.isArray(x) && x.every((e) => idOf(e) !== null) && new Set(x.map(idOf)).size === x.length;

/** Lists the pages refuse when they grow longer than this (lib/store, inside/supply/store, inside/trade/store). One entry too many would make the page drop the whole list. */
const LONGEST: Record<string, number> = { ledger: 2000, own: 40, checks: 60, quotes: 60, mine: 40, slips: 40, mandis: 12, jobs: 30, episodes: 15 };

function lists(was: unknown[], mine: unknown[], theirs: unknown[], most: number): unknown[] {
  const at = (l: unknown[]) => new Map(l.map((x) => [idOf(x)!, x])), w = at(was), m = at(mine), t = at(theirs), out: unknown[] = [];
  const pick = (id: string) => { const a = w.get(id), b = m.get(id), c = t.get(id); if (b === undefined) return a === undefined || !same(c, a) ? c : undefined; if (c === undefined) return a === undefined || !same(b, a) ? b : undefined; return join(a, b, c); };
  // the other device's new entries go to the end where new ones are added, front or back
  const front = theirs.length > 0 && was.length > 0 && !w.has(idOf(theirs[0])!) && w.has(idOf(theirs.at(-1))!), extra = theirs.filter((x) => !m.has(idOf(x)!));
  for (const x of front ? [...extra, ...mine] : [...mine, ...extra]) { const v = pick(idOf(x)!); if (v !== undefined) out.push(v); }
  while (out.length > most) { const old = front ? out.findLastIndex((x) => w.has(idOf(x)!)) : out.findIndex((x) => w.has(idOf(x)!)); out.splice(old < 0 ? (front ? out.length - 1 : 0) : old, 1); }
  return out;
}
export function join(was: unknown, mine: unknown, theirs: unknown, key = ""): unknown {
  if (same(mine, was) || same(mine, theirs)) return theirs; if (same(theirs, was)) return mine;
  if (listed(mine) && listed(theirs)) return lists(listed(was) ? was : [], mine, theirs, LONGEST[key] ?? Infinity);
  if (isObj(mine) && isObj(theirs)) {
    const w = isObj(was) ? was : {}, out: Obj = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) { const v = k in mine ? (k in theirs ? join(w[k], mine[k], theirs[k], k) : k in w && same(mine[k], w[k]) ? undefined : mine[k]) : k in w && same(theirs[k], w[k]) ? undefined : theirs[k]; if (v !== undefined) out[k] = v; }
    return out;
  }
  return mine;
}
const read = (x: string | null): unknown => { try { return x === null ? undefined : JSON.parse(x); } catch { return undefined; } };
/** The same for the text as it is stored. What cannot be read never wins over what can. */
export function joinText(was: string | null, mine: string | null, theirs: string | null): string | null {
  if (mine === was || mine === theirs) return theirs; if (theirs === was) return mine; if (mine === null || theirs === null) return mine ?? theirs;
  const m = read(mine), t = read(theirs); if (t === undefined) return mine; if (m === undefined) return theirs; return JSON.stringify(join(read(was), m, t));
}
