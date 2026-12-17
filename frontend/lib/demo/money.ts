/**
 * F07 fixtures. Amounts are integer paise. Kharif 2026 reconciles to the master-prompt example:
 * ₹80,000 revenue − 20,000 inputs − 10,000 labour − 5,000 irrigation − 6,000 transport − 4,000 interest = ₹35,000.
 * Loan principal is financing (not income); the pending subsidy is not counted until received.
 */
import { rupees, addPaise, type Paise } from "../format";
import type { LedgerEntry, LedgerBasis } from "./types";

export type CostCategory = "inputs" | "labour" | "irrigation" | "transport" | "interest" | "harvest" | "other";
export const COST_CATEGORIES: CostCategory[] = ["inputs", "labour", "irrigation", "transport", "interest", "harvest", "other"];

const e = (o: Omit<LedgerEntry, "amount" | "seasonId"> & { r: number; seasonId?: string }): LedgerEntry => {
  const { r, seasonId = "ssn-kharif-2026", ...rest } = o;
  return { ...rest, seasonId, amount: rupees(r) };
};

export const LEDGER_SEED: LedgerEntry[] = [
  // ---- Kharif 2026 · sales (actual)
  e({ id: "led-s1", date: "2026-11-30", kind: "sale", basis: "actual", category: "sale", r: 50000, qty: 20, unit: "quintal", proof: "verified-receipt", status: "posted", description: { en: "Paddy sale, 20 quintal (Canal-side + East)", te: "వరి అమ్మకం, 20 క్వింటాళ్లు", hi: "धान बिक्री, 20 क्विंटल" }, counterparty: { en: "Sample trader A, Guntur sample mandi" } }),
  e({ id: "led-s2", date: "2026-12-02", kind: "sale", basis: "actual", category: "sale", r: 30000, qty: 12, unit: "quintal", proof: "reported", status: "posted", description: { en: "Paddy sale, 12 quintal (Palm-row) — receipt pending", te: "వరి అమ్మకం, 12 క్వింటాళ్లు — రసీదు రావాలి", hi: "धान बिक्री, 12 क्विंटल — रसीद बाकी" }, counterparty: { en: "Sample commission agent B" } }),
  // ---- Kharif 2026 · costs (actual) — inputs 20,000
  e({ id: "led-e1", date: "2026-06-18", kind: "expense", basis: "actual", category: "inputs", r: 3600, qty: 60, unit: "kg", proof: "verified-receipt", status: "posted", description: { en: "Seed, BPT 5204 / MTU 7029", te: "విత్తనం", hi: "बीज" } }),
  e({ id: "led-e2", date: "2026-07-30", kind: "expense", basis: "actual", category: "inputs", r: 9400, proof: "verified-receipt", status: "posted", description: { en: "Fertiliser (urea, DAP)", te: "ఎరువులు (యూరియా, డీఏపీ)", hi: "उर्वरक (यूरिया, डीएपी)" } }),
  e({ id: "led-e3", date: "2026-09-02", kind: "expense", basis: "actual", category: "inputs", r: 4600, proof: "reported", status: "posted", description: { en: "Crop protection products", te: "పంట రక్షణ ఉత్పత్తులు", hi: "फसल सुरक्षा उत्पाद" } }),
  e({ id: "led-e4", date: "2026-08-12", kind: "expense", basis: "actual", category: "inputs", r: 2400, proof: "verified-receipt", status: "posted", description: { en: "Zinc sulphate", te: "జింక్ సల్ఫేట్", hi: "जिंक सल्फेट" } }),
  // labour 10,000
  e({ id: "led-e5", date: "2026-07-28", kind: "expense", basis: "actual", category: "labour", r: 6000, proof: "reported", status: "posted", description: { en: "Transplanting labour", te: "నాట్లు కూలీ", hi: "रोपाई मज़दूरी" } }),
  e({ id: "led-e6", date: "2026-08-25", kind: "expense", basis: "actual", category: "labour", r: 4000, proof: "reported", status: "posted", description: { en: "Weeding labour", te: "కలుపు తీత కూలీ", hi: "निराई मज़दूरी" } }),
  // irrigation 5,000 (+ a duplicate posted then reversed → net zero)
  e({ id: "led-e7", date: "2026-07-01", kind: "expense", basis: "actual", category: "irrigation", r: 1200, proof: "verified-receipt", status: "posted", description: { en: "Canal water charge", te: "కాలువ నీటి రుసుము", hi: "नहर जल शुल्क" } }),
  e({ id: "led-e8", date: "2026-10-05", kind: "expense", basis: "actual", category: "irrigation", r: 3800, proof: "verified-receipt", status: "posted", description: { en: "Diesel for pump", te: "పంపు డీజిల్", hi: "पंप के लिए डीज़ल" } }),
  e({ id: "led-e8d", date: "2026-10-06", kind: "expense", basis: "actual", category: "irrigation", r: 1800, proof: "reported", status: "reversed", reversedBy: "led-e8r", description: { en: "Diesel for pump (entered twice)", te: "పంపు డీజిల్ (రెండుసార్లు నమోదు)", hi: "पंप डीज़ल (दो बार दर्ज)" } }),
  e({ id: "led-e8r", date: "2026-10-07", kind: "expense", basis: "actual", category: "irrigation", r: -1800, proof: "none", status: "reversal", reversalOf: "led-e8d", description: { en: "Reversal of duplicate diesel entry", te: "నకిలీ డీజిల్ నమోదు రద్దు", hi: "दोहरी डीज़ल प्रविष्टि का उलटाव" } }),
  // transport 6,000; interest 4,000
  e({ id: "led-e9", date: "2026-11-30", kind: "expense", basis: "actual", category: "transport", r: 3000, proof: "verified-receipt", status: "posted", description: { en: "Tractor trip to mandi (1 of 2)", te: "మండీకి ట్రాక్టర్ (1/2)", hi: "मंडी तक ट्रैक्टर (1/2)" } }),
  e({ id: "led-e10", date: "2026-12-02", kind: "expense", basis: "actual", category: "transport", r: 3000, proof: "reported", status: "posted", description: { en: "Tractor trip to mandi (2 of 2)", te: "మండీకి ట్రాక్టర్ (2/2)", hi: "मंडी तक ट्रैक्टर (2/2)" } }),
  e({ id: "led-e11", date: "2026-12-01", kind: "expense", basis: "actual", category: "interest", r: 4000, proof: "verified-receipt", status: "posted", description: { en: "Crop loan interest", te: "పంట రుణ వడ్డీ", hi: "फसल ऋण ब्याज" } }),
  // financing & subsidy — never counted as income
  e({ id: "led-l1", date: "2026-06-15", kind: "loan-receipt", basis: "actual", category: "financing", r: 50000, proof: "verified-receipt", status: "posted", description: { en: "Crop loan principal received", te: "పంట రుణ అసలు అందింది", hi: "फसल ऋण मूलधन प्राप्त" } }),
  e({ id: "led-l2", date: "2027-01-15", kind: "loan-repayment", basis: "committed", category: "financing", r: 50000, proof: "none", status: "posted", description: { en: "Crop loan principal due", te: "పంట రుణ అసలు చెల్లించాలి", hi: "फसल ऋण मूलधन देय" } }),
  e({ id: "led-sub", date: "2026-12-20", kind: "subsidy", basis: "planned", category: "subsidy", r: 3000, proof: "none", status: "posted", description: { en: "Input subsidy applied — not received, not counted", te: "ఇన్‌పుట్ సబ్సిడీ దరఖాస్తు — అందలేదు, లెక్కించలేదు", hi: "इनपुट सब्सिडी आवेदन — प्राप्त नहीं, गिना नहीं" } }),
  // planned / committed for the standing North field
  e({ id: "led-p1", date: "2026-12-12", kind: "expense", basis: "planned", category: "harvest", r: 7500, proof: "none", status: "posted", description: { en: "Harvester hire, North field (planned)", te: "హార్వెస్టర్ అద్దె, ఉత్తర పొలం (ప్రణాళిక)", hi: "हार्वेस्टर किराया, उत्तरी खेत (योजना)" } }),
  e({ id: "led-p2", date: "2026-12-15", kind: "expense", basis: "planned", category: "transport", r: 2400, proof: "none", status: "posted", description: { en: "Transport to mandi, North field (planned)", te: "మండీకి రవాణా (ప్రణాళిక)", hi: "मंडी परिवहन (योजना)" } }),
  e({ id: "led-p3", date: "2026-12-15", kind: "sale", basis: "planned", category: "sale", r: 93100, qty: 38, unit: "quintal", proof: "none", status: "posted", description: { en: "North field sale — estimate only (38 q × ₹2,450)", te: "ఉత్తర పొలం అమ్మకం — అంచనా మాత్రమే", hi: "उत्तरी खेत बिक्री — केवल अनुमान" } }),
  // ---- Rabi 2026–27 actuals so far + group commitment
  e({ id: "led-r1", seasonId: "ssn-rabi-2026", date: "2026-10-06", kind: "expense", basis: "actual", category: "inputs", r: 2400, qty: 40, unit: "kg", proof: "verified-receipt", status: "posted", description: { en: "Seed, MTU 1010", te: "విత్తనం, MTU 1010", hi: "बीज, MTU 1010" } }),
  e({ id: "led-r2", seasonId: "ssn-rabi-2026", date: "2026-11-02", kind: "expense", basis: "actual", category: "labour", r: 6000, proof: "reported", status: "posted", description: { en: "Transplanting labour", te: "నాట్లు కూలీ", hi: "रोपाई मज़दूरी" } }),
  e({ id: "led-r3", seasonId: "ssn-rabi-2026", date: "2026-12-14", kind: "expense", basis: "committed", category: "inputs", r: 577.44, qty: 90, unit: "kg", proof: "none", status: "posted", description: { en: "Urea via group purchase, 2 bags incl. delivery share (committed, demo)", te: "సమూహ కొనుగోలు ద్వారా యూరియా (నిబద్ధత, డెమో)", hi: "समूह खरीद से यूरिया (प्रतिबद्ध, डेमो)" } }),
];

