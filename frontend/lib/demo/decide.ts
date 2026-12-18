/**
 * FE-04 fixtures: F02 scenarios, F05 groups, F06 knowledge, F11 schemes, F09 assistant scripts, F10 actions.
 * All synthetic and illustrative. Schemes are SAMPLE rules, not real government schemes.
 */
import { rupees, divRound, type Paise } from "../format";
import type { LText, ActionState, SourceRef } from "./types";

// ----------------------------------------------------------------- F02 scenarios
export interface ScenarioOption {
  id: string; label: LText; kind: "baseline" | "alternative";
  margin: { p10: Paise; p50: Paise; p90: Paise };
  cashNeed: Paise; waterMm: number; labourDays: number;
  feasible: boolean; blockedBy?: "cash" | "water"; blockedNote?: LText;
  support: "supported" | "assumed-yield"; note: LText;
}
export interface Scenario {
  id: string; title: LText; fieldIds: string[]; seasonId: string; created: string; expires: string; status: "current" | "expired";
  limits: { cash: Paise; waterMm: number; labourDays: number };
  assumptions: LText[]; missing: LText[]; options: ScenarioOption[];
}
const m = (a: number, b: number, c: number) => ({ p10: rupees(a), p50: rupees(b), p90: rupees(c) });
export const SCENARIOS: Scenario[] = [
  { id: "scn-dsr-vs-transplant", seasonId: "ssn-rabi-2026", fieldIds: ["fld-canal", "fld-east"], created: "2026-11-01", expires: "2026-12-20", status: "current",
    title: { en: "Rabi paddy: keep transplanting or change method?", te: "రబీ వరి: నాట్లు కొనసాగించాలా, పద్ధతి మార్చాలా?", hi: "रबी धान: रोपाई जारी रखें या तरीका बदलें?" },
    limits: { cash: rupees(9000), waterMm: 1100, labourDays: 30 },
    assumptions: [{ en: "Prices from the sample forecast range for March–April." }, { en: "Normal rainfall pattern; canal water available until 31 March." }],
    missing: [{ en: "Your exact water allocation from the canal society is not recorded." }],
    options: [
      { id: "o-base", kind: "baseline", label: { en: "Current plan: transplanted, continuous flooding", te: "ప్రస్తుత ప్రణాళిక: నాట్లు, నిరంతర నీరు", hi: "मौजूदा योजना: रोपाई, लगातार पानी" }, margin: m(18000, 26000, 33000), cashNeed: rupees(7600), waterMm: 1050, labourDays: 26, feasible: true, support: "supported", note: { en: "No change — the comparison anchor." } },
      { id: "o-awd", kind: "alternative", label: { en: "Alternate wetting and drying (AWD)", te: "నీటిని మార్చి మార్చి పెట్టడం (AWD)", hi: "बारी-बारी सिंचाई (AWD)" }, margin: m(19000, 27000, 33500), cashNeed: rupees(7400), waterMm: 820, labourDays: 27, feasible: true, support: "supported", note: { en: "Less water; similar middle estimate." } },
      { id: "o-dsr", kind: "alternative", label: { en: "Direct-seeded rice (DSR)", te: "నేరుగా విత్తే వరి (DSR)", hi: "सीधी बुवाई धान (DSR)" }, margin: m(15000, 27500, 36000), cashNeed: rupees(6900), waterMm: 880, labourDays: 18, feasible: true, support: "supported", note: { en: "Wider range: weed risk lowers the low estimate." } },
      { id: "o-hybrid", kind: "alternative", label: { en: "Hybrid seed, transplanted", te: "హైబ్రిడ్ విత్తనం, నాట్లు", hi: "हाइब्रिड बीज, रोपाई" }, margin: m(17000, 29000, 37000), cashNeed: rupees(14200), waterMm: 1080, labourDays: 27, feasible: false, blockedBy: "cash", blockedNote: { en: "Needs ₹14,200 cash before March; only ₹9,000 is available after loan repayment.", te: "మార్చికి ముందు ₹14,200 నగదు కావాలి; ₹9,000 మాత్రమే ఉంది.", hi: "मार्च से पहले ₹14,200 नकद चाहिए; केवल ₹9,000 उपलब्ध।" }, support: "supported", note: { en: "Highest middle estimate, but blocked." } },
    ] },
  { id: "scn-pulses-rabi", seasonId: "ssn-rabi-2026", fieldIds: ["fld-palm"], created: "2026-11-25", expires: "2026-12-10", status: "current",
    title: { en: "Palm-row field after harvest: fallow or pulses?", te: "కోత తర్వాత తాటి వరుస పొలం: ఖాళీగా ఉంచాలా, పప్పుధాన్యాలా?", hi: "कटाई के बाद ताड़ कतार खेत: खाली या दलहन?" },
    limits: { cash: rupees(4000), waterMm: 150, labourDays: 8 },
    assumptions: [{ en: "Residual soil moisture after paddy; no extra irrigation." }],
    missing: [{ en: "No local yield data for black gram on this field — yield is assumed." }],
    options: [
      { id: "o-fallow", kind: "baseline", label: { en: "Leave fallow", te: "ఖాళీగా ఉంచడం", hi: "खाली छोड़ें" }, margin: m(0, 0, 0), cashNeed: rupees(0), waterMm: 0, labourDays: 0, feasible: true, support: "supported", note: { en: "No cost, no income." } },
      { id: "o-blackgram", kind: "alternative", label: { en: "Black gram on residual moisture", te: "మిగిలిన తేమలో మినుము", hi: "अवशिष्ट नमी पर उड़द" }, margin: m(-1500, 6200, 11000), cashNeed: rupees(3200), waterMm: 60, labourDays: 6, feasible: true, support: "assumed-yield", note: { en: "Financial comparison only — yield is an assumption, not a crop model." } },
      { id: "o-summer-paddy", kind: "alternative", label: { en: "Summer paddy", te: "వేసవి వరి", hi: "गर्मी का धान" }, margin: m(4000, 15000, 22000), cashNeed: rupees(3900), waterMm: 900, labourDays: 8, feasible: false, blockedBy: "water", blockedNote: { en: "Needs about 900 mm of water; canal supply is not scheduled after March.", te: "సుమారు 900 మి.మీ నీరు కావాలి; మార్చి తర్వాత కాలువ నీరు లేదు.", hi: "लगभग 900 मिमी पानी चाहिए; मार्च के बाद नहर आपूर्ति नहीं।" }, support: "supported", note: { en: "Blocked by water." } },
    ] },
];

