/**
 * The last check on what Ask KAIROS says about future prices. A reply that gives a figure, a direction, a promise
 * or selling advice that the outlook did not give is not sent: the outlook's own sentences go out instead.
 * The outlook's own sentences always pass; only what the chat model wrote itself is checked. A fair sentence that
 * is stopped by mistake costs little (the farmer gets the same answer in our words), so the check is strict.
 */
import { cropIn, outlookFacts, type OutlookFacts } from "./forecast-facts";
import { unsupportedFigures } from "./scheme-guard";

const PRICE = /\b(?:prices?|rates?|sell|selling)\b|ధర|రేటు|भाव|दाम/iu;
const MONTH = "(?:january|february|march|april|may|june|july|august|september|october|november|december)";
/** a time to come */
const WHEN = new RegExp(`\\b(?:tomorrow|next (?:\\w+ )?(?:days?|weeks?|months?|fortnight|season|harvest)|(?:coming|following) (?:days?|weeks?|months?)|(?:in|after|within|over) (?:a|the next|\\d+|two|three|a few|some) ?(?:\\w+ )?(?:days?|weeks?|months?)|later|soon|(?:in|by|until|till|after) (?:next )?(?:${MONTH}|sankranti|pongal|harvest))\\b|రేపు|వచ్చే|कल|अगले`, "iu");
const ASKS = /\b(?:forecast\w*|predict\w*|outlook|expect\w*|future)\b|పెరుగు|తగ్గు|ఉంటుంది|बढ़|घट/iu;
const MOVE = /\b(?:will|would|going to|gonna|might|may|can|could|should|likely to|expected to)\b[^.?!]{0,60}\b(?:be|go|goes|rise|fall|drop|increase|decrease|improve|climb|crash|reach|touch|cross|get|fetch|bring|come|change|stay|remain|hold|recover|move)\b(?! (?:shown|seen|given|sent|displayed|read))|\b(?:keep|stop) (?:rising|falling)\b/iu;
const HOLD_OR_SELL = /\bshould i\b[^.?!]{0,40}\b(?:sell|wait|hold|store|keep)\b|\b(?:wait|hold|sell|store|keep)\b[^.?!]{0,30}\bor\b[^.?!]{0,20}\b(?:wait|hold|sell|store|keep)\b|\b(?:good|best|right) time to sell\b|\bwhen (?:should|to|can|do) (?:i |we )?sell\b/iu;
const MARKET_MOVES = /\b(?:market|mandi)\b[^.?!]{0,30}\b(?:go(?:es|ing)? (?:up|down)|rise|fall|crash|improve|recover)\b/iu;
const sentences = (text: string) => text.split(/(?<=[.?!।])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

/** "What will chilli price be next week in Guntur?", not "will you tell me today's price" */
export const asksFuturePrice = (message: string) => sentences(message).some((said) => {
  const s = said.replace(/\b(?:will|would|can|could|may|might) (?:you|i|we)\b|\b(?:i am|i'm|we are|we're) going to\b/gi, " ");
  if (HOLD_OR_SELL.test(said)) return true;
  if (/\b(?:today|now|current|latest|yesterday)(?:'s)?\b/i.test(s) && !MOVE.test(s) && !ASKS.test(s)) return false;
  if (PRICE.test(s)) return WHEN.test(s) || ASKS.test(s) || MOVE.test(s);
  return MARKET_MOVES.test(s) && (MOVE.test(s) || WHEN.test(s)) || cropIn(s) !== null && /\b(?:go(?:es|ing)? (?:up|down)|fetch|cost|expensive|cheap\w*|worth)\b/i.test(s) && (MOVE.test(s) || WHEN.test(s));
});

const UP = /\b(?:up|ris(?:e|es|ing)|rose|increas\w*|high(?:er|s)?|above|climb\w*|gain\w*|upwards?|uptrend|surg\w*|firm(?:er|ing)?|improv\w*|jump\w*|spik\w*|soar\w*|recover\w*|strengthen\w*|strong(?:er)?|rall(?:y|ies|ying)|boom\w*|bullish|north|better|costlier|dearer|more expensive|appreciat\w*|doubl\w*|tripl\w*|peak\w*|(?:fetch|get|earn|pay|bring|worth) (?:you )?more)\b|పెరుగు|పెరిగ|बढ़/iu;
const DOWN = /\b(?:down|fall(?:s|ing)?|fell|drop\w*|decreas\w*|declin\w*|low(?:er|s)?|below|downwards?|downtrend|slip\w*|soft(?:er|en\w*)?|weak(?:er|en\w*)?|crash\w*|dip(?:s|ping)?|slid(?:e|es|ing)|sink\w*|tumbl\w*|plung\w*|cheap(?:er)?|bearish|south|ease|easing|cool\w*|worse|halv\w*|collaps\w*|(?:fetch|get|earn|pay|bring|worth) (?:you )?less)\b|తగ్గు|తగ్గ|घट|गिर/iu;
const FLAT = /\b(?:the same|stable|steady|unchanged|flat|constant|(?:no|little|not much) (?:big |major )?(?:change|movement)|(?:not|won't) (?:change|move)|hover\w*|similar)\b|స్థిరంగా|स्थिर/iu;
const SELLING = /\b(?:sell|selling|sold|hold|holding|wait|waiting|store|storing|stock up|keep (?:your|the|it|them)|delay|postpone|hurry|rush)\b/i;
/** "I can't tell you whether to sell or wait" is no advice */
const NO_ADVICE = /\b(?:i|we|it|this|nobody)\b[^.?!,;]{0,12}\b(?:can't|cannot|can not|can|do not|don't)\s+(?:tell|say|advise|know|decide)\s+(?:you\s+)?(?:whether|when|if)\s+(?:to|you should)\s+(?:sell|hold|wait|store)(?:\s+(?:or|and)\s+(?:when\s+)?(?:to\s+)?(?:sell|hold|wait|store|keep))?/gi;
const PROMISE = /\b(?:guarantee\w*|certain(?:ly)?|definite(?:ly)?|sure(?:ly)?|no doubt|promise\w*|confident\w*|always|bound to)\b|\b(?:price|prices|rate|rates|it|they)(?:'ll| will) (?:be|reach|get|fetch|stay|remain|go|touch|cross|hit|come|sell|trade)\b/i;
const EITHER = /\b(?:up or down|down or up|either way|rise or fall|fall or rise|(?:higher|more) or (?:lower|less)|(?:lower|less) or (?:higher|more))\b|పెరగవచ్చు[^.]{0,30}తగ్గ|बढ़ या घट/giu;
const NOT_A_WAY = /\bup to(?: date)?\b|\b(?:look|come|show|open|pull|bring|set|sign|follow)(?:s|ed|ing)? up\b|\bpull(?:s|ed)? down\b/gi;
/** words for amounts, and other units than the outlook's quintal */
const OTHER_AMOUNT = /\b(?:hundred|thousand|lakhs?|lacs?|crores?)\b|\d\s?k\b|(?:\bper|\/|\ba|\beach|\bevery)\s*(?:kg|kgs|kilos?|kilograms?|bags?|tonnes?|tons?)\b/i;
/** hints that name no direction and no order, but are heard as one */
const HINT = /\b(?:trend\w*|upside|downside|positive|negative|correction|benefit\w*|demand|profit\w*|lose|loss(?:es)?|patien\w*|let it go)\b/i;
/** What the chat model may say in its own words besides figures: that it can go either way, that nobody knows, what
 *  kind of price it is, where to look, a question back. No list of forbidden words is ever complete, so an English
 *  sentence that is none of these does not pass. */
const FAIR = /\?$|\b(?:can't|cannot|can not|don't|do not|doesn't|does not|no|not|nobody|too few|never)\b[^.?!]{0,60}\b(?:know|say|tell|outlook|range|reports?|offer|guess|promise|advice)\b|\b(?:open|see|tap|look at)\b[^.?!]{0,40}\b(?:page|screen|card|chart|table|outlook)\b|\bon (?:the|your) screen\b|^(?:hello|hi|namaste|namaskaram|ok|okay|yes|here(?:'s| is| are)|thank)\b[^.?!]{0,60}[.!:]$/i;
/** the weather part of an answer to two questions; "rain will push tomato up" is still about the price */
const weatherOnly = (s: string) => /\b(?:rain\w*|weather|temperature|humidity|wind|cloud\w*|storm|cyclone)\b/i.test(s) && !PRICE.test(s) && !SELLING.test(s) && !/\b(?:market|mandi|₹|rs)\b/i.test(s) && cropIn(s) === null;
const LATER = new RegExp(`${WHEN.source}|${ASKS.source}|\\b(?:will|would|may|might|could|should|likely|going to|by \\d)\\b`, "iu");
const flat = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const money = (text: string) => [...text.matchAll(/(?:₹|\brs\.?|\binr)\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:rupees|rs\b|\/-)/gi)].map((m) => (m[1] ?? m[2]!).replace(/,/g, "").replace(/\.0+$/, ""));
const way = (s: string) => s.replace(/more or less/gi, "").replace(EITHER, "").replace(NOT_A_WAY, "");

/**
 * What is wrong with this reply, or null when it only says what the outlook says. `support` is what this turn's
 * tools returned, never the farmer's own words: "will it reach 20,000?" does not make 20,000 a fact.
 */
export function outlookProblem(reply: string, facts: { direction: OutlookFacts["direction"]; say?: string }, support: string): string | null {
  const say = facts.say ?? support, ours = flat(say), amounts = new Set(money(say));
  const own = sentences(reply).filter((s) => !ours.includes(flat(s)));
  for (const s of own) {
    const figure = unsupportedFigures(s, `${support}\n${say}`)[0];
    if (figure) return `figure ${figure}`;
    if (weatherOnly(s)) continue;
    if (LATER.test(s)) {
      const wrong = money(s).find((v) => !amounts.has(v));
      if (wrong) return `figure ${wrong}`;
      if (OTHER_AMOUNT.test(s)) return "another unit or an amount in words";
      // one end of the range on its own reads as "it will reach this"
      if (new Set(money(s)).size === 1 && !/\blast\b|\breported\b/i.test(s)) return "one price instead of the range";
    }
    if (SELLING.test(s.replace(NO_ADVICE, "")) || PROMISE.test(s.replace(/\b(?:no|not a|can't|cannot|never|don't) (?:promise|guarantee)\w*/gi, ""))) return "advice or promise";
    const said = way(s);
    if (HINT.test(said)) return "a hint";
    if (UP.test(said)) return "direction up";
    if (DOWN.test(said)) return "direction down";
    if (FLAT.test(said) && facts.direction !== "same") return "direction same";
    const plain = /[a-z]{3}/i.test(s) && !/[\u0900-\u0DFF]/.test(s);
    if (plain && !/\d/.test(s) && said === s && !FAIR.test(s.replace(NO_ADVICE, "I can't say")) && !FLAT.test(s)) return "not in the outlook";
  }
  return null;
}

/** a guess about later prices inside an answer to another question ("₹1,200 today. Prices should climb next week.") */
const guesses = (s: string) => /\b(?:prices?|(?:mandi|market|crop) rates?)\b|ధర|భావ్|भाव|दाम/iu.test(s) && !/\b(?:msp|support price|input|fertili[sz]er|seed|diesel)\b/i.test(s) && LATER.test(s) && !s.endsWith("?")
  && (UP.test(way(s)) || DOWN.test(way(s)) || FLAT.test(way(s)) || money(s).length > 0) && !/\b(?:can't|cannot|can not|don't|do not|nobody|no one)\b[^.?!]{0,20}\b(?:know|say|tell|predict|forecast)\b/i.test(s);

/** `results`: what this turn's tools returned. Looks the outlook up itself when the model answered without it. */
export function guardForecastReply({ reply, message, results }: { reply: string; message: string; results: string[] }): { reply: string; facts: OutlookFacts | null; replaced: boolean } {
  const all: OutlookFacts[] = [], rows = results.filter((r) => r.includes('"priceOutlook":true'));
  for (const r of rows) try { all.push(JSON.parse(r) as OutlookFacts); } catch { /* cut short to fit the model: looked up again below */ }
  const looked = rows.length > 0;
  if (!looked && !asksFuturePrice(message)) {
    const lines = reply.split("\n").map((line) => { const s = sentences(line); return s.some(guesses) ? s.filter((x) => !guesses(x)).join(" ") : line; });
    const kept = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (kept === reply.trim()) return { reply, facts: null, replaced: false };
    if (kept) return { reply: kept, facts: null, replaced: true };
  }
  if (!all.length) all.push(outlookFacts({ question: message }));
  // two mandis asked about at once: a direction in the model's own words must hold for both
  const known = all.length === 1 ? all[0]! : { ...all.at(-1)!, say: [...new Set(all.map((f) => f.say))].join("\n\n"), direction: all.every((f) => f.direction === all[0]!.direction) ? all[0]!.direction : "none" as const };
  // without the lookup the model had nothing to go on, whatever it says
  const bad = !looked || outlookProblem(reply, known, results.join("\n")) !== null;
  return bad ? { reply: known.say, facts: known, replaced: true } : { reply, facts: known, replaced: false };
}
