/**
 * Do two independent vision opinions name the same crop and the same problem? Names come back as free
 * text ("Northern corn leaf blight" vs "Turcicum leaf blight"), so they are compared after mapping
 * known synonyms and dropping filler words. When in doubt this says "no": a false "agree" would let
 * Eye state a problem that only one model saw.
 */

const CROPS: [string, RegExp][] = [
  ["rice", /\b(rice|paddy|oryza)\b/i], ["maize", /\b(maize|corn|zea)\b/i], ["chilli", /\b(chil+i(es)?|chili pepper|hot pepper|capsicum annuum)\b/i],
  ["capsicum", /\b(bell pepper|capsicum|sweet pepper)\b/i], ["cotton", /\b(cotton|gossypium)\b/i], ["groundnut", /\b(groundnut|peanut|arachis)\b/i],
  ["turmeric", /\b(turmeric|curcuma)\b/i], ["cauliflower", /\bcauliflower\b/i], ["cabbage", /\bcabbage\b/i], ["sugarcane", /\b(sugar ?cane|saccharum)\b/i],
  ["tomato", /\btomato/i], ["potato", /\bpotato/i], ["brinjal", /\b(brinjal|eggplant|aubergine)\b/i], ["okra", /\b(okra|bhindi|lady'?s? ?finger)\b/i],
  ["banana", /\b(banana|plantain|musa)\b/i], ["mango", /\bmango/i], ["citrus", /\b(citrus|lemon|lime|orange|mosambi|sweet orange)\b/i],
  ["redgram", /\b(red ?gram|pigeon ?pea|tur|arhar)\b/i], ["blackgram", /\b(black ?gram|urd|urad)\b/i], ["greengram", /\b(green ?gram|mung|moong)\b/i],
  ["bengalgram", /\b(bengal ?gram|chick ?pea)\b/i], ["soybean", /\bsoy/i], ["wheat", /\bwheat\b/i], ["onion", /\bonion/i], ["coconut", /\bcoconut/i],
  ["grape", /\bgrape/i], ["papaya", /\bpapaya/i], ["cucumber", /\bcucumber/i], ["sunflower", /\bsunflower/i], ["sorghum", /\b(sorghum|jowar)\b/i],
  ["bajra", /\b(pearl millet|bajra)\b/i], ["tobacco", /\btobacco/i], ["castor", /\bcastor/i], ["sesame", /\b(sesame|gingelly|til)\b/i],
];

/** Same plant, by a canonical key; null when either is unknown. */
export function cropKey(name: string): string | null {
  if (!name || /^(unknown|cannot tell|not sure)$/i.test(name.trim())) return null;
  const hit = CROPS.find(([, rx]) => rx.test(name));
  return hit ? hit[0] : name.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z ]/g, " ").trim().split(/\s+/).pop() ?? null;
}

/** Synonym groups: any two names in one group are the same problem. */
const SAME: RegExp[] = [
  /northern (corn )?leaf blight|turcicum|exserohilum/i,
  /southern (corn )?leaf blight|maydis leaf blight|bipolaris maydis/i,
  /common rust|puccinia sorghi|maize rust|corn rust/i,
  /gr[ae]y leaf spot|cercospora zeae/i,
  /fall armyworm|spodoptera frugiperda/i,
  /early leaf spot|cercospora arachidicola|\btikka\b/i,
  /late leaf spot|phaeoisariopsis|cercosporidium personatum|nothopassalora/i,
  /groundnut rust|peanut rust|puccinia arachidis/i,
  /(rice )?blast|pyricularia|magnaporthe|neck rot|node blast|collar rot/i,
  /bacterial (leaf )?blight|xanthomonas oryzae|\bblb\b/i,
  /brown spot|helminthosporium|bipolaris oryzae|cochliobolus/i,
  /sheath blight|rhizoctonia/i,
  /false smut|ustilaginoidea/i,
  /tungro/i,
  /late blight|phytophthora infestans/i,
  /early blight|alternaria solani/i,
  /(leaf )?curl|begomovirus|gemini ?virus/i,
  /black sigatoka|black leaf streak|mycosphaerella fijiensis|pseudocercospora fijiensis/i,
  /yellow sigatoka|mycosphaerella musicola/i,
  /powdery mildew|erysiphe|oidium|leveillula/i,
  /downy mildew|peronospora|plasmopara|sclerospora/i,
  /red rot|colletotrichum falcatum/i,
  /anthracnose|colletotrichum/i,
  /whitefl(y|ies)|bemisia/i,
  /thrips|scirtothrips|thripidae/i,
  /aphids?\b|aphididae/i,
  /mites?\b|tetranychus|polyphagotarsonemus/i,
  /pink bollworm|pectinophora/i,
  /leaf miner|leafminer/i,
];

const FILLER = new Set(["leaf", "leaves", "disease", "infection", "infected", "damage", "symptoms", "of", "on", "the", "and", "a", "an", "with",
  "plant", "crop", "possible", "likely", "severe", "mild", "early", "stage", "caused", "by", "fungal", "bacterial", "viral"]);
const words = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, (m) => ` ${m.slice(1, -1)} `).replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w && !FILLER.has(w));

export const isHealthy = (s: string) => /^\s*(healthy( leaf| plant| crop)?|no (visible )?(disease|problem|pest)s?( seen)?|none)\s*$/i.test(s);
export const isUnknown = (s: string) => !s.trim() || /cannot[ _]tell|^unknown$|not sure|unclear/i.test(s);

/** Same problem? Healthy only matches healthy; "cannot tell" matches nothing. */
export function sameCondition(a: string, b: string): boolean {
  if (isUnknown(a) || isUnknown(b)) return false;
  if (isHealthy(a) || isHealthy(b)) return isHealthy(a) && isHealthy(b);
  const ga = SAME.findIndex((rx) => rx.test(a));
  const gb = SAME.findIndex((rx) => rx.test(b));
  if (ga >= 0 || gb >= 0) {
    // "early blight" must not match "late blight": both names must sit in the same group, and only that one
    if (ga !== gb) return false;
    const other = SAME.findIndex((rx, i) => i !== ga && rx.test(a) !== rx.test(b) && (rx.test(a) || rx.test(b)));
    return other < 0;
  }
  const wa = words(a), wb = words(b);
  if (!wa.length || !wb.length) return false;
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  return short.every((w) => long.includes(w)); // "leaf spot" vs "cercospora leaf spot" agree; "leaf spot" vs "leaf blight" do not
}
