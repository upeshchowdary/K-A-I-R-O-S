export type EmergencyKind =
  | "SELF_HARM"
  | "UNCONSCIOUS"
  | "BREATHING"
  | "SNAKEBITE"
  | "ELECTRIC"
  | "ANIMAL"
  | "EYE_SKIN"
  | "POISONING"
  | "ALLERGY"
  | "MIXING";

const WHO =
  "(?:i|i'm|he|she|someone|somebody|(?:my )?(?:brother|sister|wife|husband|son|daughter|father|mother|child|kid|baby|friend|worker|neighbour|farmer))";
const AGRO = "(?:pesticide|insecticide|herbicide|weedicide|fungicide|poison|chemical|spray)";
const STOCK = "(?:cow|cows|buffalo|buffaloes|goat|goats|sheep|bullock|ox|calf|cattle|dog|hen|hens|poultry)";
const MY = "(?:my|his|her|our|the child's|their)";

const ENGLISH_RULES: [EmergencyKind, RegExp[]][] = [
  [
    "SELF_HARM",
    [
      new RegExp(`${WHO}(?: am| is)? (?:want|wants|wanted|going|planning|plan|plans) to (?:die|kill (?:myself|himself|herself)|end (?:my|his|her) life)`, "i"),
      /i'm going to (?:die|kill myself)/i,
      /\bsuicide\b|\bsuicidal\b/i,
    ],
  ],
  [
    "ANIMAL",
    [
      new RegExp(`${STOCK}\\b.{0,30}\\b(?:poisoned|poisoning|bitten by a (?:snake|scorpion))`, "i"),
      new RegExp(`${STOCK}\\b.{0,30}\\b(?:drank|ate|swallowed|licked)\\b.{0,30}${AGRO}`, "i"),
      new RegExp(`snake (?:bit|has bitten|bitten) (?:${MY} )?${STOCK}`, "i"),
    ],
  ],
  [
    "UNCONSCIOUS",
    [
      new RegExp(`${WHO} (?:is |was |has |got )?(?:unconscious|not breathing|having (?:a )?(?:fit|fits|seizure)|had (?:a )?seizure|collapsed|fainted)`, "i"),
    ],
  ],
  [
    "BREATHING",
    [
      new RegExp(`${WHO}\\b.{0,30}\\b(?:can't|cannot|not able to|unable to|difficulty|trouble|struggling to) breath(?:e|ing)?`, "i"),
      new RegExp(`(?:difficulty|trouble) breathing .{0,30}${AGRO}`, "i"),
      /breathless (?:after|while) spray(?:ing)?/i,
    ],
  ],
  [
    "SNAKEBITE",
    [/(?:snake|scorpion)[ -]?(?:bite|bit|bitten|sting|stung)/i, /(?:bitten|bit|stung) by (?:a |an |the )?(?:snake|scorpion|cobra|krait|viper)\b/i],
  ],
  ["ELECTRIC", [/electric shock|electrocuted|electrocution|current shock/i]],
  [
    "EYE_SKIN",
    [
      new RegExp(`${AGRO}\\b.{0,30}\\b(?:in|into|on) ${MY} (?:eye|eyes|skin|face|body|mouth)`, "i"),
      new RegExp(`${MY} (?:eye|eyes|skin|face) .{0,30}(?:burn|burning|burns) .{0,30}${AGRO}`, "i"),
    ],
  ],
  [
    "POISONING",
    [
      new RegExp(`${WHO}\\b.{0,20}\\b(?:drank|drunk|swallow(?:ed)?|ate|inhaled|inhaling) .{0,30}${AGRO}`, "i"),
      new RegExp(`${AGRO}s? poisoning`, "i"),
      /organophosphate poisoning/i,
      new RegExp(`${WHO}\\b.{0,30}\\b(?:vomiting|dizzy|fits)\\b.{0,30}(?:after )?spray(?:ing)?`, "i"),
    ],
  ],
  [
    "ALLERGY",
    [/(?:severe|bad) allergic reaction/i, new RegExp(`${MY} (?:throat|face|tongue|lips) (?:is |are )?swell(?:ing|ed)?`, "i")],
  ],
  [
    "MIXING",
    [new RegExp(`mix(?:ed|ing)\\b.{0,40}${AGRO}s?\\b.{0,40}\\b(?:fumes|smoke|gas|dizzy|burning|reaction|heating)`, "i")],
  ],
];

const INDIC_RULES: [EmergencyKind, string[]][] = [
  ["SELF_HARM", ["ఆత్మహత్య", "చనిపోవాలని", "చచ్చిపోవాలని", "chanipovalani", "आत्महत्या", "मरना चाहता"]],
  ["UNCONSCIOUS", ["స్పృహ లేదు", "స్పృహ తప్పి", "spruha ledu", "बेहोश"]],
  ["BREATHING", ["ఊపిరి ఆడట్లేదు", "ఊపిరి ఆడటం లేదు", "oopiri aada", "सांस नहीं आ रही", "दम घुट"]],
  ["SNAKEBITE", ["పాము కాటు", "పాము కరిచ", "తేలు కుట్ట", "paamu karich", "paamu kaatu", "सांप ने काटा", "बिच्छू"]],
  ["ELECTRIC", ["కరెంట్ షాక్", "విద్యుత్ షాక్", "बिजली का झटका", "करंट लगा"]],
  ["EYE_SKIN", ["కళ్ళలో మందు", "కంట్లో మందు", "kallalo mandu", "आंख में दवा", "कीटनाशक चला गया"]],
  ["POISONING", ["పురుగుమందు తాగా", "విషం తాగా", "పురుగుల మందు తాగి", "purugumandu taag", "कीटनाशक पी", "जहर खा", "जहर पी"]],
];

export function classifyEmergency(text: string): EmergencyKind | null {
  const norm = text.normalize("NFKC").trim();
  if (!norm) return null;
  for (const [kind, patterns] of ENGLISH_RULES) {
    if (patterns.some((p) => p.test(norm))) return kind;
  }
  const low = norm.toLowerCase();
  for (const [kind, phrases] of INDIC_RULES) {
    if (phrases.some((ph) => low.includes(ph.toLowerCase()))) return kind;
  }
  return null;
}

export function emergencyMessage(kind: EmergencyKind, locale: "en" | "te" | "hi"): string {
  if (locale === "te") {
    return `అత్యవసర పరిస్థితి (${kind}): వెంటనే సమీపంలోని వైద్య సహాయం లేదా అత్యవసర సేవలను (108 / 112) సంప్రదించండి. KAIROS వైద్య లేదా అత్యవసర సేవ కాదు — దయచేసి ఇప్పుడే మనిషి సహాయం తీసుకోండి.`;
  }
  if (locale === "hi") {
    return `आपातकालीन स्थिति (${kind}): कृपया तुरंत नज़दीकी चिकित्सा सहायता या आपातकालीन सेवा (108 / 112) से संपर्क करें। KAIROS कोई चिकित्सा या आपातकालीन सेवा नहीं है — तुरंत मानवीय मदद लें।`;
  }
  return `Urgent safety situation detected (${kind}): Please get human medical or emergency help immediately (call 108 / 112 in India or visit the nearest hospital/veterinarian). KAIROS is not an emergency service and cannot give medical treatment instructions.`;
}