/** Entries that count toward a basis total: reversed originals + their reversals cancel exactly. */
const counts = (x: LedgerEntry) => x.status === "posted" || x.status === "reversed" || x.status === "reversal";

export interface Margin {
  revenue: Paise; costs: Record<CostCategory, Paise>; totalCost: Paise; net: Paise;
  recordedCategories: number; verifiedShare: { verified: number; total: number };
}

export function margin(entries: LedgerEntry[], seasonId: string, basis: LedgerBasis = "actual"): Margin {
  const rows = entries.filter((x) => x.seasonId === seasonId && x.basis === basis && counts(x));
  const revenue = addPaise(...rows.filter((x) => x.kind === "sale").map((x) => x.amount), 0 as Paise);
  const costs = Object.fromEntries(COST_CATEGORIES.map((c) => [c, addPaise(...rows.filter((x) => x.kind === "expense" && x.category === c).map((x) => x.amount), 0 as Paise)])) as Record<CostCategory, Paise>;
  const totalCost = addPaise(...Object.values(costs));
  const opRows = rows.filter((x) => (x.kind === "sale" || x.kind === "expense") && x.status === "posted");
  return {
    revenue, costs, totalCost, net: (revenue - totalCost) as Paise,
    recordedCategories: COST_CATEGORIES.filter((c) => costs[c] !== 0).length,
    verifiedShare: { verified: opRows.filter((x) => x.proof === "verified-receipt").length, total: opRows.length },
  };
}

