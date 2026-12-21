/**
 * Eye sample readings (demo adapter only). The live path returns the same shapes from the
 * FarmMargin backend: M04 for leaves, the pesticide-info service for pesticide labels.
 *
 * Registered products are copied from the backend's CIB&RC "major uses" extract
 * (data/reference/pesticides/ppqs_major_uses.json, as of 2026-09-30, Fungicide MUP PDF) for
 * Paddy/Rice and that target. They are the names on the official list, never a dose.
 * Care steps are general rice-disease practice written for this demo, marked as samples.
 */
import type { LText } from "./types";
import type { EyeSample, FertilizerReading, LeafReading, PesticideReading } from "@/lib/eye/types";

export const EYE_SOURCES = {
  fungicideUses: "https://ppqs.gov.in/sites/default/files/Fungicide%20MUP%20%20as%20on%2030.09.2026.pdf",
  usesAsOf: "2026-09-30",
  legal: "https://ppqs.gov.in/sites/default/files/list_of_pesticides_which_are_banned_refused_registration_and_restricted_in_use%20%2831.10.26%29.pdf",
  legalAsOf: "2026-10-31",
} as const;

const MODEL = { id: "M04", version: "sample", trainedOn: { en: "Sample answer. The leaf model is in training and not connected yet." } };
const PADDY: LText = { en: "Paddy (rice)" };

const name = (en: string): LText => ({ en });

export const LEAF_NAMES: Record<string, { name: LText; kind: LeafReading["guesses"][number]["kind"] }> = {
  blast: { name: name("Blast"), kind: "disease" },
  brown_spot: { name: name("Brown spot"), kind: "disease" },
  narrow_brown_spot: { name: name("Narrow brown spot"), kind: "disease" },
  bacterial_leaf_blight: { name: name("Bacterial leaf blight"), kind: "disease" },
  sheath_blight: { name: name("Sheath blight"), kind: "disease" },
  tungro: { name: name("Tungro"), kind: "disease" },
  leaf_scald: { name: name("Leaf scald"), kind: "disease" },
  healthy: { name: name("Healthy leaf"), kind: "healthy" },
};
const g = (label: keyof typeof LEAF_NAMES, p: number) => ({ label, ...LEAF_NAMES[label]!, p });

export const LEAF_SAMPLES: Record<string, LeafReading> = {
  blast: {
    kind: "leaf", crop: PADDY, decision: "ACCEPTED_TRIAGE",
    guesses: [g("blast", 0.91), g("brown_spot", 0.05), g("narrow_brown_spot", 0.02)],
    signs: name("Spots shaped like an eye or a spindle: grey or white centre, brown edge. On the neck, the base of the panicle turns black and the head breaks."),
    steps: [
      name("Hold back the next urea dose until the spots stop spreading. Too much nitrogen makes blast worse."),
      name("Keep water standing in the field. Blast spreads faster in a dry field."),
      name("Look again in 3 days, especially after rain or heavy dew. Spray only if new spots keep appearing."),
      name("If you spray, use a product registered for rice blast (below) and follow its label for the dose."),
    ],
    registered: [
      { active: "Tricyclazole", formulation: "75% WP" }, { active: "Isoprothiolane", formulation: "40% EC" },
      { active: "Kasugamycin", formulation: "3% SL" }, { active: "Hexaconazole", formulation: "5% EC" },
      { active: "Carbendazim", formulation: "50% WP" }, { active: "Mancozeb", formulation: "75% WP" },
    ],
    model: MODEL,
  },
  bacterial_leaf_blight: {
    kind: "leaf", crop: PADDY, decision: "ACCEPTED_TRIAGE",
    guesses: [g("bacterial_leaf_blight", 0.88), g("leaf_scald", 0.06), g("tungro", 0.03)],
    signs: name("Leaves dry from the tip and edges in wavy yellow-to-white bands. Early in the morning, small milky drops can show on the leaf."),
    steps: [
      name("No spray cures it. Copper and bio-products on the list below only slow it down."),
      name("Stop nitrogen top-dressing for now, and do not let water from this field flow into others."),
      name("Drain the field for 2 to 3 days if you can, then flood again."),
      name("Next season, ask for a variety resistant to bacterial leaf blight, such as Improved Samba Mahsuri."),
    ],
    registered: [
      { active: "Copper Hydroxide", formulation: "53.8% DF" }, { active: "Tribasic Copper Sulfate", formulation: "34.5% SC" },
      { active: "Pseudomonas fluorescens", formulation: "1.5% WP" }, { active: "Bacillus subtilis", formulation: "2% AS" },
    ],
    model: MODEL,
  },
  healthy: {
    kind: "leaf", crop: PADDY, decision: "ACCEPTED_TRIAGE",
    guesses: [g("healthy", 0.94), g("brown_spot", 0.03)],
    steps: [name("Nothing to spray. Check the field again in 5 to 7 days, and photograph any leaf that changes.")],
    registered: [],
    model: MODEL,
  },
  unsure: {
    kind: "leaf", crop: PADDY, decision: "UNCERTAIN",
    guesses: [g("brown_spot", 0.46), g("narrow_brown_spot", 0.31), g("blast", 0.12)],
    steps: [
      name("Take one leaf close up, in shade, filling the photo with the spots."),
      name("Do not spray on this answer. Show the leaf to the village agriculture assistant."),
    ],
    registered: [],
    model: MODEL,
  },
};