// ----------------------------------------------------------------- F05 groups
export interface Group {
  id: string; title: LText; productId: string; unit: "kg" | "bag"; minOrder: number; deadline: string; cluster: LText;
  myQty: number; others: number[]; /** anonymised quantities of other members (never identities) */
  offers: { id: string; seller: LText; unitPrice: Paise; delivery: Paise; minQty: number; stock: number; expires: string; terms: LText }[];
  revision: number;
}
export const GROUPS: Group[] = [
  { id: "grp-urea-kothapalli", productId: "prd-urea", unit: "bag", minOrder: 15, deadline: "2026-12-10T12:30:00Z", revision: 3,
    title: { en: "Urea for Rabi top-dressing", te: "రబీ పై ఎరువు కోసం యూరియా", hi: "रबी ऊपरी खाद हेतु यूरिया" }, cluster: { en: "Kothapalli cluster (sample)" },
    myQty: 2, others: [3, 4, 4, 5],
    offers: [
      { id: "off-u1", seller: { en: "Sample fertiliser depot" }, unitPrice: rupees(266.5), delivery: rupees(400), minQty: 15, stock: 60, expires: "2026-12-11T12:30:00Z", terms: { en: "Delivered to the village store on 14 Dec. Cancel free before dispatch." } },
      { id: "off-u2", seller: { en: "Sample cooperative" }, unitPrice: rupees(266.5), delivery: rupees(0), minQty: 30, stock: 40, expires: "2026-12-11T12:30:00Z", terms: { en: "Pickup only; minimum 30 bags." } },
    ] },
  { id: "grp-seed-bpt", productId: "prd-seed-bpt", unit: "kg", minOrder: 50, deadline: "2026-12-15T12:30:00Z", revision: 1,
    title: { en: "Certified BPT 5204 seed for next Kharif", te: "తదుపరి ఖరీఫ్ కోసం ధృవీకృత BPT 5204 విత్తనం", hi: "अगले खरीफ हेतु प्रमाणित BPT 5204 बीज" }, cluster: { en: "Kothapalli cluster (sample)" },
    myQty: 30, others: [10, 20],
    offers: [{ id: "off-s1", seller: { en: "Sample seed corporation outlet" }, unitPrice: rupees(62), delivery: rupees(300), minQty: 50, stock: 500, expires: "2026-12-16T12:30:00Z", terms: { en: "Certified seed, tag shown on delivery. Minimum 50 kg per group order." } }] },
];

