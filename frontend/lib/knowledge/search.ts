/**
 * Search that understands how a farmer asks: crop names in several spellings, the problem, and
 * the time of the season ("storing gram", "before harvest", "leaf curl").
 */
import { PRACTICES } from "./library";
import { rung } from "./ladder";
import type { CropTag, Practice, StageTag, Strength } from "./types";

export interface Filters { q?: string; crop?: CropTag | "all"; stage?: StageTag | "all"; strength?: Strength | "all"; verdict?: Practice["verdict"] | "all" }

/** longer phrases first, so "before harvest" is not read as "harvest" */
const STAGE_WORDS: [RegExp, StageTag[]][] = [
  [/\b(after|post)[ -]?harvest(ing)?\b/g, ["storage", "harvest"]],
  [/\b(before|pre)[ -]?harvest(ing)?\b|\bnear(ing)? harvest\b/g, ["harvest", "ripening"]],
  [/\b(before|pre)[ -]?(sowing|planting|transplanting|season)\b/g, ["before-sowing"]],
  [/\b(before|pre)[ -]?(sale|selling)\b/g, ["harvest"]],
  [/\b(storing|storage|store|stored|godown)\b/g, ["storage"]],
  [/\b(harvest(ing)?|picking|threshing)\b/g, ["harvest"]],
  [/\b(sowing|sow)\b/g, ["before-sowing"]],
  [/\b(nursery|seedlings?|narumadi)\b/g, ["nursery", "before-sowing"]],
  [/\b(flowering|flowers?|pegging|podding)\b/g, ["flowering"]],
  [/\b(tillering|transplanted)\b/g, ["early"]],
];
const PULSES: CropTag[] = ["chickpea", "blackgram", "greengram", "redgram"];
const CROP_WORDS: [RegExp, CropTag[]][] = [
  [/\b(black ?gram|urad|minumulu|minapa)\b/g, ["blackgram"]], [/\b(green ?gram|moong|mung|pesalu|pesara)\b/g, ["greengram"]],
  [/\b(red ?gram|tur|toor|arhar|kandi|kandulu|pigeon ?pea)\b/g, ["redgram"]], [/\b(bengal ?gram|chick ?pea|chana|senaga|senagalu)\b/g, ["chickpea"]],
  [/\b(gram|grams|pulses?|dal|pappu)\b/g, PULSES], [/\b(paddy|rice|vari|dhan)\b/g, ["paddy"]],
  [/\b(chill?i(es)?|chilly|mirchi|mirapa|mirapakaya)\b/g, ["chilli"]], [/\b(cotton|patti|pathi)\b/g, ["cotton"]],
  [/\b(ground ?nuts?|peanuts?|verusenaga|palli)\b/g, ["groundnut"]], [/\b(maize|corn|mokka ?jonna|makka)\b/g, ["maize"]],
  [/\b(turmeric|pasupu|haldi)\b/g, ["turmeric"]], [/\b(tomato(es)?|tamata)\b/g, ["tomato"]], [/\b(bananas?|arati)\b/g, ["banana"]], [/\b(mango(es)?|mamidi)\b/g, ["mango"]],
];
const STOP = new Set("a an and are as at be by can do does for from get give have how i in is it me my of on or our should tell that the their to use using what when where which why will with work works really good best help crop crops field farm about please control controlling manage managing prevent protect protecting stop reduce avoid treat cure kill save keep against problem problems attack attacked attacking lot too much many some not no need want without there was were has had if now this these am tell way ways advice".split(" "));
/** say what kind of trouble, not which: they count only when nothing more exact was typed */
const SOFT = new Set("pest pests insect insects disease diseases worm worms".split(" "));
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim();

export interface Understood { crops: CropTag[]; stages: StageTag[]; words: string[] }
export function understand(q: string): Understood {
  let rest = ` ${norm(q)} `;
  const crops = new Set<CropTag>(), stages = new Set<StageTag>();
  for (const [re, tags] of CROP_WORDS) rest = rest.replace(re, () => { tags.forEach((t) => crops.add(t)); return " "; });
  for (const [re, tags] of STAGE_WORDS) rest = rest.replace(re, () => { tags.forEach((t) => stages.add(t)); return " "; });
  const words = norm(rest).split(/[\s-]+/).filter((w) => w.length > 1 && !STOP.has(w)), exact = words.filter((w) => !SOFT.has(w));
  return { crops: [...crops], stages: [...stages], words: exact.length ? exact : words };
}

/** one letter wrong, missing, extra or swapped still finds the word (from five letters up) */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
const stem = (w: string) => (w.length > 4 ? w.replace(/(ing|ies|es|s|ed)$/, "") : w);
const hit = (w: string, text: string[]) => { const s = stem(w); return text.some((t) => t.startsWith(s) || near(w, t)); };

interface Doc { p: Practice; title: string[]; words: string[]; phrases: string; body: string[] }
const split = (s: string) => norm(s).split(/[\s-]+/);
const DOCS: Doc[] = PRACTICES.map((p) => ({
  p, title: split(p.title), words: split(p.words.join(" ")), phrases: norm([p.title, ...p.words].join(" | ")),
  body: split([p.answer.t, ...p.findings.map((f) => f.t), ...p.steps.map((s) => s.t), ...p.dont.map((d) => d.t), ...p.risks.map((r) => r.t)].join(" ")),
}));

function score(d: Doc, u: Understood, phrase: string): number {
  const { p } = d;
  let s = 0;
  if (u.crops.length) {
    if (u.crops.some((c) => p.crops.includes(c))) s += 10 / Math.max(1, p.crops.filter((c) => c !== "all").length ** 0.3);
    else if (p.crops.includes("all")) s += 2;
    else return 0;
  }
  if (u.stages.length) {
    if (u.stages.some((t) => p.stages.includes(t))) s += p.stages.includes(u.stages[0]!) ? 7 : 5;
    else if (!u.words.length) return 0;
  }
  if (u.words.length) {
    let matched = 0;
    for (const w of u.words) {
      const v = hit(w, d.title) ? 6 : hit(w, d.words) ? 5 : hit(w, d.body) ? 1.5 : 0;
      if (v) matched++;
      s += v;
    }
    // what was typed must be about this card, or it is noise: every word of a short question, most of a long one
    if (matched < (u.words.length < 3 ? u.words.length : Math.ceil(u.words.length * 0.6))) return 0;
    if (phrase.includes(" ") && d.phrases.includes(phrase)) s += 8;
  }
  return s;
}

const passes = (p: Practice, f: Filters) =>
  (!f.crop || f.crop === "all" || p.crops.includes(f.crop) || p.crops.includes("all")) &&
  (!f.stage || f.stage === "all" || p.stages.includes(f.stage) || p.stages.includes("anytime")) &&
  (!f.strength || f.strength === "all" || p.strength === f.strength) &&
  (!f.verdict || f.verdict === "all" || p.verdict === f.verdict);

/** cards for the filters, best match first; without a query, the strongest proof first */
export function searchPractices(f: Filters = {}): Practice[] {
  const q = norm(f.q ?? "");
  if (!q && f.q?.trim()) return []; // only signs were typed
  if (!q) return PRACTICES.filter((p) => passes(p, f)).sort((a, b) => rung(b.strength) - rung(a.strength));
  const u = understand(q);
  if (!u.crops.length && !u.stages.length && !u.words.length) return [];
  const phrase = u.words.join(" ");
  return DOCS.filter((d) => passes(d.p, f)).map((d) => ({ p: d.p, s: score(d, u, phrase) })).filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || rung(b.p.strength) - rung(a.p.strength)).map((x) => x.p);
}
