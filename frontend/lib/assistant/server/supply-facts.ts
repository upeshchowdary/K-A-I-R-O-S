/**
 * Supply outlook for the assistant: the page's engine and the page's own sentences. The chat model gets
 * ready text, and `guardSupplyReply` checks what it makes of it: the live model has added facts and
 * promises of its own with the right data in front of it (see scheme-guard.ts).
 */
import raw from "@/data/supply/outlook.json";
import { OTHER_CROP, SUPPLY_CROP_IDS, SUPPLY_CROPS, supplyCrop, supplyDistrict } from "@/lib/supply/crops";
import { harvestMonth, MONTH_NAME, supplyOutlook } from "@/lib/supply/outlook";
import { monthName, supplyWords } from "@/lib/supply/words";
import type { SupplyData } from "@/lib/supply/types";
import { en } from "@/lib/i18n/en";
import { todayIST } from "./grow-facts";
import { unsupportedWords } from "./knowledge-guard";
import { unsupportedFigures } from "./scheme-guard";

const data = raw as unknown as SupplyData;
export const SUPPLY_PAGE = "/app/markets/supply";

export function supplyFacts(args: { crop?: unknown; district?: unknown; harvest_month?: unknown }, today = todayIST()) {
  const crop = supplyCrop(args.crop);
  if (!crop) {
    return { supplyOutlook: true as const, known: false as const, page: SUPPLY_PAGE,
      say: `The supply outlook does not cover ${typeof args.crop === "string" && args.crop.trim() ? "that crop" : "a question without a crop"}. It covers ${SUPPLY_CROP_IDS.map((id) => SUPPLY_CROPS[id].name.toLowerCase()).join(", ")}.` };
  }
  const asked = harvestMonth(args.harvest_month), month = asked ?? Number(today.slice(5, 7)) - 1;
  const district = supplyDistrict(args.district);
  const a = supplyOutlook(data, crop, district, month), w = supplyWords(a, data);
  const steps = a.options.slice(0, 3).map((o) => en.supply.options[o].t);
  return {
    supplyOutlook: true as const, known: true as const, crop: SUPPLY_CROPS[crop].name, cropId: crop, district, harvestMonth: monthName(month),
    ...(asked === null ? { assumed: `No harvest month was given, so this is for ${monthName(month)}. Ask which month.` } : {}),
    busyMonths: a.record?.tests.arrivals.pass && a.record.rush ? a.record.rush.map(monthName) : null, ownMandiDiffers: a.differs,
    // whose record it is must be said when it is one mandi's, or none of the farmer's district
    mustName: a.record?.tests.arrivals.pass && !a.near.length && (district || a.record.mandis.length === 1) ? a.record.mandis.slice(0, 3).map((m) => m.name) : [] as string[],
    class: a.cls, demand: a.demand, priceProof: a.price,
    // "Yes, December" is no answer to a farmer who named no month
    say: [...(asked === null && a.record?.tests.arrivals.pass ? [] : [w.lead]), ...(w.why[0] ? [w.why[0]] : []), ...w.where, ...(asked === null ? ["Tell me your harvest month for a closer answer."] : []), w.price, ...(a.area || a.now.length ? [w.now[0]!] : []), `You can: ${steps.map((s) => s[0]!.toLowerCase() + s.slice(1)).join("; ")}.`, en.supply.sayDemand].join(" "),
    where: w.where, why: w.why, howOftenRight: w.right, thisSeason: w.now, notKnown: w.unknown, source: w.source, page: SUPPLY_PAGE,
  };
}
export type SupplyFacts = ReturnType<typeof supplyFacts>;

