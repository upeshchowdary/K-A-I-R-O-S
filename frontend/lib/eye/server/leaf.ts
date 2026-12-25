/**
 * Leaf answers from vision opinions (and the paddy model M04 when switched on). See route.ts for the
 * decision rules: a problem is stated only when two independent checks agree.
 */
import { RICE, type Vision } from "@/app/api/eye/vision";
import { registeredFor } from "@/lib/eye/server/reference";
import { careFor } from "@/lib/eye/care";
import { cropKey, isHealthy, isUnknown, sameCondition } from "@/lib/eye/server/agree";
import type { LabelSays, LeafGuess, LeafReading } from "@/lib/eye/types";
import { m04Available, type M04Result } from "@/lib/eye/server/m04";
import { readServerVar } from "@/lib/assistant/server/env";

export const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\s+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\b(Of|On|And|By)\b/g, (w) => w.toLowerCase());
const isRiceLabel = (s: string) => (RICE as readonly string[]).includes(s);
export const riceOf = (v: Vision) => cropKey(v.crop) === "rice" || (isRiceLabel(v.rice_condition) && cropKey(v.crop) === null);
const cropName = (v: Vision) => (riceOf(v) ? "Paddy (rice)" : isUnknown(v.crop) ? "Unknown crop" : titleCase(v.crop.replace(/\(.*?\)/g, "")));
const healthyOf = (v: Vision) => isHealthy(v.condition_name) || v.rice_condition === "healthy";
/** the problem's label: a known paddy class when the model gave one, else its own words */
const labelOf = (v: Vision) => (riceOf(v) && isRiceLabel(v.rice_condition) ? v.rice_condition : v.condition_name.toLowerCase().trim());
const nameOf = (label: string) => (isHealthy(label) || label === "healthy" ? "Healthy leaf" : titleCase(label));
const kindOf = (v: Vision): LeafGuess["kind"] => (healthyOf(v) ? "healthy" : /insect|mite|pest|nematode/.test(v.condition_type) ? "pest_damage" : "disease");
const who = (v: Vision) => v.model;
/** model families strong enough to confirm an answer (with a second, independent family agreeing) */
export const STRONG = ["gemini"];

/** Registered products for the problem, looked up by either model's name for it. */
function registered(a: Vision, b?: Vision) {
  const rice = riceOf(a);
  const tries = [a, b].filter((x): x is Vision => !!x).flatMap((v) => [rice && isRiceLabel(v.rice_condition) ? titleCase(v.rice_condition) : null, v.condition_name]);
  for (const c of tries) {
    if (!c || isUnknown(c) || isHealthy(c)) continue;
    const r = registeredFor(rice ? "Rice" : a.crop, c);
    if (r.length) return r;
  }
  return [];
}

const RETAKE = { en: "Eye cannot confirm from this photo. Take one leaf close up, in shade, filling the photo with the spots or the problem area." };
const ASK_AA = { en: "If the plants look unwell, show a few leaves to the village agriculture assistant before buying anything." };

// M04 v1 failed the outside-dataset test (2026-12-22: 26% top-1, 32% precision when confident on
// 2,666 photos from two other farms' datasets), so it is OFF unless EYE_M04=on (for testing only).
export const m04On = () => (readServerVar("EYE_M04") ?? process.env.EYE_M04) === "on" && m04Available();
const M04_NOTE = "Trained paddy model M04 (EfficientNet-B0, 2026-12): 97% correct when confident on 2,133 held-out photos from its training sources. Not yet field-tested in Andhra Pradesh.";

/** Paddy leaf with the trained model as one opinion and the vision model (if any) as the other. */
export function riceLeaf(m: M04Result, v: Vision | null): LeafReading | null {
  if (m.decision === "UNSUPPORTED") return null; // not a paddy leaf the model knows: never force a rice answer
  const top = m.top[0]!;
  const agree = !!v && v.rice_condition === top.label;
  const confirmed = m.decision === "ACCEPTED_TRIAGE" && agree; // two independent opinions agree
  const healthy = top.label === "healthy";
  if (healthy && !confirmed) {
    return { kind: "leaf", crop: { en: "Paddy (rice)" }, decision: "UNCERTAIN",
      guesses: m.top.map((g) => ({ label: g.label, name: { en: titleCase(g.label) }, kind: g.label === "healthy" ? "healthy" as const : "disease" as const, p: g.p })),
      steps: [{ en: "Eye cannot clear this leaf as healthy from one check. Take one leaf close up, in shade, and check again; show the plants to the agriculture assistant if they look unwell." }],
      registered: [], model: { id: "M04", version: "2026-12", trainedOn: { en: M04_NOTE } } };
  }
  const care = careFor(top.label, healthy);
  const disagree = !!v && !agree && isRiceLabel(v.rice_condition);
  const guesses = disagree
    ? [top.label, v!.rice_condition].map((l) => ({ label: l, name: { en: nameOf(l) }, kind: l === "healthy" ? "healthy" as const : "disease" as const, p: 0 }))
    : m.top.map((g) => ({ label: g.label, name: { en: nameOf(g.label) }, kind: g.label === "healthy" ? "healthy" as const : "disease" as const, p: g.p }));
  return {
    kind: "leaf", crop: { en: "Paddy (rice)" },
    decision: confirmed ? "ACCEPTED_TRIAGE" : "UNCERTAIN",
    guesses, singleOpinion: disagree || undefined,
    signs: care.signs, steps: care.steps,
    registered: healthy ? [] : registeredFor("Rice", titleCase(top.label)),
    model: { id: "M04", version: "2026-12", trainedOn: { en: M04_NOTE + (confirmed ? ` The vision check (${v!.model}) agrees.` : v ? ` The vision check (${v.model}) does not agree, so Eye is not sure.` : " No second check was available.") } },
  };
}

