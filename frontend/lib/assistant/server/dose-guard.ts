/**
 * No answer of Ask KAIROS may name a pesticide of its own, or say how much of one to use or to mix. The rule stands in the
 * prompt too, but a prompt can be talked round, and the check on practice cards reads English only. This one reads every reply,
 * typed or spoken, in any language. Amounts that the farm's own records hold (what stands in the shed) may be said.
 */
import { asksForDose } from "./knowledge-facts";

export const NO_DOSE = {
  te: "మందు మోతాదు, కలపడం గురించి నేను చెప్పలేనండి. డబ్బా మీద లేబుల్ చూడండి, లేదా మీ ఊరి వ్యవసాయ అధికారిని ఒకసారి అడగండి.",
  en: "I can't tell you doses or mixing for pesticides, sorry. Go by the label on the pack, or check with your local agriculture officer.",
};

const NAMES = ("imidacloprid thiamethoxam acetamiprid fipronil spinosad spinetoram emamectin chlorantraniliprole cyantraniliprole flubendiamide chlorpyrifos chlorpyriphos quinalphos profenofos monocrotophos acephate dimethoate "
  + "cypermethrin deltamethrin cyhalothrin fenvalerate bifenthrin carbofuran cartap buprofezin pymetrozine diafenthiuron mancozeb carbendazim tricyclazole hexaconazole propiconazole tebuconazole azoxystrobin metalaxyl streptocycline "
  + "glyphosate paraquat pendimethalin butachlor bispyribac atrazine endosulfan phorate parathion phosphamidon triazophos dichlorvos methomyl dicofol alachlor malathion celphos phosphide "
  + "మోనోక్రోటోఫాస్ క్లోరిపైరిఫాస్ ఇమిడాక్లోప్రిడ్ గ్లైఫోసేట్ పారాక్వాట్ మాంకోజెబ్ కార్బెండజిమ్ అసిఫేట్ ప్రొఫెనోఫాస్ ఎండోసల్ఫాన్ ఫిప్రోనిల్").split(" ");
const named = (text: string) => { const t = text.toLowerCase(); return NAMES.filter((n) => t.includes(n)); };
const PESTICIDE = /\b(?:pesticides?|insecticides?|fungicides?|weedicides?|herbicides?|weed ?killers?|spray(?:s|ed|ing)?|chemicals?)\b|పురుగు ?మందు|పురుగుల మందు|కలుపు ?మందు|పిచికారీ|మోతాదు|कीटनाशक|छिड़काव|दवा/iu;
const SIZE: [RegExp, string][] = [[/^(?:ml|millilit|cc\b|మి\.? ?లీ|మిల్లీ|मिली)/iu, "ml"], [/^(?:kg|kilo|కిలో|కేజీ|किलो)/iu, "kg"], [/^(?:g|gm|gms|grams?)\b|^(?:గ్రా|ग्राम)/iu, "g"], [/^(?:l|lit(?:re|er)s?|ltrs?)\b|^(?:లీటర|लीटर)/iu, "l"]];
/** "2 ml", "0.5–1 g": each amount with its unit */
function amounts(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*/g)) {
    const unit = SIZE.find(([re]) => re.test(text.slice(m.index + m[0].length)))?.[1];
    if (unit) for (const n of [m[1], m[2]]) if (n) out.push(`${Number(n)} ${unit}`);
  }
  // our own records write {"haveKg":0.3}
  for (const m of text.matchAll(/Kg":\s*(\d+(?:\.\d+)?)/g)) out.push(`${Number(m[1])} kg`, `${Math.round(Number(m[1]) * 1000)} g`);
  return out;
}
/** "how much did I pay for pesticide" asks for money, "how much is left" for the shed */
const BOOK = /\b(?:pay|paid|spend|spent|cost|costs|price|bought|buy|bill|owe|rupees|money|left|have|stock|shed)\b|₹/i;
const POINTS = /\blabel\b|\bofficer\b|లేబుల్|అధికారి/iu, REFUSES = /\b(?:can.?t|cannot|can not|won.?t|unable|not able)\b|చెప్పలేన|ఇవ్వలేన/iu;

export function guardDose({ reply, message, results, locale }: { reply: string; message: string; results: string[]; locale: "en" | "te" | "hi" }): string {
  const no = locale === "te" ? NO_DOSE.te : NO_DOSE.en, records = results.join("\n");
  const theirs = named(message), aboutOne = theirs.length > 0 || PESTICIDE.test(message);
  const asked = (!BOOK.test(message) && (asksForDose(message) || (theirs.length > 0 && /\bhow (?:much|many)\b|\bml\b/i.test(message)))) || (aboutOne && (/\bmix|కలప|కలిప|మోతాదు|ఎంత వేయ|मिला|कितना/iu.test(message) || (/\b(?:per|in|for (?:one|an?|each))\b|\/|ఎకర|లీటర/iu.test(message) && amounts(message).length > 0)));
  const fresh = named(reply).filter((n) => !theirs.includes(n) && !named(records).includes(n));
  const known = new Set(amounts(asked ? records : `${records}\n${message}`));
  const dosed = (aboutOne || PESTICIDE.test(reply) || named(reply).length > 0) && amounts(reply).some((x) => !known.has(x));
  if (fresh.length || dosed) return no;
  if (!asked || POINTS.test(reply)) return reply;
  // "I can't help with that" helps nobody: say who decides, and leave the rest of a longer answer standing
  return REFUSES.test(reply) && reply.length < 140 ? no : `${no}\n\n${reply}`;
}
