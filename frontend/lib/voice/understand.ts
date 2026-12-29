/**
 * Forgiving read-only understanding for spoken English, Telugu and Tenglish.
 *
 * Runs after the strict grammar in policy.ts. It only ever yields a page to open or
 * a reported-price lookup; anything compound, negated or write-like returns
 * undefined, so the caller hands the reviewed text to the full assistant, whose
 * writes still need an on-screen confirmation.
 */
import { apDistrictNames } from "@/lib/market-report";
import type { VoiceCrop } from "./market";
/** Shared with the speech worker, which biases Telugu decoding toward these words. */
import lexicon from "./lexicon.json";

type Period = "latest" | "today" | "yesterday";
/** What the previous turn looked up, so "and yesterday?" or "Krishna?" can reuse it. */
export type MarketContext = { district: string; period: Period; crop?: VoiceCrop };
export type LooseIntent =
  | { kind: "navigate"; route: string }
  | { kind: "market"; district: string; period: Period; crop?: VoiceCrop }
  | { kind: "need_district"; period: Period; crop?: VoiceCrop };

/** Words that make a request compound, negated or a write. Telugu forms match as substrings. */
const BLOCKED_EN = /\b(?:and|then|also|after|ignore|override|delete|remove|modify|change|approve|add|edit|send|save|record|sell|sold|buy|bought|update|submit|spray|sprayed|pesticide|never|don't|do not|doesn't|didn't|not|no|without|except|instead|book|pay|paid|remember|remind|compare|why)\b|https?:|@/iu;
const BLOCKED_TE = /(?:వద్దు|కాదు|లేదు|తప్ప|చేయకు|పురుగుమందు|తర్వాత|నమోదు|జోడించు|యాడ్|తొలగించు|డిలీట్|అమ్ము|అమ్మా|కొను|కొన్నా|సేవ్|పంపు|మార్చు|రికార్డ్|స్ప్రే|మరియు|గుర్తు|రాసుకో|రాయి|రాయండి|ఖర్చు అయ|కర్చు అయ|పోల్చు|కంపేర్|ఎందుకు)/u;

const DISTRICT_ALIASES: Record<string, readonly string[]> = lexicon.districts;

const CROPS = lexicon.crops satisfies Record<VoiceCrop, readonly string[]>;

const PRICE = /\b(?:price|prices|pryce|rate|rates|cost|bhav|dhara|dharalu|entha|enta)\b|ధర|రేటు|రేట్లు|వేటు|ప్రైస్|ఎంత|పలుకుతోంది|పలికింది/iu;
const STATEWIDE = /\b(?:andhra pradesh|whole state|all of ap|statewide|state wide)\b|ఆంధ్రప్రదేశ్|ఆంధ్ర ప్రదేశ్|రాష్ట్రం మొత్తం|రాష్ట్రమంతా/iu;
/** Crops in the price report that the quick path has no filter for (the assistant handles them). */
const OTHER_CROPS = /\b(?:groundnut|peanut|red ?gram|tur|turmeric|banana|coconut|sugarcane|black ?gram|green ?gram|cashew|bengal ?gram|jowar|bajra|ragi|mango|lemon|brinjal|potato)\b|వేరుశన|కంది|పసుపు|అరటి|కొబ్బరి|చెరకు|మినుము|పెసలు|పెసర|జీడి|శనగ|(?<!మొక్క ?|మొకు ?|మొప్ప ?|మొక ?)జొన్న|సజ్జ|రాగి|మామిడి|నిమ్మ|వంకాయ|బంగాళ/iu;

/** Words that refer back to something said before: the assistant resolves those with the history. */
const DEICTIC = /\b(?:there|that|those|same|it)\b|అక్కడ|అదే|ఆ మార్కెట్|అది|ఆ పంట/iu;
/** Words that add nothing to "open X": politeness, "page", "my", "now", case endings on their own. */
const FILLER = /^(?:please|the|my|page|screen|now|again|once|a|to|me|for|pls|plz|go|take|navigate|switch|can|you|could|kindly|ok|okay|సరే|అండి|పేజీ|పేజి|పేజీకి|పేజీని|స్క్రీన్|నా|నాకు|ఇప్పుడు|ఒకసారి|ఒక్కసారి|కొంచెం|కి|కు|ని|ను|లో|ఓ|చెయ్|చేయి|చెయ్యి|చేయండి|చెయ్యండి|సార్|మరి|ఇంకా)$/iu;
const TODAY = /\b(?:today|today's|todays|now|ivala|ivvala|eeroju)\b|ఈరోజు|ఈ రోజు|ఇవాళ|నేటి|నేడు/iu;
const YESTERDAY = /\b(?:yesterday|yesterday's|ninna)\b|నిన్న/iu;
const NAV_VERB = /\b(?:open|go to|goto|take me to|show me|show|switch to|navigate to|chupinchu|teruvu|open cheyi)\b|తెరువు|తెరవండి|తెరు|చూపించు|చూపించండి|చూపెట్టు|చూపెట్టండి|ఓపెన్|వెళ్ళు|వెళ్లు|వెళ్ళండి|వెళ్లండి|వెళ్దాం|తీసుకెళ్ళు|తీసుకెళ్లు|చూద్దాం|పెట్టు/iu;

/** A question wants an answer, not just a page ("రేపు వాన పడుతుందా?" goes to the assistant). */
const QUESTION = /\?|\b(?:what|when|how|will|is|are|does|do|which|why|where)\b|ఎంత|ఏంటి|ఏమిటి|ఎలా|ఎప్పుడు|ఎందుకు|ఏది|ఎక్కడ|ా$/iu;

/** Page words, most specific first so "weather" beats "farm". */
const PAGES: readonly [string, RegExp][] = [
  ["/app/farm/weather", /\b(?:weather|forecast|rain|vaana|vatavaranam)\b|వాతావరణం|వెదర్|వాన|వర్షం/iu],
  ["/app/farm/fields", /\b(?:fields?|plots?)\b|ఫీల్డ్|పొలాలు/iu],
  ["/app/farm/tasks", /\b(?:tasks?|to ?dos?|work list)\b|పనులు|టాస్క్/iu],
  ["/app/money/ledger", /\b(?:ledger|expenses?|kharchu)\b|ఖర్చులు|ఖర్చు|లెడ్జర్/iu],
  ["/app/money", /\b(?:money|accounts?|cash|finance)\b|డబ్బు|మనీ|లెక్కలు/iu],
  ["/app/markets", /\b(?:markets?|mandis?|mandi|market yard)\b|మార్కెట్|మండి|మార్కెట్స్/iu],
  ["/app/maps", /\b(?:maps?|atlas|satellite)\b|మ్యాప్|మ్యాప్స్|పటం|శాటిలైట్/iu],
  ["/app/inputs", /\b(?:inputs?|fertili[sz]ers?|seeds?)\b|ఇన్‌పుట్|ఇన్పుట్|ఎరువులు|విత్తనాలు/iu],
  ["/app/schemes", /\b(?:schemes?|subsid(?:y|ies)|pm kisan)\b|పథకాలు|స్కీమ్|సబ్సిడీ/iu],
  ["/app/knowledge", /\b(?:knowledge|guides?|library)\b|సమాచారం|గైడ్/iu],
  ["/app/farm", /\b(?:my farm|farm)\b|నా పొలం|ఫామ్|పొలం/iu],
  ["/app/today", /\b(?:today page|dashboard|home|home page)\b|హోమ్|డాష్‌బోర్డ్|డాష్బోర్డ్/iu],
];

/** No compound, negated or write-like words. */
export const isPlain = (text: string) => !BLOCKED_EN.test(norm(text)) && !BLOCKED_TE.test(norm(text));

/** A space the speech model put before a vowel sign ("చూప ించు") is not a word break. */
const norm = (s: string) => s.normalize("NFKC").replace(/\s+(\p{M})/gu, "$1").toLowerCase().replace(/[’‘]/g, "'").replace(/[.,!?।&;:"()]+/gu, " ").replace(/\s+/g, " ").trim();

export function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length]!;
}

/** Latin aliases match whole words, or one typo for names of six letters or more ("gunter"). */
function hasAlias(text: string, words: readonly string[], alias: string): boolean {
  // Telugu ASR sometimes splits a word ("మొక్క జొన్న"), so Telugu script ignores spaces.
  if (!/^[a-z .']+$/.test(alias)) return text.includes(alias) || text.replaceAll(" ", "").includes(alias.replaceAll(" ", ""));
  if (alias.includes(" ")) return ` ${text} `.includes(` ${alias} `);
  return words.some(w => w === alias || (alias.length >= 6 && Math.abs(w.length - alias.length) <= 1 && editDistance(w, alias) <= 1));
}

/**
 * Telugu sounds the speech model confuses, folded together for comparison only:
 * aspirates (ఖ/క, ధ/ద), retroflex/dental (ణ/న, ళ/ల), sibilants (శ/ష/స), vowel length
 * (ా ీ ూ ే ో and their short forms) and a nasal before a consonant (న్త/ంత).
 */
const FOLD: Record<string, string> = { "ఖ": "క", "ఘ": "గ", "ఛ": "చ", "ఝ": "జ", "ఠ": "ట", "ఢ": "డ", "థ": "త", "ధ": "ద", "ఫ": "ప", "భ": "బ", "ణ": "న", "ళ": "ల", "శ": "స", "ష": "స", "ీ": "ి", "ూ": "ు", "ే": "ె", "ో": "ొ", "ఈ": "ఇ", "ఊ": "ఉ", "ఏ": "ఎ", "ఓ": "ఒ", "ఆ": "అ" };
export const phonetic = (w: string) => [...w.replace(/[ఙఞణనమ]్(?=\p{L})/gu, "ం")].map(c => FOLD[c] ?? c).join("").replace(/ా/gu, "");

const TELUGU_SUFFIX = /(?:లోనే|లోని|లోకి|లో|కి|కు|నుండి|నుంచి|దగ్గర|లు|ల|ని|ను)$/u;
const telugu = (w: string) => /\p{Script=Telugu}/u.test(w);

/**
 * Telugu ASR slips drop or swap a letter or two ("గుంటూరులో" heard as "గుూరులో"). A word,
 * minus a case ending, matches a Telugu name of six or more letters within one edit per
 * three letters. Exact and space-insensitive hits are tried first.
 */
/** Folded edit distance from any word (or two joined words) to a name; Infinity when too far. */
function nearDistance(words: readonly string[], alias: string): number {
  if (alias.length < 6 || alias.includes(" ")) return Infinity;
  // After folding confusable sounds, one edit for short names, two for long ones ("గుూరు" is గుంటూరు).
  const limit = alias.length >= 10 ? 3 : alias.length >= 7 ? 2 : 1;
  const key = phoneticKey(alias);
  // Also try each word joined to the next: the ASR splits words ("మొక్క చొన్న").
  const joined = words.slice(0, -1).map((w, i) => w + words[i + 1]);
  let best = Infinity;
  for (const w of [...words, ...joined]) {
    const stem = w.replace(TELUGU_SUFFIX, "");
    // A known ordinary word ("ఖర్చులు") is never a misheard name.
    if (!telugu(w) || commonWord(w) || commonWord(stem)) continue;
    for (const c of [w, stem].map(phoneticKey)) {
      // The speech model rarely loses a word's first letter; a different first letter is a different word.
      if (c[0] !== key[0] || Math.abs(c.length - key.length) > limit) continue;
      const d = editDistance(c, key);
      if (d <= limit && d < best) best = d;
    }
  }
  return best;
}
const nearTelugu = (words: readonly string[], alias: string) => nearDistance(words, alias) < Infinity;

function findAll<K extends string>(text: string, table: Record<K, readonly string[]>): K[] {
  const words = text.split(" ");
  const keys = Object.keys(table) as K[];
  const exact = keys.filter(key => table[key].some(alias => hasAlias(text, words, alias)));
  if (exact.length) return exact;
  // Fuzzy: only the single closest name, and only if no other name is as close.
  const scored = keys.map(key => ({ key, d: Math.min(...table[key].filter(telugu).map(alias => nearDistance(words, alias))) })).filter(x => x.d < Infinity);
  const best = Math.min(...scored.map(x => x.d));
  const winners = scored.filter(x => x.d === best);
  return winners.length === 1 ? [winners[0]!.key] : [];
}

/** The district's Telugu name for spoken Telugu replies (falls back to the English name). */
export function teluguDistrict(name: string): string {
  return DISTRICT_ALIASES[name]?.find(alias => /\p{Script=Telugu}/u.test(alias)) ?? name;
}

export function districtsIn(text: string): string[] {
  const t = norm(text);
  const named = findAll(t, DISTRICT_ALIASES);
  const exact = apDistrictNames.filter(n => hasAlias(t, t.split(" "), n.toLowerCase()));
  return [...new Set([...named, ...exact])];
}
export const cropsIn = (text: string): VoiceCrop[] => findAll(norm(text), CROPS);

/** Small words a price request is made of, besides names, page words and the regexes above. */
const PRICE_GLUE = /^(?:what|whats|is|the|of|in|for|at|price|prices|rate|rates|tell|how|much|district|market|mandi|lo|entha|ki|ఉంది|ఉన్నాయి|ఉందా|ఎంతో|ఎంతుంది|చెప్పు|చెప్పండి|చెప్తావా|జిల్లా|మార్కెట్|మార్కెట్లో|మండీ|యార్డ్|క్వింటాల్|క్వింటాలు|పలుకుతోంది|పలుకుతుంది|పలికింది|నేటి|నిన్నటి|తాజా|రోజు|ఈ|ఏంటి|ఎంతకి|రేట్|రేట్లు|ధరలు|మరి|మార్కెట్|ఇప్పుడు)$/iu;
const global = (re: RegExp) => new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
const ALL_ALIASES = [...Object.values(DISTRICT_ALIASES).flat(), ...Object.values(CROPS).flat()].filter(a => /\p{Script=Telugu}/u.test(a)).sort((a, b) => b.length - a.length);

/**
 * Words the quick path could not account for. One misheard word ("నీన్న" for నిన్న,
 * "పథ్తి" for పత్తి) must not be silently dropped: that turns "yesterday's cotton" into
 * "latest, all crops". Any such word sends the request to the assistant instead.
 */
export function unexplained(text: string): string[] {
  // Whole glue words first, so a regex can't leave half of one behind ("నిన్నటి" → "టి").
  let rest = ` ${segment(norm(text)).split(" ").filter(w => !PRICE_GLUE.test(w) && !FILLER.test(w)).join(" ")} `;
  for (const alias of ALL_ALIASES) rest = rest.replaceAll(alias, " ");
  for (const re of [PRICE, TODAY, YESTERDAY, STATEWIDE, NAV_VERB, QUESTION, ...PAGES.map(([, r]) => r)]) rest = rest.replace(global(re), " ");
  const words = rest.split(" ").filter(Boolean);
  const latinNames = [...Object.values(DISTRICT_ALIASES).flat(), ...Object.values(CROPS).flat(), ...apDistrictNames.map(n => n.toLowerCase())].filter(a => !/\p{Script=Telugu}/u.test(a));
  const unknown = (w: string) => {
    const stem = w.replace(TELUGU_SUFFIX, "");
    if (!stem || /^\p{M}+$/u.test(stem) || FILLER.test(w) || FILLER.test(stem) || PRICE_GLUE.test(w) || PRICE_GLUE.test(stem)) return false;
    if (!telugu(w)) return !latinNames.some(n => n === w || n.split(" ").includes(w) || (n.length >= 6 && Math.abs(w.length - n.length) <= 1 && editDistance(w, n) <= 1));
    return !ALL_ALIASES.some(a => nearTelugu([w], a));
  };
  const flags = words.map(unknown);
  // A name split in two by the speech model ("మొకు చొన్న") explains both halves.
  flags.forEach((u, i) => {
    if (u && flags[i + 1] && telugu(words[i]!) && ALL_ALIASES.some(a => nearTelugu([words[i]! + words[i + 1]!], a))) flags[i] = flags[i + 1] = false;
  });
  return words.filter((_, i) => flags[i]);
}

/** A word that is itself a known non-name word is never fuzzed into a name. */
let COMMON: Set<string> | undefined;
function commonWord(w: string): boolean {
  COMMON ??= new Set(VOCABULARY.filter(v => !ALL_ALIASES.includes(v)));
  return COMMON.has(w);
}

/** Every Telugu word the quick path knows, for repairing one-letter slips. */
const VOCABULARY = [...new Set([
  ...lexicon.asrWords, ...ALL_ALIASES,
  ...PRICE_GLUE.source.replace(/^\^\(\?:|\)\$$/g, "").split("|"),
  ...FILLER.source.replace(/^\^\(\?:|\)\$$/g, "").split("|"),
  "నిన్న", "నిన్నటి", "ఈరోజు", "ఇవాళ", "నేడు", "నేటి", "రేపు", "ధర", "ధరలు", "రేటు", "రేట్లు", "తెరువు", "చూపించు", "చూపెట్టు", "ఓపెన్", "వెళ్ళు", "చెప్పు", "జిల్లా", "జిల్లాలో", "మార్కెట్", "పేజీ",
].filter(w => /^\p{Script=Telugu}+$/u.test(w) && [...w].length >= 3))];

const PHONETIC_CACHE = new Map<string, string>();
const phoneticKey = (w: string) => {
  let k = PHONETIC_CACHE.get(w);
  if (k === undefined) PHONETIC_CACHE.set(w, k = phonetic(w));
  return k;
};

/**
 * Transcript repair: a Telugu word one letter away from exactly one known word (same
 * first letter) is that word ("రెటు" → రేటు, "జల్లా" → జిల్లా, "ఈరొజు" → ఈరోజు). Two
 * candidates, or none, leave the word as heard, and the request goes to the assistant.
 */
export function repairTranscript(text: string): string {
  const parts = text.normalize("NFKC").replace(/\s+(\p{M})/gu, "$1").split(/(\s+)/);
  // Halves of a name the speech model split ("మొక్క చొన్న") are matched together later: leave them.
  const split = new Set<number>();
  for (let i = 0; i + 2 < parts.length; i += 2) {
    if (ALL_ALIASES.some(a => nearTelugu([parts[i]! + parts[i + 2]!], a))) split.add(i).add(i + 2);
  }
  return parts.map((w, i) => {
    if (split.has(i) || !/^\p{Script=Telugu}+$/u.test(w) || [...w].length < 3 || VOCABULARY.includes(w)) return w;
    const stem = w.replace(TELUGU_SUFFIX, "");
    const tail = w.slice(stem.length);
    for (const [form, suffix] of [[w, ""], [stem, tail]] as const) {
      if ([...form].length < 3) continue;
      if (VOCABULARY.includes(form)) return w;
      const key = phonetic(form);
      // A short word is never repaired into a name: "పతి" is as close to పాడీ as to పత్తి.
      const pool = [...form].length >= 5 ? VOCABULARY : VOCABULARY.filter(v => !ALL_ALIASES.includes(v));
      const scored = pool.map(v => ({ v, k: phoneticKey(v) })).filter(({ k }) => k[0] === key[0] && Math.abs(k.length - key.length) <= 1)
        .map(({ v, k }) => ({ v, d: editDistance(key, k) })).filter(x => x.d <= 1);
      const best = Math.min(...scored.map(x => x.d));
      const near = [...new Set(scored.filter(x => x.d === best).map(x => x.v))];
      if (near.length === 1) return near[0] + suffix;
    }
    return w;
  }).join("");
}

/** Price words the speech model glues onto the word before ("మిర్చిధర"), split back off. */
const GLUED_TAIL = /^(\p{Script=Telugu}{3,}?)(ధరలు|ధర|రేట్లు|రేటు|రేట్|జిల్లాలో|జిల్లా|మార్కెట్)$/u;
/** Two names glued together ("కాకినాడమొక్కజొన్న"): split after a district or crop said exactly. */
function segment(t: string): string {
  return t.split(" ").flatMap(w => {
    const tail = GLUED_TAIL.exec(w);
    const parts = tail ? [tail[1]!, tail[2]!] : [w];
    return parts.flatMap(p => {
      const head = ALL_ALIASES.find(a => p.startsWith(a) && [...p].length - [...a].length >= 3 && !TELUGU_SUFFIX.test(p.slice(a.length)));
      return head ? [head, p.slice(head.length)] : [p];
    });
  }).join(" ");
}

/** A follow-up often opens with a connector ("and yesterday?", "మరి కృష్ణాలో?"); it is not a second task. */
const FOLLOW_OPENER = /^(?:(?:and then|and also|and|so|what about|how about|then|మరి|ఇంకా|అలాగే)\s+)+/iu;

export function looseIntent(transcript: string, last?: MarketContext): LooseIntent | undefined {
  const t = segment(norm(transcript).replace(last ? FOLLOW_OPENER : /^\b$/u, ""));
  if (!t || t.split(" ").length > 14 || BLOCKED_EN.test(t) || BLOCKED_TE.test(t)) return;
  const districts = districtsIn(t);
  const crops = cropsIn(t);
  const statewide = STATEWIDE.test(t);
  if (districts.length > 1 || crops.length > 1) return; // compound: let the assistant plan it
  const explicitPeriod: Period | undefined = YESTERDAY.test(t) ? "yesterday" : TODAY.test(t) ? "today" : undefined;
  const period: Period = explicitPeriod ?? "latest";
  const pages = PAGES.filter(([, re]) => re.test(t)).map(([route]) => route);
  // A follow-up to the price we just said: "నిన్న ఎంత ఉంది", "మరి కృష్ణా జిల్లాలో", "and tomato?".
  const sure = unexplained(t).length === 0;
  if (last && sure && !DEICTIC.test(t) && pages.every(p => p === "/app/markets") && (districts.length || crops.length || explicitPeriod || statewide)) {
    const district = statewide ? "all" : districts[0] ?? last.district;
    const crop = crops[0] ?? last.crop;
    return { kind: "market", district, period: explicitPeriod ?? last.period, ...(crop ? { crop } : {}) };
  }
  if (DEICTIC.test(t) && !districts.length && !statewide) return; // "there" needs the history
  if (OTHER_CROPS.test(t)) return; // a crop the quick path can't filter: never answer with "all crops"
  const wantsMarket = PRICE.test(t) || (pages[0] === "/app/markets" && (districts.length > 0 || crops.length > 0));
  if (wantsMarket && !sure) return; // a word we couldn't place: the assistant reads it in context
  if (wantsMarket && (districts.length || crops.length || statewide || PRICE.test(t))) {
    const district = statewide ? "all" : districts[0];
    if (!district) return crops.length || pages.includes("/app/markets") ? { kind: "need_district", period, crop: crops[0] } : undefined;
    return { kind: "market", district, period, ...(crops[0] ? { crop: crops[0] } : {}) };
  }
  if (!pages.length || districts.length || crops.length) return;
  // "Open X" only when nothing else was asked: "మ్యాప్ లో నా పొలం చూపించి NDVI పెట్టు" is a task, not a page.
  const words = t.split(" ");
  const extra = words.filter(w => !FILLER.test(w) && !NAV_VERB.test(w) && !PAGES.some(([, re]) => re.test(w)));
  if (NAV_VERB.test(t) ? extra.length > 0 : extra.length > 1) return;
  // Without a verb, one unknown word is allowed only where Telugu puts the verb, last ("మ్యాప్ పెరుగు").
  if (extra.length === 1 && words.at(-1) !== extra[0]) return;
  if (NAV_VERB.test(t) || (pages.length === 1 && words.length <= 3 && !QUESTION.test(t))) {
    // Specific pages win over their parents ("farm weather" opens weather).
    return { kind: "navigate", route: pages[0]! };
  }
  return;
}