/** Exact allocation: unit price × qty + delivery split by quantity; leftover paise go to the largest shares first (deterministic). */
export function allocate(total: Paise, shares: number[]): Paise[] {
  const sum = shares.reduce((a, b) => a + b, 0);
  if (sum === 0) return shares.map(() => 0 as Paise);
  const base = shares.map((s) => Math.floor((total * s) / sum));
  let rest = total - base.reduce((a, b) => a + b, 0);
  const order = shares.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) base[order[k]![1]]! += 1;
  return base as Paise[];
}
export const myGroupCost = (g: Group, offerIdx = 0, myQty = g.myQty) => {
  const o = g.offers[offerIdx]!;
  const shares = [myQty, ...g.others];
  const deliv = allocate(o.delivery, shares);
  return { goods: (o.unitPrice * myQty) as Paise, delivery: deliv[0]!, total: (o.unitPrice * myQty + deliv[0]!) as Paise, groupQty: shares.reduce((a, b) => a + b, 0), perUnit: myQty ? divRound(o.unitPrice * myQty + deliv[0]!, myQty) as Paise : (0 as Paise) };
};

// ----------------------------------------------------------------- F06 knowledge
export type EvidenceTier = "farmer-report" | "association" | "adjusted-estimate" | "experiment";
export interface Guidance {
  id: string; title: LText; summary: LText; crop: string; stage: LText; region: LText; tier: EvidenceTier;
  effect?: LText; cohortN: number | null; method: LText; limitations: LText[]; contraindications: LText[]; related: string[];
  appliesToFarm: "yes" | "insufficient"; reviewed: string; source: SourceRef;
}
const SYN: SourceRef = { id: "src-syn-ev", kind: "reviewed-guidance", name: { en: "Synthetic evidence summary (demo — not a real study)" } };
export const GUIDANCE: Guidance[] = [
  { id: "kn-awd-irrigation", crop: "paddy", tier: "adjusted-estimate", cohortN: 42, appliesToFarm: "yes", reviewed: "2026-10-12", source: SYN, related: ["kn-split-nitrogen"],
    title: { en: "Alternate wetting and drying (AWD) in transplanted paddy", te: "నాటిన వరిలో నీరు మార్చి మార్చి పెట్టడం (AWD)", hi: "रोपे धान में बारी-बारी सिंचाई (AWD)" },
    summary: { en: "In comparable sample farms, AWD used less irrigation water with little change in yield.", te: "పోలిన నమూనా పొలాల్లో AWD తక్కువ నీటితో దిగుబడిలో పెద్ద మార్పు లేకుండా ఉంది.", hi: "समान नमूना खेतों में AWD से कम पानी, उपज में मामूली बदलाव।" },
    stage: { en: "Tillering to panicle initiation" }, region: { en: "Delta, canal-irrigated (sample)" },
    effect: { en: "Water use 18–28% lower; yield change −3% to +2% (adjusted range)." },
    method: { en: "Matched comparison of 42 consented sample farms, adjusted for soil, sowing date and variety. Not a randomised trial." },
    limitations: [{ en: "Few farms on black clay soils." }, { en: "Depends on reliable canal timing." }],
    contraindications: [{ en: "Avoid drying during flowering." }] },
  { id: "kn-split-nitrogen", crop: "paddy", tier: "experiment", cohortN: 12, appliesToFarm: "yes", reviewed: "2026-08-02", source: SYN, related: ["kn-awd-irrigation"],
    title: { en: "Splitting nitrogen top-dressing into stages", te: "నత్రజని పై ఎరువును దశలుగా వేయడం", hi: "नाइट्रोजन ऊपरी खाद को चरणों में देना" },
    summary: { en: "Synthetic field-trial summary: split timing improved nitrogen use in trial plots. No dose is given here — follow local extension advice.", te: "కృత్రిమ పరీక్ష సారాంశం: దశలవారీగా వేయడం మెరుగైంది. మోతాదు ఇవ్వబడదు.", hi: "कृत्रिम परीक्षण सारांश: चरणबद्ध समय बेहतर रहा। खुराक नहीं दी गई।" },
    stage: { en: "Tillering and panicle initiation" }, region: { en: "Delta (sample trial plots)" },
    effect: { en: "Grain yield +2% to +7% in sample trial plots." },
    method: { en: "Synthetic randomised plot trial, 12 plots, 2 seasons." },
    limitations: [{ en: "Small number of plots." }, { en: "Trial plots managed more closely than farms." }], contraindications: [] },
  { id: "kn-zinc-nursery", crop: "paddy", tier: "farmer-report", cohortN: 3, appliesToFarm: "insufficient", reviewed: "2026-11-20", source: SYN, related: [],
    title: { en: "Zinc in the nursery bed", te: "నారుమడిలో జింక్", hi: "नर्सरी में जिंक" },
    summary: { en: "A few farmers reported greener seedlings. Too few reports to estimate an effect.", te: "కొందరు రైతులు పచ్చని నారు అన్నారు. ప్రభావం అంచనాకు నివేదికలు తక్కువ.", hi: "कुछ किसानों ने हरी पौध बताई। प्रभाव अनुमान हेतु रिपोर्ट कम।" },
    stage: { en: "Nursery" }, region: { en: "Delta (sample)" },
    method: { en: "Farmer reports only. Fewer than 5 reports: details suppressed for privacy." },
    limitations: [{ en: "Not an estimate of effect." }], contraindications: [] },
];

