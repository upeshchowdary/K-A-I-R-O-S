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

type Period = "latest" | "today" | "yesterday";
export type LooseIntent =
  | { kind: "navigate"; route: string }
  | { kind: "market"; district: string; period: Period; crop?: VoiceCrop }
  | { kind: "need_district"; period: Period; crop?: VoiceCrop };

/** Words that make a request compound, negated or a write. Telugu forms match as substrings. */
const BLOCKED_EN = /\b(?:and|then|also|after|ignore|override|delete|remove|modify|change|approve|add|edit|send|save|record|sell|sold|buy|bought|update|submit|spray|sprayed|pesticide|never|don't|do not|doesn't|didn't|not|no|without|except|instead|book|pay|paid)\b|https?:|@/iu;
const BLOCKED_TE = /(?:వద్దు|కాదు|లేదు|తప్ప|చేయకు|పురుగుమందు|తర్వాత|నమోదు|జోడించు|యాడ్|తొలగించు|డిలీట్|అమ్ము|అమ్మా|కొను|కొన్నా|సేవ్|పంపు|మార్చు|రికార్డ్|స్ప్రే|మరియు)/u;

const DISTRICT_ALIASES: Record<string, readonly string[]> = {
  "Alluri Sitharama Raju": ["అల్లూరి", "alluri", "asr district"],
  Anakapalli: ["అనకాపల్లి", "anakapalle"],
  Ananthapuramu: ["అనంతపురం", "అనంతపూర్", "anantapur", "anantapuram", "ananthapur"],
  Annamayya: ["అన్నమయ్య", "rayachoti"],
  Bapatla: ["బాపట్ల"],
  Chittoor: ["చిత్తూరు", "chittor"],
  "Dr. B. R. Ambedkar Konaseema": ["కోనసీమ", "konaseema", "amalapuram", "అమలాపురం"],
  "East Godavari": ["తూర్పు గోదావరి", "తూర్పుగోదావరి", "east godavari", "rajahmundry", "రాజమండ్రి"],
  Eluru: ["ఏలూరు", "eluru", "ellore"],
  Guntur: ["గుంటూరు", "guntur"],
  Kakinada: ["కాకినాడ", "kakinada"],
  Krishna: ["కృష్ణా జిల్లా", "కృష్ణా", "machilipatnam", "మచిలీపట్నం", "krishna"],
  Kurnool: ["కర్నూలు", "కర్నూల్", "kurnool"],
  Markapuram: ["మార్కాపురం", "markapur"],
  Nandyal: ["నంద్యాల", "nandyal"],
  "Sri Potti Sriramulu Nellore": ["నెల్లూరు", "nellore"],
  NTR: ["ఎన్టీఆర్", "ntr district", "vijayawada", "విజయవాడ"],
  Palnadu: ["పల్నాడు", "palnad", "narasaraopet", "నరసరావుపేట"],
  "Parvathipuram Manyam": ["పార్వతీపురం", "parvathipuram", "parvatipuram"],
  Polavaram: ["పోలవరం", "polavaram"],
  Prakasam: ["ప్రకాశం", "prakasam", "ongole", "ఒంగోలు"],
  Srikakulam: ["శ్రీకాకుళం", "srikakulam"],
  "Sri Sathya Sai": ["సత్యసాయి", "sathya sai", "puttaparthi", "పుట్టపర్తి"],
  Tirupati: ["తిరుపతి", "tirupati", "tirupathi"],
  Visakhapatnam: ["విశాఖపట్నం", "విశాఖ", "వైజాగ్", "visakhapatnam", "vizag", "visakha"],
  Vizianagaram: ["విజయనగరం", "vizianagaram", "vizianagram"],
  "West Godavari": ["పశ్చిమ గోదావరి", "పశ్చిమగోదావరి", "west godavari", "bhimavaram", "భీమవరం"],
  "YSR Kadapa": ["కడప", "kadapa", "cuddapah", "ysr kadapa"],
};

const CROPS: Record<VoiceCrop, readonly string[]> = {
  maize: ["మొక్కజొన్న", "మక్కలు", "మక్క", "మేజ్", "maize", "maze", "corn", "makka"],
  paddy: ["వరిధాన్యం", "వరి", "ధాన్యం", "వడ్లు", "పాడీ", "paddy", "dhan", "vadlu", "vari"],
  tomato: ["టమాటా", "టమాట", "టమోటా", "టొమాటో", "tomato", "tomatoes", "tamata"],
  cotton: ["పత్తి", "కాటన్", "cotton", "patti", "pathi"],
  onion: ["ఉల్లిపాయ", "ఉల్లిగడ్డ", "ఉల్లి", "ఆనియన్", "onion", "onions", "ulli"],
  chilli: ["మిర్చి", "మిరపకాయ", "మిరప", "చిల్లీ", "chilli", "chili", "chillies", "chilies", "mirchi", "mirapa"],
};

const PRICE = /\b(?:price|prices|pryce|rate|rates|cost|bhav|dhara|dharalu|entha|enta)\b|ధర|రేటు|రేట్లు|వేటు|ప్రైస్|ఎంత|పలుకుతోంది|పలికింది/iu;
const STATEWIDE = /\b(?:andhra pradesh|whole state|all of ap|statewide|state wide)\b|ఆంధ్రప్రదేశ్|ఆంధ్ర ప్రదేశ్|రాష్ట్రం మొత్తం|రాష్ట్రమంతా/iu;
const TODAY = /\b(?:today|today's|todays|now|ivala|ivvala|eeroju)\b|ఈరోజు|ఈ రోజు|ఇవాళ|నేటి|నేడు/iu;
const YESTERDAY = /\b(?:yesterday|yesterday's|ninna)\b|నిన్న/iu;
const NAV_VERB = /\b(?:open|go to|goto|take me to|show me|show|switch to|navigate to|chupinchu|teruvu|open cheyi)\b|తెరువు|తెరు|చూపించు|చూపెట్టు|ఓపెన్|వెళ్ళు|వెళ్లు|వెళ్దాం|పెట్టు/iu;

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

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").replace(/[.,!?।&;:"()]+/gu, " ").replace(/\s+/g, " ").trim();

function editDistance(a: string, b: string): number {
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

const TELUGU_SUFFIX = /(?:లోనే|లోని|లోకి|లో|కి|కు|నుండి|నుంచి|దగ్గర|ల|ని|ను)$/u;
const telugu = (w: string) => /\p{Script=Telugu}/u.test(w);

/**
 * Telugu ASR slips drop or swap a letter or two ("గుంటూరులో" heard as "గుూరులో"). A word,
 * minus a case ending, matches a Telugu name of six or more letters within one edit per
 * three letters. Exact and space-insensitive hits are tried first.
 */
function nearTelugu(words: readonly string[], alias: string): boolean {
  if (alias.length < 6 || alias.includes(" ")) return false;
  const limit = Math.floor(alias.length / 3);
  // Also try each word joined to the next: the ASR splits words ("మొక్క చొన్న").
  const joined = words.slice(0, -1).map((w, i) => w + words[i + 1]);
  return [...words, ...joined].some(w => {
    if (!telugu(w)) return false;
    const stem = w.replace(TELUGU_SUFFIX, "");
    return [w, stem].some(c => Math.abs(c.length - alias.length) <= limit && editDistance(c, alias) <= limit);
  });
}

function findAll<K extends string>(text: string, table: Record<K, readonly string[]>): K[] {
  const words = text.split(" ");
  const keys = Object.keys(table) as K[];
  const exact = keys.filter(key => table[key].some(alias => hasAlias(text, words, alias)));
  if (exact.length) return exact;
  return keys.filter(key => table[key].some(alias => telugu(alias) && nearTelugu(words, alias)));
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

export function looseIntent(transcript: string): LooseIntent | undefined {
  const t = norm(transcript);
  if (!t || t.split(" ").length > 14 || BLOCKED_EN.test(t) || BLOCKED_TE.test(t)) return;
  const districts = districtsIn(t);
  const crops = cropsIn(t);
  const statewide = STATEWIDE.test(t);
  if (districts.length > 1 || crops.length > 1) return; // compound: let the assistant plan it
  const period: Period = YESTERDAY.test(t) ? "yesterday" : TODAY.test(t) ? "today" : "latest";
  const pages = PAGES.filter(([, re]) => re.test(t)).map(([route]) => route);
  const wantsMarket = PRICE.test(t) || (pages[0] === "/app/markets" && (districts.length > 0 || crops.length > 0));
  if (wantsMarket && (districts.length || crops.length || statewide || PRICE.test(t))) {
    const district = statewide ? "all" : districts[0];
    if (!district) return crops.length || pages.includes("/app/markets") ? { kind: "need_district", period, crop: crops[0] } : undefined;
    return { kind: "market", district, period, ...(crops[0] ? { crop: crops[0] } : {}) };
  }
  if (NAV_VERB.test(t) && pages.length >= 1 && !districts.length && !crops.length) {
    // Specific pages win over their parents ("farm weather" opens weather).
    return { kind: "navigate", route: pages[0]! };
  }
  if (pages.length === 1 && t.split(" ").length <= 2 && !districts.length && !crops.length) return { kind: "navigate", route: pages[0]! };
  return;
}