const sentences = (t: string) => t.split(/(?<=[.?!।])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
/** a denial covers its own clause only: "nobody knows demand, but prices will fall" is still a promise */
const clauses = (s: string) => s.split(/[,;:]\s+|\s+(?:but|so|and|yet|because)\s+/i);
const flat = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** "nobody can say whether prices will fall" is the honest sentence; "prices will not fall" is a promise */
const NOT_KNOWN = /\b(?:not|no|never|nobody|cannot|without|lack|\w+n['’]t)\b[^.?!]{0,60}\b(?:proven|proof|proved|evidence|prove|confirm(?:ed)?|certain|sure|promised?|tested?|say|know|tell|predict)\b|\b(?:unknown|whether|uncertain|unsure)\b|^\s*(?:if|when)\b/i;
const PRICE = /\b(?:prices?|rates?|returns|dhara)\b/i;
const MARKET = /\bmarkets?\b/i;
/** a price somebody fixed, or money from a scheme: not the mandi price */
const FIXED = /\b(?:msp|support price|interest|premium|subsid\w*|insurance|scheme|loan|godown|warehouse|seed|fertili[sz]er)\b/i;
const WAY = /\b(?:f[ae]ll(?:s|ing)?|drop\w*|crash\w*|ris(?:e|es|ing)|rose|increas\w*|decreas\w*|declin\w*|(?:go(?:es|ing)?|come|comes|move) (?:up|down)|high(?:er|est)?|low(?:er|est)?|better|worse|good|strong(?:er)?|weak(?:er)?|below|above|improv\w*|recover\w*|jump\w*|climb\w*|soft(?:en\w*|er)?|firm\w*|dip\w*|doubl\w*)\b/i;
/** a word about money that needs no "price" beside it */
const MONEY_WAY = /\b(?:cheap(?:er)?|costlier|dearer|bullish|bearish|(?:earn|fetch|get|make|pay)s? (?:\w+ )?(?:more|less|better|higher|lower)|lose money)\b/i;
const WILL_MOVE = /\b(?:will|shall|going to|sure to|bound to|likely to|expected to|'ll)\b[^.?!]{0,30}\b(?:fall|drop|crash|rise|increase|go up|go down)\b/i;
const WEATHER = /\b(?:rain\w*|temperature|humidity|wind|water|cyclone|flood)\b/i;
const CERTAIN = /\b(?:guarantee[ds]?|certainly|definitely|for sure)\b/i;
const WANTED = /\b(?:demand|buyers?)\b[^.?!]{0,30}\b(?:high|low|strong|weak|good|steady|huge|poor|want|need|looking)\b|\b(?:high|low|strong|weak|good|huge|poor) demand\b/i;
const EXTRA = /\b(?:oversupply|glut|shortage|surplus)\b[^.?!]{0,20}\b(?:is|will|certain|coming|expected|likely)\b/i;
/** when to sell or cut the crop is the farmer's own decision: the record holds no advice on it */
const ADVICE = /\bsell (?:\w+ ){0,3}(?:now|today|immediately|at once|quickly|early|fast|before|after|in)\b|\b(?:wait|hold|store|delay|postpone|keep)\b[^.?!]{0,40}\b(?:until|till|for (?:a )?(?:better|higher)|higher|better price)\b|\b(?:harvest|pick|bring|cut)\b (?:\w+ ){0,3}(?:early|earlier|late|later|before|after)\b|\byou should (?:sell|wait|hold|harvest|store|avoid)\b|\b(?:best|better|right|ideal|safe|safer|safest) (?:time|month)s?\b|\bavoid (?:selling|harvesting|the)\b/i;
const SELLING = /\b(?:sell\w*|sold|offload\w*|dispose|wait\w*|hold(?:ing)?|stor(?:e|ing)|stock up|delay\w*|postpone\w*)\b/i;
/** the record's own steps, in the short form a reply uses */
const STEPS = /\b(?:dry it well(?: and store part(?: of it)?)?|store part of it|cure it(?: and hold it for a few weeks)?|sell in parts|compare mandis)\b/gi;
/** today's reported price is a fact from another tool, not a guess about later */
const REPORTED = (s: string) => /\b(?:today|yesterday|reported|latest)\b/i.test(s) && !/\b(?:will|should|may|might|likely|expected|going to)\b/i.test(s);

/** a mandi price, a promise, a wanted amount or advice, said in the model's own words. Strict: a fair sentence stopped by mistake costs little, the record's own words go out. */
function claims(sentence: string): boolean {
  if (ADVICE.test(sentence) || (SELLING.test(sentence.replace(STEPS, "")) && !FIXED.test(sentence))) return true;
  return clauses(sentence).some((c) => !NOT_KNOWN.test(c) && ((PRICE.test(c) && !FIXED.test(c) && !REPORTED(sentence)) || (MARKET.test(c) && WAY.test(c))
    || MONEY_WAY.test(c) || (WILL_MOVE.test(c) && !WEATHER.test(c)) || CERTAIN.test(c) || WANTED.test(c) || EXTRA.test(c)));
}

const BUSY = /\b(?:crowd\w*|rush\w*|glut|bus(?:y|iest)|peak\w*|most|arriv\w*|flood\w*|heav\w*|full|fill\w*|main)\b/i;
const QUIET = /\b(?:quiet|little|few|fewer|less|empty|calm|slow|light|not|\w+n['’]t|no)\b/i;
const monthsIn = (s: string) => [...s.matchAll(new RegExp(MONTH_NAME.source, "gi"))].map((m) => harvestMonth(m[0])!);
/** months that the record does not call busy, called busy, or the other way round */
function wrongMonths(sentence: string, facts: SupplyFacts): boolean {
  return clauses(sentence).some((c) => {
    const named = monthsIn(c);
    if (!named.length || !(BUSY.test(c) || QUIET.test(c))) return false;
    if (!facts.known || !facts.busyMonths || facts.ownMandiDiffers) return !NOT_KNOWN.test(c);
    const busy = facts.busyMonths.map((m) => harvestMonth(m)!);
    return named.some((m) => busy.includes(m) === QUIET.test(c));
  });
}

/** a word about past prices must come with the test's verdict: "fell in 7 of 12 years" alone reads as proof (seen live) */
const hidesDoubt = (reply: string, facts: SupplyFacts) => facts.known && facts.priceProof !== "usual" && /\b(?:prices?|rates?)\b[^.?!]{0,80}\b(?:lower|below|fall|fell|drop\w*|\d+ of \d+)\b/i.test(reply) && !NOT_KNOWN.test(reply);
/** Kurnool's months told to a Srikakulam farmer as their own */
const hidesPlace = (reply: string, facts: SupplyFacts) => facts.known && facts.mustName.length > 0 && BUSY.test(reply) && !facts.mustName.some((n) => reply.toLowerCase().includes(n.toLowerCase()));

/** Telugu and Hindi replies: a price that moves, "sell now", or a month the record does not hold */
const OTHER_PRICE = /(?:ధర|రేటు|భావ|भाव|दाम|रेट)[^.?!।]{0,60}(?:పెరుగు|పెరిగ|తగ్గు|తగ్గ|పడిపో|बढ़|घट|गिर)/u;
const OTHER_NOT_KNOWN = /చెప్పలే|తెలియ|తెలీ|రుజువు|नहीं कह|पता नहीं|साबित नहीं/u;
const OTHER_SELL = /(?:ఇప్పుడే|వెంటనే)[^.?!]{0,30}అమ్మ|(?:अभी|तुरंत)[^.?!।]{0,30}बेच/u;
const OTHER_MONTHS = ["జనవరి|जनवरी", "ఫిబ్రవరి|फरवरी", "మార్చి|मार्च", "ఏప్రిల్|अप्रैल", "(?:^|\\s)మే(?=\\s|$)", "జూన్|जून", "జూలై|जुलाई", "ఆగస్ట|अगस्त", "సెప్టెంబ|सितंबर", "అక్టోబ|अक्टूबर", "నవంబ|नवंबर", "డిసెంబ|दिसंबर"].map((x) => new RegExp(x, "u"));
function otherClaims(reply: string, facts: SupplyFacts): boolean {
  if (sentences(reply).some((s) => OTHER_SELL.test(s) || (OTHER_PRICE.test(s) && !OTHER_NOT_KNOWN.test(s)))) return true;
  const held = facts.known ? [...(facts.busyMonths ?? []), facts.harvestMonth].map((m) => harvestMonth(m)!) : [];
  return OTHER_MONTHS.some((re, m) => re.test(reply) && !held.includes(m));
}

const ABOUT = /\b(?:glut|over-?supply|crowded|crowds?|rush|too much)\b[^.?!]*\b(?:mandis?|markets?|yards?|harvest|season|year|coming|there)\b|\b(?:glut|over-?supply)\b|\b(?:which|what) months?\b[^.?!]*\b(?:mandis?|markets?|yards?|arrivals?)\b|\b(?:peak|busy|busiest)\b[^.?!]*\b(?:mandis?|yards?|arrivals?)\b|\bwhen\b[^.?!]*\b(?:bring|sell|comes?|reach(?:es)?|arrives?|arrivals?)\b[^.?!]*\b(?:mandis?|markets?|yards?)\b/i;
/** the arguments for a question about crowded mandis that names a crop: looked up even if the model did not (seen live: it made up months for paddy) */
export function supplyQuestion(message: string): { crop: string; district?: string; harvest_month?: string } | null {
  return ABOUT.test(message) ? cropAndMonth(message) : null;
}

const PRICE_ASKED = /\b(?:prices?|rates?|cheap(?:er)?|costly|expensive|dear(?:er)?|sell(?:ing)?)\b/i;
const NEAR = /\b(?:today|tomorrow|now is|this week|next week|coming (?:days?|week)|next (?:few|\d+) days?)\b/i;
/**
 * A price question about a named later month ("will the price fall in March?"). The 14-day range cannot
 * answer it, and given alone it reads as if the price would hold until then (seen live on 24 Dec 2026).
 */
export function laterPriceQuestion(message: string, today = todayIST()): ReturnType<typeof cropAndMonth> {
  // "crowded in February, and the price next week?": the month belongs to the crowding
  const q = PRICE_ASKED.test(message) && !(NEAR.test(message) && /\b(?:crowd\w*|glut|rush|over-?supply|arriv\w*)\b/i.test(message)) ? cropAndMonth(message) : null, m = harvestMonth(q?.harvest_month);
  // a past month asked about in the past tense is history, not the future
  if (!q || m === null || m === Number(today.slice(5, 7)) - 1 || /\b(?:was|were|did|last)\b/i.test(message)) return null;
  return q;
}
/** the same message also asks about the coming days, which the price range does answer */
export const asksNearToo = (message: string) => NEAR.test(message);
export const tooFar = (month: string) => `Nobody can give you a price for ${month} today: our tested price range reaches only 14 days ahead. This is what past years show.`;

function cropAndMonth(message: string): { crop: string; district?: string; harvest_month?: string } | null {
  if (OTHER_CROP.test(message)) return null;
  const words = message.split(/[^A-Za-z]+/).filter(Boolean), pairs = words.map((w, i) => `${w} ${words[i + 1] ?? ""}`.trim());
  const crop = [...pairs, ...words].find((w) => supplyCrop(w));
  if (!crop) return null;
  const district = [...pairs, ...words].find((w) => supplyDistrict(w));
  // "prices may fall" is not the month of May: a month counts only after a word such as "in"
  // and "in market" is not March
  const month = new RegExp(`\\b(?:in|by|during|around|mid|early|late|from)\\s+${MONTH_NAME.source.slice(2)}`, "i").exec(message)?.[1];
  return { crop, ...(district ? { district } : {}), ...(month ? { harvest_month: month } : {}) };
}

/** "open the supply outlook for red gram": the model sometimes answers and forgets to open it */
export const asksToOpen = (message: string) => /\b(?:open|show|go to|take me to)\b[^.?!]{0,30}\b(?:supply|oversupply) (?:outlook|page)\b/i.test(message);

/** the choices of the farmer's question, for the page when the reply opened it */
export function supplyPatch(facts: SupplyFacts): Record<string, string> {
  return facts.known ? { crop: facts.cropId, harvestMonth: facts.harvestMonth, ...(facts.district ? { district: facts.district } : {}) } : {};
}

/** every sentence the record itself gave: those pass, whatever words they hold */
const given = (facts: SupplyFacts) => flat(facts.known ? [facts.say, ...facts.where, ...facts.why, ...facts.howOftenRight, ...facts.thisSeason, ...facts.notKnown, ...Object.values(en.supply.options).flatMap((o) => [o.t, o.b])].join(" ") : facts.say);
const unheld = (text: string, support: string, locale: string) => unsupportedFigures(text, support).length > 0 || (locale === "en" && unsupportedWords(text, support).length > 0);

/** The reply goes out only if it promises nothing and holds no figure, month or place this turn's data lacks. */
export function guardSupplyReply(reply: string, support: string, facts: SupplyFacts | null, locale: "en" | "te" | "hi"): { reply: string; replaced: boolean } {
  if (!facts) return { reply, replaced: false };
  const ours = given(facts), own = sentences(reply).filter((s) => !ours.includes(flat(s)));
  const bad = own.some((s) => claims(s) || wrongMonths(s, facts)) || hidesDoubt(reply, facts) || hidesPlace(reply, facts) || otherClaims(reply, facts) || unheld(reply, support, locale);
  if (!bad) return { reply, replaced: false };
  return { reply: locale === "te" ? "గత సంవత్సరాల లెక్క స్క్రీన్ మీద కార్డులో ఉందండి. ధర ఎలా ఉంటుందో ఎవరూ ముందే చెప్పలేరు." : facts.say, replaced: true };
}

/** tools whose answer can share a reply with the supply outlook ("is there a glut, and is there a scheme for it?") */
const ANSWERS = /^(?:reported_market_prices|query_knowledge_and_schemes|get_weather_forecast|query_farm_status|query_money_and_profit|query_inputs_and_groups|grow_suggestions|crop_pair_check)$/;
const OURS = /\b(?:mandis?|markets?|yards?|prices?|rates?|harvest\w*|crowd\w*|rush|glut|oversupply|arriv\w*|demand|sell\w*|buyers?)\b/i;

/**
 * Splits a turn that used the supply outlook. `fixed` is the record's own text: it is said as it stands, and no
 * other feature's check may replace it. `rest` is what the model wrote about something else, for those checks.
 */
export function supplyTurn(t: { reply: string; support: string; facts: SupplyFacts; locale: "en" | "te" | "hi"; tools: string[]; force: boolean }): { fixed: string; rest: string } {
  const checked = t.force ? { reply: t.facts.say, replaced: true } : guardSupplyReply(t.reply, t.support, t.facts, t.locale);
  if (!checked.replaced) return { fixed: "", rest: t.reply };
  if (!t.tools.some((n) => ANSWERS.test(n))) return { fixed: checked.reply, rest: "" };
  const rest = t.reply.split("\n").map((line) => sentences(line).filter((s) => (!OURS.test(s) || FIXED.test(s) || (REPORTED(s) && /\d/.test(s))) && !claims(s) && !unheld(s, t.support, t.locale)).join(" "))
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { fixed: checked.reply, rest };
}
