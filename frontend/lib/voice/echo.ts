/**
 * KAIROS hearing itself. On laptop speakers its own reply leaks back into the microphone,
 * gets transcribed, and was then answered as if the farmer had said it: the agent "doing
 * whatever it wants". A heard turn that mostly repeats what KAIROS said in the last few
 * seconds is dropped.
 */
const WINDOW_MS = 12_000;
type Said = { text: string; at: number };
let said: Said[] = [];

const words = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(w => [...w].length >= 2);
/** Character trigrams over the letters only: Telugu ASR spells an echoed word slightly differently. */
function grams(s: string): Set<string> {
  const t = s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
  const cs = [...t], out = new Set<string>();
  for (let i = 0; i + 3 <= cs.length; i++) out.add(cs.slice(i, i + 3).join(""));
  return out;
}

export function rememberSpoken(text: string, now = Date.now()): void {
  said = [...said.filter(s => now - s.at < WINDOW_MS), { text, at: now }];
}
export function forgetSpoken(): void { said = []; }

/** True when the heard text is mostly words or sounds KAIROS itself just said. */
export function isEcho(heard: string, now = Date.now()): boolean {
  const recent = said.filter(s => now - s.at < WINDOW_MS);
  if (!recent.length) return false;
  const pool = recent.map(s => s.text).join(" ");
  const w = words(heard);
  // A farmer answering a question reuses some of its words ("మొక్కజొన్న రేటు గుంటూరు"):
  // only a near-copy counts as an echo.
  if (w.length >= 3) {
    const mine = new Set(words(pool));
    if (w.filter(x => mine.has(x)).length / w.length >= 0.8) return true;
  }
  const g = grams(heard);
  if (g.size < 10) return false;
  const mine = grams(pool);
  let shared = 0;
  for (const x of g) if (mine.has(x)) shared++;
  return shared / g.size >= 0.8;
}