// ----------------------------------------------------------------- F11 schemes (three-valued rules)
export type Tri = true | false | null; // null = unknown
export type Rule =
  | { op: "AND" | "OR"; args: Rule[] } | { op: "NOT"; arg: Rule }
  | { op: "LTE" | "GTE"; fact: string; value: number } | { op: "EQ"; fact: string; value: string | boolean } | { op: "EXISTS"; fact: string };
export function evalRule(r: Rule, facts: Record<string, string | number | boolean | undefined>): Tri {
  switch (r.op) {
    case "AND": { const v = r.args.map((a) => evalRule(a, facts)); return v.includes(false) ? false : v.includes(null) ? null : true; }
    case "OR": { const v = r.args.map((a) => evalRule(a, facts)); return v.includes(true) ? true : v.includes(null) ? null : false; }
    case "NOT": { const v = evalRule(r.arg, facts); return v === null ? null : !v; }
    case "EXISTS": return facts[r.fact] !== undefined;
    default: {
      const f = facts[r.fact];
      if (f === undefined) return null;
      if (r.op === "EQ") return f === r.value;
      return r.op === "LTE" ? Number(f) <= r.value : Number(f) >= r.value;
    }
  }
}
export interface SchemeClause { id: string; text: LText; rule: Rule }
export interface Scheme {
  id: string; title: LText; kind: LText; authority: LText; version: string; effective: string; expires: string; summary: LText;
  clauses: SchemeClause[]; documents: LText[]; officialUrl: string; synthetic: true;
}
export const FACT_LABELS: Record<string, LText> = {
  landAcres: { en: "Land holding (acres)", te: "భూమి (ఎకరాలు)", hi: "भूमि (एकड़)" },
  ownsLand: { en: "Land recorded in your name", te: "భూమి మీ పేరు మీద ఉందా", hi: "भूमि आपके नाम पर दर्ज" },
  taxPayer: { en: "Income-tax payer in household", te: "ఇంట్లో ఆదాయపు పన్ను చెల్లింపుదారు", hi: "परिवार में आयकरदाता" },
  cropNotified: { en: "Crop is notified for the season", te: "పంట సీజన్‌కు ప్రకటించబడింది", hi: "फसल मौसम हेतु अधिसूचित" },
  hasBankAccount: { en: "Has a bank account (yes/no only)", te: "బ్యాంక్ ఖాతా ఉందా (అవును/కాదు)", hi: "बैंक खाता है (हाँ/नहीं)" },
};
export const SCHEMES: Scheme[] = [
  { id: "sch-demo-income-support", synthetic: true, version: "sample-v2", effective: "2026-04-01", expires: "2027-03-31", officialUrl: "https://www.myscheme.gov.in/",
    title: { en: "Sample income-support scheme (synthetic rules)", te: "నమూనా ఆదాయ మద్దతు పథకం (కృత్రిమ నియమాలు)", hi: "नमूना आय सहायता योजना (कृत्रिम नियम)" },
    kind: { en: "Income support" }, authority: { en: "Synthetic example — not a government scheme" },
    summary: { en: "Example of how eligibility rules are checked. Real schemes and amounts are on official portals." },
    clauses: [
      { id: "c1", text: { en: "Land is recorded in the applicant's name." }, rule: { op: "EQ", fact: "ownsLand", value: true } },
      { id: "c2", text: { en: "No income-tax payer in the household." }, rule: { op: "EQ", fact: "taxPayer", value: false } },
      { id: "c3", text: { en: "Has a bank account for transfer." }, rule: { op: "EQ", fact: "hasBankAccount", value: true } },
    ], documents: [{ en: "Land record" }, { en: "Identity document (shown at the office — not collected by KAIROS)" }] },
  { id: "sch-demo-crop-insurance", synthetic: true, version: "sample-v1", effective: "2026-06-01", expires: "2026-12-31", officialUrl: "https://www.myscheme.gov.in/",
    title: { en: "Sample crop-insurance scheme (synthetic rules)", te: "నమూనా పంట బీమా పథకం (కృత్రిమ నియమాలు)", hi: "नमूना फसल बीमा योजना (कृत्रिम नियम)" },
    kind: { en: "Insurance" }, authority: { en: "Synthetic example — not a government scheme" },
    summary: { en: "Example: the crop must be notified for the season and the land size within limits." },
    clauses: [
      { id: "c1", text: { en: "Crop is notified for this season." }, rule: { op: "EQ", fact: "cropNotified", value: true } },
      { id: "c2", text: { en: "Land holding up to 5 acres." }, rule: { op: "LTE", fact: "landAcres", value: 5 } },
    ], documents: [{ en: "Sowing certificate" }, { en: "Land record" }] },
  { id: "sch-demo-farm-mechanisation", synthetic: true, version: "sample-v1", effective: "2026-04-01", expires: "2027-03-31", officialUrl: "https://www.myscheme.gov.in/",
    title: { en: "Sample farm-machinery support (synthetic rules)", te: "నమూనా వ్యవసాయ యంత్ర మద్దతు (కృత్రిమ నియమాలు)", hi: "नमूना कृषि यंत्र सहायता (कृत्रिम नियम)" },
    kind: { en: "Equipment" }, authority: { en: "Synthetic example — not a government scheme" },
    summary: { en: "Example: holdings above 2.5 acres qualify only through a group application." },
    clauses: [{ id: "c1", text: { en: "Land holding up to 2.5 acres (individual application)." }, rule: { op: "LTE", fact: "landAcres", value: 2.5 } }],
    documents: [{ en: "Land record" }, { en: "Quotation from a listed dealer" }] },
];