export const PESTICIDE_SAMPLE: PesticideReading = {
  kind: "pesticide",
  composition: "Tricyclazole 75% WP",
  compositionConfirmed: false,
  categories: ["FUNGICIDE"],
  usesStatus: "MATCHED",
  uses: [{ crop: "Paddy (Rice)", targets: "Blast" }],
  usesNote: name("This may not list every registered crop. Check the official document or the label."),
  usesSourceUrl: EYE_SOURCES.fungicideUses,
  usesAsOf: EYE_SOURCES.usesAsOf,
  legalStatus: "NOT_ON_LIST",
  restrictions: [],
  legalSourceUrl: EYE_SOURCES.legal,
  legalAsOf: EYE_SOURCES.legalAsOf,
  printedMrpPaise: 48000,
  expiresOn: "2028-03",
  expired: false,
};

/** Nutrient roles (agronomy basics; the dose comes from the soil card). */
const ROLE: Record<string, LText> = {
  N: name("Nitrogen: green leaves and tillers. Too much makes paddy soft and invites blast and plant hoppers."),
  P2O5: name("Phosphorus: roots and early growth. Most useful at planting."),
  K2O: name("Potash: strong stems, fuller grain and better resistance to disease and lodging."),
  S: name("Sulphur: helps the plant use nitrogen; often short in paddy soils."),
};

export const FERTILIZER_SAMPLES: Record<string, FertilizerReading> = {
  urea: {
    kind: "fertilizer", product: name("Urea (neem coated)"),
    grade: [{ key: "N", pct: 46 }], packKg: 45, fcoGrade: true,
    roles: [{ key: "N", text: ROLE.N! }],
    timing: [
      name("Paddy: split it, never all at once. Some at planting, some at tillering (about 3 weeks), the rest when the panicle starts."),
      name("Put it on when the field has a thin layer of water, not when it is flowing out."),
    ],
    printedMrpPaise: 24200, expiresOn: null,
  },
  dap: {
    kind: "fertilizer", product: name("DAP (diammonium phosphate)"),
    grade: [{ key: "N", pct: 18 }, { key: "P2O5", pct: 46 }], packKg: 50, fcoGrade: true,
    roles: [{ key: "P2O5", text: ROLE.P2O5! }, { key: "N", text: ROLE.N! }],
    timing: [name("Paddy: at planting or in the last puddling, mixed into the soil. Not as a top-dressing.")],
    printedMrpPaise: 135000, expiresOn: null,
  },
};

export const EYE_SAMPLES: EyeSample[] = [
  { id: "blast", title: name("Leaf with blast"), kind: "leaf" },
  { id: "bacterial_leaf_blight", title: name("Leaf drying from the tip"), kind: "leaf" },
  { id: "healthy", title: name("Healthy leaf"), kind: "leaf" },
  { id: "unsure", title: name("Leaf it is unsure about"), kind: "leaf" },
  { id: "pesticide", title: name("Fungicide pack"), kind: "pesticide" },
  { id: "urea", title: name("Urea bag"), kind: "fertilizer" },
  { id: "dap", title: name("DAP bag"), kind: "fertilizer" },
  { id: "blurry", title: name("Blurry photo"), kind: "unclear" },
];