/** Net margin as it built up over the season: one point per dated sale or expense (same entries as margin()). */
export function marginPath(entries: LedgerEntry[], seasonId: string, basis: LedgerBasis = "actual"): { date: string; net: Paise }[] {
  const rows = entries.filter((x) => x.seasonId === seasonId && x.basis === basis && counts(x) && (x.kind === "sale" || x.kind === "expense"))
    .sort((a, b) => a.date.localeCompare(b.date));
  const out: { date: string; net: Paise }[] = [];
  let net = 0;
  for (const x of rows) {
    net += x.kind === "sale" ? x.amount : -x.amount;
    if (out.at(-1)?.date === x.date) out.at(-1)!.net = net as Paise; else out.push({ date: x.date, net: net as Paise });
  }
  return out;
}

/** Attribution: frozen baselines. Verified savings need a truly comparable real quote. */
export const ATTRIBUTION = [
  { id: "att-dap", kind: "verified" as const, label: { en: "DAP bought after comparing quotes", te: "కొటేషన్లు పోల్చి కొన్న డీఏపీ", hi: "कोटेशन तुलना के बाद खरीदा डीएपी" }, baseline: rupees(5000), actual: rupees(4800), note: { en: "Comparable 50 kg bag, same delivery terms — verified receipt.", te: "అదే షరతులతో 50 కిలో బస్తా — ధృవీకరించిన రసీదు.", hi: "समान शर्तों पर 50 किग्रा बोरी — सत्यापित रसीद।" } },
  { id: "att-pp", kind: "verified" as const, label: { en: "Crop protection bought above reference", te: "సూచన ధర కంటే ఎక్కువకు కొన్న పంట రక్షణ", hi: "संदर्भ से अधिक पर खरीदी फसल सुरक्षा" }, baseline: rupees(1450), actual: rupees(1600), note: { en: "Negative saving shown honestly.", te: "నష్టాన్ని నిజాయితీగా చూపుతున్నాం.", hi: "नकारात्मक बचत ईमानदारी से दिखाई गई।" } },
  { id: "att-timing", kind: "estimated" as const, label: { en: "Harvest timing advice (modelled, not measured)", te: "కోత సమయ సలహా (నమూనా అంచనా, కొలవలేదు)", hi: "कटाई समय सलाह (मॉडल अनुमान, मापा नहीं)" }, range: [rupees(600), rupees(2600)] as [Paise, Paise], note: { en: "Counterfactual estimate against a frozen baseline. Not added to verified savings.", te: "స్థిర ప్రాతిపదికతో అంచనా. ధృవీకరించిన పొదుపులో కలపలేదు.", hi: "स्थिर आधार से अनुमान। सत्यापित बचत में नहीं जोड़ा।" } },
];