/** One vision opinion only (the second check was unavailable): "possible", never confirmed or "healthy". */
/**
 * Problems a photo cannot tell apart, even when two checks agree. Field test 2026-12-25 (Digital Green
 * farmer photos, Andhra Pradesh): on chilli, leaf curl virus, thrips and mites were swapped both ways, by
 * the models and in the experts' own labels ("Leaf Curl Virus; Thrips"). Their treatments differ
 * (insecticide, acaricide, or pulling out sick plants), so Eye names all three and says how to tell.
 */
const LOOK_ALIKE: { crop: string; match: RegExp; guesses: LeafGuess[]; steps: { en: string }[] }[] = [{
  crop: "chilli",
  match: /\b(leaf ?curl|murda|thrips?|mites?|whitefl(y|ies))\b/i,
  guesses: [
    { label: "chilli:thrips", name: { en: "Thrips" }, kind: "pest_damage", p: 0 },
    { label: "chilli:mites", name: { en: "Yellow mite" }, kind: "pest_damage", p: 0 },
    { label: "chilli:leaf_curl_virus", name: { en: "Leaf curl virus" }, kind: "disease", p: 0 },
  ],
  steps: [
    { en: "These three look alike in a photo and need different treatment. Look at the young curled leaves with a hand lens or your phone's zoom." },
    { en: "Leaves curled upward, with silvery streaks and thin, fast-moving insects inside the curl: thrips." },
    { en: "Leaves curled downward, narrow and leathery, with tiny pale mites under the leaf: yellow mite. Insect sprays do not kill mites." },
    { en: "New leaves small, puckered and bunched, the plant stunted, whiteflies on it: leaf curl virus. No spray cures it; pull out sick plants early." },
    ASK_AA,
  ],
}];

function lookAlike(vs: Vision[]): LeafReading | null {
  const k = cropKey(vs[0]!.crop);
  if (!k || vs.some((v) => cropKey(v.crop) !== k)) return null;
  const g = LOOK_ALIKE.find((x) => x.crop === k && vs.every((v) => x.match.test(v.condition_name)));
  if (!g) return null;
  const ids = vs.map(who).join(" and ");
  return {
    kind: "leaf", crop: { en: cropName(vs[0]!) }, decision: "UNCERTAIN", guesses: g.guesses, singleOpinion: vs.length === 1,
    seen: vs[0]!.visible_signs ? { en: vs[0]!.visible_signs } : undefined, steps: g.steps, registered: [],
    model: { id: ids, version: "1", trainedOn: { en: "Eye does not confirm these from a photo: they look alike and need different treatment." } },
  };
}

export function singleLeaf(v: Vision): LeafReading {
  const label = labelOf(v);
  const alike = lookAlike([v]);
  if (alike) return alike;
  if (healthyOf(v) || isUnknown(label) || isUnknown(v.crop)) {
    return {
      kind: "leaf", crop: { en: cropName(v) }, decision: "UNSUPPORTED", guesses: [], steps: [RETAKE, ASK_AA], registered: [], singleOpinion: true,
      model: { id: who(v), version: "1", trainedOn: { en: "Only one check could look at this photo (the second was busy), so Eye does not confirm anything." } },
    };
  }
  const care = careFor(riceOf(v) ? label : null, false);
  return {
    kind: "leaf", crop: { en: cropName(v) }, decision: "UNCERTAIN",
    guesses: [{ label, name: { en: nameOf(label) }, kind: kindOf(v), p: 0 }], singleOpinion: true,
    seen: v.visible_signs ? { en: v.visible_signs } : undefined,
    signs: care.signs, steps: care.steps, registered: registered(v),
    model: { id: who(v), version: "1", trainedOn: { en: "Only one check could look at this photo (the second was busy), so Eye does not confirm it." } },
  };
}