// ----------------------------------------------------------------- F10 actions
export interface ActionTerms { recipient: LText; item: LText; qty: string; unitCost: Paise; fees: Paise; total: Paise; delivery: LText; cancellation: LText; sharedData: LText; versions: string; expires: string }
export interface DemoAction { id: string; title: LText; type: string; origin: { href: string; label: LText }; initial: ActionState; history: { state: ActionState; at: string; note?: LText }[]; terms: ActionTerms; receipts?: LText[] }
const T = (o: Omit<ActionTerms, "total"> & { qtyN: number }): ActionTerms => { const { qtyN, ...r } = o; return { ...r, total: (r.unitCost * qtyN + r.fees) as Paise }; };
export const ACTIONS: DemoAction[] = [
  { id: "act-input-order", type: "SUBMIT_APPROVED_ORDER", initial: "PREVIEWED", origin: { href: "/app/inputs/quotes", label: { en: "From: Compare quotes" } },
    title: { en: "Order Sample insecticide A, 500 g", te: "నమూనా పురుగుమందు A, 500 గ్రా ఆర్డర్", hi: "नमूना कीटनाशक A, 500 ग्रा ऑर्डर" },
    history: [{ state: "PREVIEWED", at: "2026-12-06T03:10:00Z" }],
    terms: T({ recipient: { en: "Sample agri store, Kothapalli (synthetic)" }, item: { en: "Sample insecticide A, sealed 500 g pack" }, qty: "1 × 500 g", qtyN: 1, unitCost: rupees(300), fees: rupees(0), delivery: { en: "Pickup at store by 10 Dec" }, cancellation: { en: "Free cancellation before pickup" }, sharedData: { en: "Your first name and phone would be shared with the store (demo: nothing is shared)" }, versions: "quote qt-1 · rule table sample-v3", expires: "2026-12-10T12:30:00Z" }) },
  { id: "act-urea-rfq", type: "SEND_RFQ", initial: "QUEUED", origin: { href: "/app/inputs/groups/grp-urea-kothapalli", label: { en: "From: Group buying" } },
    title: { en: "Request quotes for group urea", te: "సమూహ యూరియా కోసం కొటేషన్ అభ్యర్థన", hi: "समूह यूरिया हेतु कोटेशन अनुरोध" },
    history: [{ state: "PREVIEWED", at: "2026-12-04T05:00:00Z" }, { state: "APPROVED", at: "2026-12-04T05:02:00Z" }, { state: "QUEUED", at: "2026-12-04T05:02:30Z" }],
    terms: T({ recipient: { en: "2 sample suppliers (anonymous group request)" }, item: { en: "Urea 45 kg bags" }, qty: "18 bags (group)", qtyN: 0, unitCost: rupees(0), fees: rupees(0), delivery: { en: "Quotes only — no purchase" }, cancellation: { en: "Can be withdrawn any time" }, sharedData: { en: "Group total and village cluster only — no member identities" }, versions: "group rev 3", expires: "2026-12-10T12:30:00Z" }) },
  { id: "act-harvest-transport", type: "RESERVE_APPROVED_SERVICE", initial: "RECONCILIATION_REQUIRED", origin: { href: "/app/markets/harvest", label: { en: "From: Harvest & sale options" } },
    title: { en: "Reserve tractor transport to Tenali, 14 Dec", te: "14 డిసెంబర్ తెనాలికి ట్రాక్టర్ రవాణా", hi: "14 दिसंबर तेनाली तक ट्रैक्टर परिवहन" },
    history: [{ state: "PREVIEWED", at: "2026-12-05T04:00:00Z" }, { state: "APPROVED", at: "2026-12-05T04:03:00Z" }, { state: "QUEUED", at: "2026-12-05T04:03:20Z" }, { state: "SUBMITTING", at: "2026-12-05T04:04:00Z" }, { state: "SUBMITTED", at: "2026-12-05T04:04:30Z" }, { state: "RECONCILIATION_REQUIRED", at: "2026-12-05T11:00:00Z", note: { en: "Provider confirmed a different time (16:00 instead of 08:00). Review needed — no automatic retry." } }],
    terms: T({ recipient: { en: "Sample transport operator (synthetic)" }, item: { en: "Tractor with trailer, farm → Tenali sample mandi" }, qty: "1 trip", qtyN: 1, unitCost: rupees(1800), fees: rupees(0), delivery: { en: "14 Dec, 08:00 pickup at North field" }, cancellation: { en: "Free until 13 Dec 18:00" }, sharedData: { en: "Village and pickup point only" }, versions: "harvest option B · forecast 6 Dec", expires: "2026-12-13T12:30:00Z" }) },
  { id: "act-expense-record", type: "RECORD_APPROVED_EXPENSE", initial: "RECONCILED", origin: { href: "/app/money/ledger", label: { en: "From: Ledger" } },
    title: { en: "Record transport expense from receipt", te: "రసీదు నుండి రవాణా ఖర్చు నమోదు", hi: "रसीद से परिवहन खर्च दर्ज" },
    history: [{ state: "PREVIEWED", at: "2026-11-30T09:00:00Z" }, { state: "APPROVED", at: "2026-11-30T09:01:00Z" }, { state: "CONFIRMED", at: "2026-11-30T09:01:05Z" }, { state: "RECONCILED", at: "2026-11-30T09:02:00Z" }],
    terms: T({ recipient: { en: "Your ledger (local)" }, item: { en: "Tractor trip to mandi (1 of 2)" }, qty: "1", qtyN: 1, unitCost: rupees(3000), fees: rupees(0), delivery: { en: "—" }, cancellation: { en: "Reverse through the ledger" }, sharedData: { en: "None" }, versions: "receipt FD-1209", expires: "2026-12-30T12:30:00Z" }), receipts: [{ en: "Receipt matched once to ledger entry led-e9" }] },
  { id: "act-group-allocation", type: "SUBMIT_APPROVED_ORDER", initial: "PARTIALLY_CONFIRMED", origin: { href: "/app/inputs/groups/grp-urea-kothapalli", label: { en: "From: Group buying" } },
    title: { en: "Your share of group urea (2 bags)", te: "సమూహ యూరియాలో మీ వాటా (2 బస్తాలు)", hi: "समूह यूरिया में आपका हिस्सा (2 बोरी)" },
    history: [{ state: "PREVIEWED", at: "2026-11-28T06:00:00Z" }, { state: "APPROVED", at: "2026-11-28T06:05:00Z" }, { state: "QUEUED", at: "2026-11-28T06:05:10Z" }, { state: "SUBMITTED", at: "2026-11-28T06:06:00Z" }, { state: "PARTIALLY_CONFIRMED", at: "2026-12-02T10:00:00Z", note: { en: "Supplier confirmed 1 of 2 bags in the first lot." } }],
    terms: T({ recipient: { en: "Sample fertiliser depot (synthetic)" }, item: { en: "Urea 45 kg bag" }, qty: "2 bags", qtyN: 2, unitCost: rupees(266.5), fees: rupees(44.44), delivery: { en: "Village store, 14 Dec" }, cancellation: { en: "Cannot cancel after supplier confirmation" }, sharedData: { en: "Quantity and village cluster only" }, versions: "group rev 3 · offer off-u1", expires: "2026-12-11T12:30:00Z" }), receipts: [{ en: "Partial delivery note: 1 bag (synthetic)" }] },
];