export const OUTCOMES = [
  { id: "out-kharif-yield", state: "verified" as const, title: { en: "Kharif sale quantity (Canal-side + East)", te: "ఖరీఫ్ అమ్మకం పరిమాణం", hi: "खरीफ बिक्री मात्रा" }, value: "20 quintal", evidence: { en: "Mandi receipt (sample) matched to ledger entry", te: "మండీ రసీదు లెడ్జర్‌తో సరిపోలింది", hi: "मंडी रसीद लेजर से मिलान" }, ledgerId: "led-s1", actionId: undefined as string | undefined },
  { id: "out-palm-sale", state: "reported" as const, title: { en: "Palm-row sale", te: "తాటి వరుస అమ్మకం", hi: "ताड़ कतार बिक्री" }, value: "12 quintal", evidence: { en: "Reported by you — receipt pending", te: "మీరు చెప్పినది — రసీదు రావాలి", hi: "आपके द्वारा बताया — रसीद बाकी" }, ledgerId: "led-s2", actionId: undefined },
  { id: "out-urea", state: "partial" as const, title: { en: "Group urea delivery", te: "సమూహ యూరియా డెలివరీ", hi: "समूह यूरिया डिलीवरी" }, value: "2 of 3 bags received", evidence: { en: "Partial delivery receipt (synthetic)", te: "పాక్షిక డెలివరీ రసీదు (కృత్రిమ)", hi: "आंशिक डिलीवरी रसीद (कृत्रिम)" }, ledgerId: "led-r3", actionId: "act-group-allocation" },
  { id: "out-timing", state: "estimated" as const, title: { en: "Benefit of waiting for drier grain", te: "పొడి గింజ కోసం వేచి ఉండటం వల్ల లాభం", hi: "सूखे दाने का इंतज़ार करने का लाभ" }, value: "₹600 – ₹2,600", evidence: { en: "Model estimate — not measured", te: "నమూనా అంచనా — కొలవలేదు", hi: "मॉडल अनुमान — मापा नहीं" }, ledgerId: undefined, actionId: undefined },
];

/** Opening cash recorded by the farmer on the demo date, and cash-flow scenarios (illustrative). */
export const CASH_OPENING = { date: "2026-12-06", amount: rupees(18500) };
export const CASH_SCENARIOS = [
  { id: "plan", label: { en: "Planned" }, moves: {} as Record<string, string> },
  { id: "delayed", label: { en: "If the North field sale settles on 19 Jan (store-and-sell option)" }, moves: { "led-p3": "2027-01-19" } as Record<string, string> },
];
