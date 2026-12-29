/**
 * The last check on farming answers in Ask KAIROS. Given the card on chilli thrips, the chat model
 * still said "trials in Raichur showed that a mustard, coriander or marigold border lowers thrips"
 * (seen live on 24 December 2026; the card names maize, sorghum and bajra, and that trial was about
 * sticky traps). So a reply that names a plant, an input or a place, or gives a figure, that this
 * turn's data does not hold is not sent: the card's own sentences go out instead.
 */
import type { knowledgeFacts } from "./knowledge-facts";
import { unsupportedFigures } from "./scheme-guard";

type Best = NonNullable<ReturnType<typeof knowledgeFacts>["best"]>;

/** each line is one thing under its different names: a reply may use another name for what the card says */
const THINGS = `mustard;coriander;marigold;basil,tulsi;garlic;onion;castor;cowpea,lobia;sesame,sesamum,til,gingelly;sunflower;okra,bhendi,ladies finger;brinjal,eggplant;maize,corn;sorghum,jowar;bajra,pearl millet;
sunhemp,sunnhemp;dhaincha,sesbania;pigeon pea,pigeonpea,red gram,redgram,arhar,tur;green gram,mung,moong;black gram,urad,urd;chickpea,bengal gram;soybean,soyabean;groundnut,peanut;cotton;paddy,rice;wheat;turmeric;tomato;chilli,chili,chillies,pepper;banana;mango;sugarcane;napier,desmodium;azolla;
neem;trichoderma;pseudomonas;beauveria;metarhizium;bacillus,bt spray;trichogramma;rhizobium;mycorrhiza;azospirillum;azotobacter;panchagavya;jeevamrutham,jeevamrut;cow urine,cow dung;vermicompost;compost,farmyard manure,fym;
urea;dap;potash,mop,potassium;phosphate,phosphorus,ssp;zinc;boron,borax;iron,ferrous;sulphur,sulfur;gypsum;lime;ash;salt;soap,detergent;kerosene;turpentine;copper;bordeaux;
imidacloprid;thiamethoxam;acetamiprid;fipronil;spinosad;spinetoram;emamectin;chlorantraniliprole;cyantraniliprole;chlorpyrifos,chlorpyriphos;profenofos;monocrotophos;acephate;dimethoate;cypermethrin;deltamethrin;cyhalothrin;carbofuran;cartap;buprofezin;pymetrozine;diafenthiuron;mancozeb;carbendazim;tricyclazole;hexaconazole;propiconazole;tebuconazole;azoxystrobin;streptocycline;glyphosate;paraquat;pendimethalin;butachlor;aluminium phosphide,celphos`
  .replace(/\n/g, "").split(";").map((g) => g.split(","));
const PLACES = `andhra pradesh;telangana;karnataka;tamil nadu;kerala;maharashtra;odisha;west bengal;punjab;haryana;uttar pradesh;bihar;gujarat;rajasthan;madhya pradesh;chhattisgarh;assam;raichur;dharwad;coimbatore;hyderabad;nalgonda;khammam;warangal;guntur;palnadu;prakasam;krishna;nellore;kurnool;anantapur;chittoor;kadapa;nandyal;srikakulam;vizianagaram;visakhapatnam;godavari;bapatla;nuzvid;tirupati;china;philippines;bangladesh;sri lanka;nepal;vietnam;kenya;ghana;africa;indonesia;brazil`.split(";");
const has = (text: string, name: string) => new RegExp(`\\b${name}(?:s|es)?\\b`, "i").test(text);

export function unsupportedWords(reply: string, support: string): string[] {
  const things = THINGS.filter((g) => g.some((n) => has(reply, n)) && !g.some((n) => has(support, n))).map((g) => g.find((n) => has(reply, n))!);
  return [...things, ...PLACES.filter((p) => has(reply, p) && !has(support, p))];
}

/** "56 trials across Andhra Pradesh" when those 56 were counted somewhere else */
export function movedTrials(reply: string, best: Best): boolean {
  const near = reply.matchAll(/(\d[\d,]*)\s+(?:\w+[- ]){0,3}(?:trials?|studies|comparisons?|farmers|fields)\b[^.;]{0,60}?\b(?:in|across|from|over)\s+(?:the\s+)?(?:Andhra Pradesh|AP)\b/gi);
  return [...near].some((m) => best.results.some((r) => new RegExp(`\\b${m[1]}\\b`).test(r.size) && !/Andhra|\bAP\b/.test(r.place)));
}

const CERTAIN = /\b(?:guarantee[ds]?|certainly work|always works|100% safe|completely safe|safely adopt|proven to|is a proven)\b/i;

/** the card in its own words */
export function sayPractice(best: Best, spoken = false): string {
  if (spoken) return `${best.answer} The proof: ${best.proof}, tested ${best.tested}. The steps are on the card on your screen.`;
  const r = best.results[0];
  return [
    `${best.title}. ${best.answer}`,
    `Proof: ${best.proof}. Tested ${best.tested}.${r ? ` ${r.place}: ${r.result}` : ""}`,
    `What to do. ${best.steps.slice(0, 4).join(" ")}`,
    `Not known: ${best.notKnown} No agronomist has checked this card yet. Open it for all steps and sources.`,
  ].join("\n\n");
}

export interface KnowledgeGuardInput { reply: string; support: string; best: Best | null; dose: boolean; locale: "en" | "te" | "hi"; spoken?: boolean }
export function guardKnowledgeReply({ reply, support, best, dose, locale, spoken }: KnowledgeGuardInput): { reply: string; replaced: boolean } {
  // the word lists are English; a Telugu or Hindi reply is checked for figures only and keeps its card beside it
  if (!best || locale !== "en") return { reply, replaced: false };
  const bad = CERTAIN.test(reply) || movedTrials(reply, best) || unsupportedWords(reply, support).length > 0 || unsupportedFigures(reply, support).length > 0;
  if (!bad) return { reply, replaced: false };
  const label = "I can't give a chemical or its amount: the pack label and the extension officer at the Rythu Seva Kendra decide that.\n\n";
  return { reply: `${dose ? label : ""}${sayPractice(best, spoken)}`, replaced: true };
}