/** Allowed transitions for the local demo state machine. */
export const NEXT: Partial<Record<ActionState, ActionState[]>> = {
  PREVIEWED: ["APPROVED", "CANCELLED", "EXPIRED"], APPROVED: ["QUEUED", "CANCELLED"], QUEUED: ["SUBMITTING", "CANCELLED"],
  SUBMITTING: ["SUBMITTED", "FAILED"], SUBMITTED: ["CONFIRMED", "PARTIALLY_CONFIRMED", "FAILED", "RECONCILIATION_REQUIRED"],
  PARTIALLY_CONFIRMED: ["CONFIRMED", "RECONCILIATION_REQUIRED"], RECONCILIATION_REQUIRED: ["RECONCILED"], CONFIRMED: ["RECONCILED"],
};
/** Terms fingerprint (FNV-1a) — shows the approval is bound to these exact terms. */
export function termsHash(t: ActionTerms): string {
  const s = JSON.stringify(t);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

// ----------------------------------------------------------------- F09 assistant scripts
export interface AskScript { id: string; match: string[]; prompt: LText; reply: LText; card?: { kind: "price" | "expense" | "scheme" | "photo" | "evidence"; href: string; label: LText }; confirm?: { field: LText; heard: string; options: string[] } }
export const ASK_SCRIPTS: AskScript[] = [
  { id: "ask-price", match: ["price", "mandi", "ధర", "कीमत", "rate"], prompt: { en: "What is the paddy price at Guntur today?", te: "ఈరోజు గుంటూరులో వరి ధర ఎంత?", hi: "आज गुंटूर में धान का भाव क्या है?" },
    reply: { en: "The last observed modal price at the Guntur sample mandi is shown below with its date. The forecast range is separate and is not an offer.", te: "గుంటూరు నమూనా మండీలో చివరి మోడల్ ధర తేదీతో క్రింద ఉంది. అంచనా పరిధి వేరు, అది ఆఫర్ కాదు.", hi: "गुंटूर नमूना मंडी का अंतिम मॉडल भाव तारीख सहित नीचे है। पूर्वानुमान सीमा अलग है, यह प्रस्ताव नहीं।" },
    card: { kind: "price", href: "/app/markets/mkt-guntur", label: { en: "View market prices" } } },
  { id: "ask-expense", match: ["expense", "diesel", "spent", "ఖర్చు", "खर्च"], prompt: { en: "Add twelve hundred rupees for diesel", te: "డీజిల్‌కు పన్నెండు వందలు ఖర్చు జోడించు", hi: "डीज़ल के लिए बारह सौ रुपये खर्च जोड़ो" },
    reply: { en: "Before I prepare an expense draft, please confirm the amount I heard.", te: "ఖర్చు ముసాయిదా ముందు, నేను విన్న మొత్తాన్ని నిర్ధారించండి.", hi: "खर्च मसौदे से पहले, सुनी गई राशि की पुष्टि करें।" },
    confirm: { field: { en: "Amount" }, heard: "₹1,200", options: ["₹1,200", "₹200", "₹12,000"] },
    card: { kind: "expense", href: "/app/money/entries/new?amount=1200&desc=Diesel%20for%20pump", label: { en: "Open expense draft" } } },
  { id: "ask-photo", match: ["photo", "leaf", "disease", "sick", "ఆకు", "पत्ती"], prompt: { en: "My leaves have brown spots — here is a photo", te: "ఆకులపై గోధుమ మచ్చలు — ఫోటో ఇదిగో", hi: "पत्तियों पर भूरे धब्बे — यह फ़ोटो" },
    reply: { en: "The sample photo is clear, but KAIROS does not diagnose crop disease or suggest chemicals or doses. Please show the field to your local agriculture officer. You can record this as an observation.", te: "నమూనా ఫోటో స్పష్టంగా ఉంది, కానీ KAIROS వ్యాధి నిర్ధారణ చేయదు, మందులు/మోతాదులు చెప్పదు. స్థానిక వ్యవసాయ అధికారికి చూపించండి.", hi: "नमूना फ़ोटो साफ़ है, पर KAIROS रोग निदान या दवा/खुराक नहीं बताता। स्थानीय कृषि अधिकारी को दिखाएँ।" },
    card: { kind: "photo", href: "/app/farm/fields/fld-east", label: { en: "Add observation to East field" } } },
  { id: "ask-scheme", match: ["scheme", "subsidy", "eligible", "పథకం", "योजना"], prompt: { en: "Am I eligible for income support?", te: "నాకు ఆదాయ మద్దతు అర్హత ఉందా?", hi: "क्या मैं आय सहायता के योग्य हूँ?" },
    reply: { en: "Based on the sample rules, the result is unknown: some facts are missing. Supplying them may change the result. Only the official office decides eligibility.", te: "నమూనా నియమాల ప్రకారం ఫలితం తెలియదు: కొన్ని వివరాలు లేవు. అర్హతను అధికారిక కార్యాలయమే నిర్ణయిస్తుంది.", hi: "नमूना नियमों के अनुसार परिणाम अज्ञात: कुछ तथ्य नहीं हैं। पात्रता केवल आधिकारिक कार्यालय तय करता है।" },
    card: { kind: "scheme", href: "/app/schemes/sch-demo-income-support", label: { en: "Check eligibility" } } },
  { id: "ask-awd", match: ["water", "awd", "irrigation", "నీరు", "पानी"], prompt: { en: "Can I save water in my rabi paddy?", te: "రబీ వరిలో నీరు ఆదా చేయవచ్చా?", hi: "रबी धान में पानी बचा सकता हूँ?" },
    reply: { en: "Reviewed sample evidence on alternate wetting and drying suggests lower water use with little yield change on comparable farms. The evidence card shows its strength and limits.", te: "AWD పై సమీక్షించిన నమూనా ఆధారం తక్కువ నీటి వినియోగం చూపుతుంది. బలం, పరిమితులు కార్డులో ఉన్నాయి.", hi: "AWD पर समीक्षित नमूना साक्ष्य कम पानी उपयोग दर्शाता है। ताकत और सीमाएँ कार्ड में हैं।" },
    card: { kind: "evidence", href: "/app/knowledge/kn-awd-irrigation", label: { en: "Open evidence" } } },
];
