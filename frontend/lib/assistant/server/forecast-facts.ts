/**
 * The price outlook for Ask KAIROS: the same answer as the panel on the mandi's page, with the same refusals,
 * in finished sentences. The chat model may translate or shorten them; forecast-guard.ts sends the sentences
 * themselves when its reply says anything they do not.
 */
import { canonicalDistrict, apDistrictNames } from "@/lib/market-report";
import directory from "@/lib/market-districts.json";
import { outlookSeries, priceOutlook } from "@/lib/forecast/server";
import type { StoredSeries } from "@/lib/forecast/outlook";
import { REPORTS_NEEDED } from "@/lib/forecast/rules";
import { direction, inTens, needsMovedNote, type Outlook } from "@/lib/forecast/types";
import { formatDate, formatMoney, type Paise } from "@/lib/format";
import { en } from "@/lib/i18n/en";

const T = en.outlook;
/** like fmt() in lib/i18n, which is client code and cannot run on the server */
const fmt = (text: string, vars: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
/** the model's crop names in the words people use; the first word is the one we say */
const CROP_WORDS: Record<string, string[]> = {
  paddy: ["paddy", "dhan", "vari"], "chilli-green": ["green chilli", "green chillies", "green chili"], "chilli-dry": ["dry chilli", "dry chillies", "red chilli", "chilli", "chillies", "chili", "mirchi", "mirapa"],
  tomato: ["tomato", "tomatoes"], cotton: ["cotton", "kapas"], maize: ["maize", "corn"], groundnut: ["groundnut", "groundnuts", "peanut"], "groundnut-seed": ["groundnut seed"],
  turmeric: ["turmeric", "haldi"], onion: ["onion", "onions"], "black-gram": ["black gram", "blackgram", "urad", "minumulu"], "green-gram": ["green gram", "greengram", "moong", "mung"],
  "bengal-gram": ["bengal gram", "bengalgram", "chickpea", "chana"], "red-gram": ["red gram", "redgram", "pigeon pea", "tur", "arhar"], banana: ["banana", "bananas"], mango: ["mango", "mangoes"],
  lemon: ["lemon", "lemons"], lime: ["lime", "limes"], "sweet-lime": ["sweet lime", "mosambi", "mousambi"], jowar: ["jowar", "sorghum"], bajra: ["bajra", "pearl millet"], ragi: ["ragi", "finger millet"],
  sesame: ["sesame", "til", "gingelly"], sunflower: ["sunflower"], castor: ["castor"], brinjal: ["brinjal", "eggplant"], potato: ["potato", "potatoes"], papaya: ["papaya"], coconut: ["coconut", "coconuts"],
  jaggery: ["jaggery", "gur"], tamarind: ["tamarind"], cashew: ["cashew", "cashewnuts"], rice: ["rice"],
};
const plain = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

/** the longest crop name found in the words, so "green chilli" is not read as dry chilli */
export function cropIn(text: string): string | null {
  const t = plain(text);
  let best: [string, number] | null = null;
  for (const [key, words] of Object.entries(CROP_WORDS)) for (const w of words) if (t.includes(` ${w} `) && w.length > (best?.[1] ?? 0)) best = [key, w.length];
  return best?.[0] ?? null;
}

const marketName = (id: string) => id.replace(/^IN-AP\.mkt\./, "").split("-").map((w) => (w === "apmc" ? "APMC" : w === "hq" ? "HQ" : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
const districtOf = (id: string) => (directory.districts as Record<string, string>)[(directory.marketDistricts as Record<string, string>)[id] ?? ""] ?? "";
const word = (id: string | null) => id?.split(".").at(-1)?.replaceAll("-", " ") ?? "";

const bareName = (id: string) => plain(marketName(id).replace(/\b(APMC|HQ)\b.*/, "")).trim();

/** one letter apart: "Madanapalle" for the feed's "Madanapalli" */
function nearly(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}

/** the mandis a place name means: a mandi of that name first, otherwise the whole district */
function placed(series: StoredSeries[], place: string): { rows: StoredSeries[]; place: string } | null {
  const t = plain(place);
  const town = series.filter((s) => {
    const name = bareName(s.market);
    return name.length > 3 && t.includes(` ${name} `);
  });
  if (town.length) return { rows: town, place: marketName(town[0]!.market) };
  const district = apDistrictNames.find((n) => t.includes(plain(n))) ?? canonicalDistrict(place.trim());
  if (!apDistrictNames.includes(district)) {
    const words = t.trim().split(" ");
    const close = series.filter((s) => words.some((w) => nearly(w, bareName(s.market))));
    return close.length ? { rows: close, place: marketName(close[0]!.market) } : null;
  }
  return { rows: series.filter((s) => districtOf(s.market) === district), place: `${district} district` };
}

const money = (v: number) => formatMoney(v as Paise, "en");

/** the panel's own words for one outlook */
export function sayOutlook(o: Outlook, name: string): string {
  const missing = o.unread.length ? ` ${fmt(o.unread.length === 1 ? T.unreadOne : T.unreadMany, { n: o.unread.length, date: formatDate(o.unread.at(-1)!, "en") })}` : "";
  const used = `${o.last ? ` ${fmt(T.lastUsed, { price: money(o.last.modal), date: formatDate(o.last.date, "en") })}` : ""}${missing}`;
  const main = o.points.find((p) => p.days === 7) ?? o.points.at(-1);
  if (o.status !== "ok" || !o.last || !main) {
    const r = T.refuse[o.status === "ok" ? "not-tested" : o.status];
    return `${name}: ${r.title.toLowerCase()}. ${fmt(r.body, { ...REPORTS_NEEDED, n28: o.reports.last28, n90: o.reports.last90 })}${used}`;
  }
  const far = o.points.at(-1)!;
  const ranges = [...new Set([main, far])].map((p) => `${fmt(T.by, { date: formatDate(p.date, "en") })}: ${fmt(T.range, { low: money(inTens(p).low), high: money(inTens(p).high) })} per quintal.`).join(" ");
  return `${name}: ${fmt(T.say[direction(main, o.last.modal)], { days: main.days })}. ${ranges}${used} ${fmt(T.right, { n: Math.round(main.covered * 100), days: main.days })}${needsMovedNote(main) ? ` ${fmt(T.whenMoved, { n: Math.round(main.same * 100), m: Math.round(main.moved * 100) })}` : ""} ${T.cannotKnow} It is a mandi price, not an offer.`;
}

export interface OutlookFacts {
  priceOutlook: true;
  found: boolean;
  /** what may be said: "same" or "either", or "none" when there is no outlook */
  direction: ReturnType<typeof direction> | "none";
  say: string;
  page: string;
  others?: { mandi: string; variety: string; grade: string; last: string }[];
  note: string;
}
const NOTE = "Answer with the sentences in `say`, in the farmer's language. Add no price, date, percentage, direction, reason or selling advice of your own.";

export function outlookFacts(args: { crop?: unknown; place?: unknown; variety?: unknown; grade?: unknown; question?: unknown }, now = Date.now()): OutlookFacts {
  const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
  const none = (say: string): OutlookFacts => ({ priceOutlook: true, found: false, direction: "none", say, page: "/app/markets", note: NOTE });
  const key = cropIn(str(args.crop)) ?? cropIn(str(args.question));
  if (!key) return none("Tell me the crop and the mandi or district, and I can look at where that price may go in the next two weeks.");
  const cropWord = CROP_WORDS[key]![0]!;
  const { series, crops } = outlookSeries();
  const ofCrop = series.filter((s) => crops[s.crop] === key);
  if (!ofCrop.length) return none(`We have too few past reports of ${cropWord} to check an outlook honestly, so there is none for it.`);
  const where = str(args.place) || str(args.question);
  const place = placed(ofCrop, where);
  const reported = (rows: StoredSeries[]) => [...rows].sort((a, b) => b.days.at(-1)! - a.days.at(-1)! || b.days.length - a.days.length);
  const busiest = [...new Set([...ofCrop].sort((a, b) => b.days.length - a.days.length).map((s) => marketName(s.market)))].slice(0, 3).join(", ");
  if (!place) return none(`Which mandi or district should I look at for ${cropWord}? Mandis that report it often: ${busiest}.`);
  if (!place.rows.length) return none(`No mandi in ${place.place} has reported ${cropWord} in the last few months. Mandis that report it often: ${busiest}.`);
  const like = (id: string | null, want: string) => !want || plain(word(id)).includes(plain(want).trimEnd());
  const wanted = place.rows.filter((s) => like(s.variety, str(args.variety)) && like(s.grade, str(args.grade)));
  const rows = reported(wanted.length ? wanted : place.rows);
  const outlooks = rows.slice(0, 12).map((s) => ({ s, o: priceOutlook({ market: s.market, crop: s.crop, variety: s.variety, grade: s.grade }, now) }));
  // the series with an outlook and the most reports speaks for the place
  const best = outlooks.filter((x) => x.o.status === "ok").sort((a, b) => b.o.reports.last90 - a.o.reports.last90)[0] ?? outlooks[0]!;
  const parts = [word(best.s.variety), word(best.s.grade)].filter(Boolean).join(", ");
  const name = `${marketName(best.s.market)}, ${cropWord}${parts ? ` (${parts})` : ""}`;
  const main = best.o.points.find((p) => p.days === 7) ?? best.o.points.at(-1);
  return {
    priceOutlook: true, found: best.o.status === "ok", direction: best.o.status === "ok" && main ? direction(main, best.o.last!.modal) : "none",
    say: `${sayOutlook(best.o, name)}${outlooks.length > 1 ? " Other varieties and mandis have their own outlook on the mandi's page." : ""}`, page: `/app/markets/${best.s.market}`,
    others: outlooks.filter((x) => x !== best).slice(0, 3).map(({ s, o }) => ({ mandi: marketName(s.market), variety: word(s.variety), grade: word(s.grade), last: o.last?.date ?? "" })),
    note: NOTE,
  };
}