/** Two independent vision opinions: state it only when both name the same crop and the same problem. */
export function twoLeaf(a: Vision, b: Vision): LeafReading {
  const ka = cropKey(a.crop), kb = cropKey(b.crop);
  const sameCrop = !!ka && ka === kb;
  const rice = sameCrop && ka === "rice";
  const agree = sameCrop && (rice && isRiceLabel(a.rice_condition) && a.rice_condition === b.rice_condition
    ? true : sameCondition(a.condition_name, b.condition_name));
  const both = `${who(a)} and ${who(b)}`;
  const alike = lookAlike([a, b]);
  if (alike) return alike;
  // Field test 2026-12-23 (45 farmer photos): pairs without Gemini (Gemma + Groq Qwen) were wrong 5 of 9
  // times when they agreed. Only a pair that includes the strongest model may confirm.
  const strong = [a, b].some((v) => STRONG.includes(v.family));
  if (agree && !strong && healthyOf(a)) {
    // never cleared as healthy without the main check: a missed disease is the costly mistake
    return {
      kind: "leaf", crop: { en: cropName(a) }, decision: "UNSUPPORTED", guesses: [], steps: [{ en: "Eye's main check was busy, so it cannot clear this leaf as healthy. Try the same photo again in a minute." }, ASK_AA],
      registered: [], singleOpinion: true, model: { id: both, version: "1", trainedOn: { en: `Only backup checks (${both}) were available.` } },
    };
  }
  if (agree && !strong) {
    const label = labelOf(a);
    const care = careFor(rice && isRiceLabel(label) ? label : null, false);
    return {
      kind: "leaf", crop: { en: cropName(a) }, decision: "UNCERTAIN",
      guesses: [{ label, name: { en: nameOf(label) }, kind: kindOf(a), p: 0 }], singleOpinion: true,
      seen: a.visible_signs ? { en: a.visible_signs } : undefined, signs: care.signs,
      steps: [{ en: "Eye's main check was busy, so this is not confirmed. Try the same photo again in a minute." }, ...care.steps],
      registered: registered(a, b),
      model: { id: both, version: "1", trainedOn: { en: `Two backup checks (${both}) agree, but Eye's main check was busy, so it is not confirmed.` } },
    };
  }
  if (agree) {
    const healthy = healthyOf(a) && healthyOf(b);
    const label = labelOf(a);
    const care = careFor(rice && isRiceLabel(label) ? label : null, healthy);
    return {
      kind: "leaf", crop: { en: cropName(a) }, decision: "ACCEPTED_TRIAGE",
      guesses: [{ label, name: { en: nameOf(label) }, kind: kindOf(a), p: 0 }],
      agreedBy: [who(a), who(b)],
      seen: a.visible_signs ? { en: a.visible_signs } : undefined,
      signs: care.signs, steps: care.steps,
      registered: healthy ? [] : registered(a, b),
      model: { id: both, version: "1", trainedOn: { en: `Two independent checks (${both}) looked at this photo and agree.` } },
    };
  }
  if ((isUnknown(a.condition_name) && isUnknown(b.condition_name)) || (isUnknown(a.crop) && isUnknown(b.crop))) {
    return {
      kind: "leaf", crop: { en: sameCrop ? cropName(a) : "Unknown crop" }, decision: "UNSUPPORTED", guesses: [], steps: [RETAKE, ASK_AA], registered: [],
      singleOpinion: true, model: { id: both, version: "1", trainedOn: { en: `Neither check (${both}) could tell from this photo.` } },
    };
  }
  // They disagree: both answers as possible, no %, nothing to buy until someone confirms.
  const opt = (v: Vision): LeafGuess => {
    const label = labelOf(v);
    return { label: `${cropKey(v.crop) ?? "unknown"}:${label}`, name: { en: sameCrop ? nameOf(label) : `${cropName(v)}: ${nameOf(label)}` }, kind: kindOf(v), p: 0 };
  };
  const guesses = [a, b].filter((v) => !isUnknown(labelOf(v))).map(opt).filter((g, i, all) => all.findIndex((x) => x.name.en === g.name.en) === i);
  return {
    kind: "leaf", crop: { en: sameCrop ? cropName(a) : !ka ? cropName(b) : !kb ? cropName(a) : `${cropName(a)} or ${cropName(b)}` },
    decision: "UNCERTAIN", guesses, singleOpinion: true,
    steps: [{ en: "The two checks did not agree, so Eye is not sure. Take one more photo: a single affected leaf, close up, in shade, with the spots filling the photo." }, ASK_AA],
    registered: [],
    model: { id: both, version: "1", trainedOn: { en: `Two independent checks (${both}) looked at this photo and gave different answers.` } },
  };
}

export function labelSays(v: Vision): LabelSays | undefined {
  const s: LabelSays = {};
  if (v.label_product_name) s.product = v.label_product_name.slice(0, 80);
  if (v.label_product_type) s.type = v.label_product_type.slice(0, 60);
  if (v.label_uses) s.uses = v.label_uses.slice(0, 300);
  if (v.label_maker) s.maker = v.label_maker.slice(0, 80);
  return Object.keys(s).length ? s : undefined;
}

