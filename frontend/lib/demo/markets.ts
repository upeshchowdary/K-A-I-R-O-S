/**
 * F04 / F08 fixtures — synthetic mandi series generated from a fixed seed (deterministic),
 * labelled "sample". Observed prices, forecast intervals and bids are separate types.
 * Market names are generic sample labels on an abstract map, not real market data.
 */
import { rupees, divRound, type Paise } from "../format";
import type { Market, PriceObs, PriceForecast, Bid, SupplyRegion, LText } from "./types";

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const MARKETS: Market[] = [
  { id: "mkt-guntur", name: { en: "Guntur sample mandi", te: "గుంటూరు నమూనా మండీ", hi: "गुंटूर नमूना मंडी" }, district: { en: "Delta district (sample)" }, distanceKm: 24, lonlat: [0.118, 0.152] },
  { id: "mkt-tenali", name: { en: "Tenali sample mandi", te: "తెనాలి నమూనా మండీ", hi: "तेनाली नमूना मंडी" }, district: { en: "Delta district (sample)" }, distanceKm: 11, lonlat: [-0.052, 0.071] },
  { id: "mkt-ponnur", name: { en: "Ponnur sample mandi", te: "పొన్నూరు నమూనా మండీ", hi: "पोन्नूर नमूना मंडी" }, district: { en: "Coastal district (sample)" }, distanceKm: 17, lonlat: [0.021, -0.118] },
  { id: "mkt-bapatla", name: { en: "Bapatla sample mandi", te: "బాపట్ల నమూనా మండీ", hi: "बापटला नमूना मंडी" }, district: { en: "Coastal district (sample)" }, distanceKm: 36, lonlat: [0.205, -0.236] },
];

export const CROPS = [
  { id: "paddy", name: { en: "Paddy", te: "వరి", hi: "धान" }, varieties: ["BPT 5204", "MTU 1010", "MTU 7029"], grades: ["FAQ", "Grade A"] },
] as const;

const BASE: Record<string, number> = { "mkt-guntur": 2480, "mkt-tenali": 2430, "mkt-ponnur": 2400, "mkt-bapatla": 2390 };
const DAYS = 35;
const END = Date.UTC(2026, 11, 5); // last observed day: 5 Dec 2026 (data released next morning)

/** Observed daily prices (₹/quintal, paise). Sundays closed at Guntur/Tenali; Bapatla has unreported days. */
export function priceSeries(marketId: string, variety = "BPT 5204", grade = "FAQ"): PriceObs[] {
  const rnd = mulberry32([...(marketId + variety + grade)].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0);
  const base = BASE[marketId] ?? 2400;
  const vAdj = variety === "MTU 1010" ? -70 : variety === "MTU 7029" ? -40 : 0;
  const gAdj = grade === "Grade A" ? 35 : 0;
  const out: PriceObs[] = [];
  let level = base + vAdj + gAdj - 60;
  for (let i = DAYS - 1; i >= 0; i--) {
    const t = END - i * 86_400_000;
    const d = new Date(t);
    const date = d.toISOString().slice(0, 10);
    level += (rnd() - 0.42) * 14; // gentle upward drift with noise
    const sunday = d.getUTCDay() === 0;
    if (sunday && marketId !== "mkt-bapatla") { out.push({ date, status: "closed" }); continue; }
    if (marketId === "mkt-bapatla" && rnd() < 0.22) { out.push({ date, status: "not-reported" }); continue; }
    if (date === "2026-11-24" && marketId === "mkt-guntur") { out.push({ date, status: "closed" }); continue; } // local holiday
    const modal = Math.round(level / 5) * 5;
    const spread = 60 + Math.round(rnd() * 70);
    out.push({ date, status: "reported", min: rupees(modal - spread), modal: rupees(modal), max: rupees(modal + Math.round(spread * 0.7)), arrivalsT: Math.round(80 + rnd() * 140) });
  }
  return out;
}

export function lastReported(series: PriceObs[]): PriceObs | undefined {
  for (let i = series.length - 1; i >= 0; i--) if (series[i]!.status === "reported") return series[i];
  return undefined;
}

/** Forecast interval (illustrative). Width grows with horizon; never presented as an offer. */
export function forecast(marketId: string, variety = "BPT 5204", grade = "FAQ"): PriceForecast {
  const last = lastReported(priceSeries(marketId, variety, grade))!;
  const m = last.modal! / 100;
  const points = Array.from({ length: 14 }, (_, k) => {
    const h = k + 1;
    const mid = m + h * 2.2 - (h >= 4 && h <= 6 ? 18 : 0); // dip around expected regional arrivals peak
    const w = 22 + h * 9;
    return { date: new Date(Date.UTC(2026, 11, 6 + k)).toISOString().slice(0, 10), p10: rupees(Math.round(mid - w)), p50: rupees(Math.round(mid)), p90: rupees(Math.round(mid + w * 0.9)) };
  });
  return { issued: "2026-12-06T01:30:00Z", horizonDays: 14, points, method: { en: "Illustrative statistical range from the sample series. Not a price promise.", te: "నమూనా శ్రేణి నుండి ఉదాహరణ పరిధి. ధర హామీ కాదు.", hi: "नमूना श्रृंखला से उदाहरण सीमा। कीमत का वादा नहीं।" } };
}

export const BIDS: Record<string, Bid[]> = {
  "mkt-guntur": [{ id: "bid-g1", buyer: { en: "Sample trader A" }, price: rupees(2445), qtyQ: 40, validTo: "2026-12-09T12:30:00Z", grade: "FAQ", note: { en: "Sample bid fixture. Subject to quality check at delivery.", te: "నమూనా బిడ్. డెలివరీ వద్ద నాణ్యత తనిఖీకి లోబడి.", hi: "नमूना बोली। डिलीवरी पर गुणवत्ता जाँच के अधीन।" } }],
  "mkt-tenali": [{ id: "bid-t1", buyer: { en: "Sample rice mill C" }, price: rupees(2410), qtyQ: 60, validTo: "2026-12-07T12:30:00Z", grade: "FAQ", note: { en: "Farm-gate pickup included in this sample bid.", te: "ఈ నమూనా బిడ్‌లో పొలం వద్ద తీసుకెళ్లడం కలిసి ఉంది.", hi: "इस नमूना बोली में खेत से उठान शामिल।" } }],
  "mkt-ponnur": [],
  "mkt-bapatla": [],
};

// ----------------------------------------------------------------- harvest & sale options (F04)
export interface HarvestOption {
  id: string; label: LText; harvestDate: string; saleDate: string; marketId: string | null; via: LText;
  expectedQ: number; /** saleable after losses, quintal ×100 (centi-quintal, integer) */
  lossPct: number; pricePerQ: Paise; priceBasis: "forecast-p50" | "sample-bid" | "beyond-forecast";
  transport: Paise; fees: Paise; storage: Paise; drying: Paise; gradeAdj: Paise;
  feasible: boolean; blockedReason?: LText; risk: LText;
}

const EXPECTED_Q = 38; // North field, 1.6 acre (range 34–42 q)
function opt(o: Omit<HarvestOption, "expectedQ" | "fees"> & { feePct: number }): HarvestOption {
  const { feePct, ...rest } = o;
  if (rest.priceBasis === "forecast-p50" && rest.marketId) {
    // single source of truth: the same forecast the market screen shows
    const pt = forecast(rest.marketId).points.find((p) => p.date === rest.saleDate);
    if (!pt) throw new Error(`no forecast point for ${rest.marketId} ${rest.saleDate}`);
    rest.pricePerQ = pt.p50;
  }
  const saleableCq = Math.round(EXPECTED_Q * 100 * (100 - rest.lossPct) / 100); // centi-quintal, integer
  const gross = divRound(saleableCq * rest.pricePerQ, 100);
  return { ...rest, expectedQ: saleableCq, fees: divRound(gross * Math.round(feePct * 100), 10_000) as Paise };
}

export const HARVEST_OPTIONS: HarvestOption[] = [
  opt({ id: "ho-a", label: { en: "Harvest 9 Dec, sell at Guntur next day", te: "డిసెంబర్ 9 కోత, మరుసటి రోజు గుంటూరులో అమ్మకం", hi: "9 दिसंबर कटाई, अगले दिन गुंटूर में बिक्री" }, harvestDate: "2026-12-09", saleDate: "2026-12-10", marketId: "mkt-guntur", via: { en: "Hired tractor, 24 km" }, lossPct: 2.5, pricePerQ: rupees(0), priceBasis: "forecast-p50", transport: rupees(3800), feePct: 1, storage: rupees(0), drying: rupees(1600), gradeAdj: rupees(-1800), feasible: true, risk: { en: "Rain advisory for 9–10 Dec: wet grain risks a moisture deduction (included).", te: "9–10 డిసెంబర్ వర్ష సూచన: తడి గింజకు తేమ కోత (కలిపాం).", hi: "9–10 दिसंबर बारिश सलाह: गीले दाने पर नमी कटौती (शामिल)।" } }),
  opt({ id: "ho-b", label: { en: "Harvest 12 Dec after rain, sell at Tenali 14 Dec", te: "వర్షం తర్వాత డిసెంబర్ 12 కోత, 14న తెనాలిలో అమ్మకం", hi: "बारिश के बाद 12 दिसंबर कटाई, 14 को तेनाली में बिक्री" }, harvestDate: "2026-12-12", saleDate: "2026-12-14", marketId: "mkt-tenali", via: { en: "Hired tractor, 11 km" }, lossPct: 1.5, pricePerQ: rupees(0), priceBasis: "forecast-p50", transport: rupees(1800), feePct: 1, storage: rupees(0), drying: rupees(900), gradeAdj: rupees(0), feasible: true, risk: { en: "Grain at safe moisture; 3-day delay stays inside the maturity window.", te: "గింజ సురక్షిత తేమలో; 3 రోజుల ఆలస్యం పరిపక్వ పరిధిలోనే.", hi: "दाना सुरक्षित नमी पर; 3 दिन की देरी परिपक्वता सीमा में।" } }),
  opt({ id: "ho-c", label: { en: "Sell to sample mill bid at farm gate, 13 Dec", te: "డిసెంబర్ 13న పొలం వద్ద నమూనా మిల్లు బిడ్‌కు అమ్మకం", hi: "13 दिसंबर को खेत पर नमूना मिल बोली को बिक्री" }, harvestDate: "2026-12-12", saleDate: "2026-12-13", marketId: null, via: { en: "Buyer collects from farm" }, lossPct: 1, pricePerQ: rupees(2410), priceBasis: "sample-bid", transport: rupees(0), feePct: 0, storage: rupees(0), drying: rupees(900), gradeAdj: rupees(0), feasible: false, blockedReason: { en: "The sample bid expires on 7 Dec — before this harvest date.", te: "నమూనా బిడ్ డిసెంబర్ 7న ముగుస్తుంది — ఈ కోత తేదీకి ముందే.", hi: "नमूना बोली 7 दिसंबर को समाप्त — इस कटाई से पहले।" }, risk: { en: "Fixed price if a new bid is offered; quality check at pickup.", te: "కొత్త బిడ్ వస్తే స్థిర ధర.", hi: "नई बोली मिले तो तय कीमत।" } }),
  opt({ id: "ho-d", label: { en: "Store 30 days, sell at Guntur mid-January", te: "30 రోజులు నిల్వ, జనవరి మధ్యలో గుంటూరులో అమ్మకం", hi: "30 दिन भंडारण, जनवरी मध्य में गुंटूर में बिक्री" }, harvestDate: "2026-12-12", saleDate: "2027-01-12", marketId: "mkt-guntur", via: { en: "Sample warehouse, then tractor" }, lossPct: 3, pricePerQ: rupees(2510), priceBasis: "beyond-forecast", transport: rupees(3800), feePct: 1, storage: rupees(2800), drying: rupees(900), gradeAdj: rupees(0), feasible: false, blockedReason: { en: "Cash limit: ₹50,000 loan principal is due 15 Jan; the sale would settle too late to be safe.", te: "నగదు పరిమితి: జనవరి 15న రుణ అసలు చెల్లించాలి; అమ్మకం ఆలస్యం.", hi: "नकद सीमा: 15 जनवरी को ऋण मूलधन देय; बिक्री देर से होगी।" }, risk: { en: "Price is beyond the 14-day forecast horizon — an assumption, not a forecast.", te: "ధర 14 రోజుల అంచనా పరిధి దాటి ఉంది — ఊహ మాత్రమే.", hi: "कीमत 14-दिन पूर्वानुमान सीमा से बाहर — केवल धारणा।" } }),
];

export function netProceeds(o: HarvestOption): { gross: Paise; costs: Paise; net: Paise } {
  const gross = divRound(o.expectedQ * o.pricePerQ, 100) as Paise;
  const costs = (o.transport + o.fees + o.storage + o.drying - o.gradeAdj) as Paise;
  return { gross, costs, net: (gross - costs) as Paise };
}

// ----------------------------------------------------------------- regional supply (F08)
const sq = (cx: number, cy: number, w: number, h: number): [number, number][] => [[cx - w, cy - h], [cx + w, cy - h], [cx + w, cy + h], [cx - w, cy + h], [cx - w, cy - h]];
export const SUPPLY_REGIONS: SupplyRegion[] = [
  { id: "reg-delta-east", name: { en: "Delta East (sample)", te: "డెల్టా తూర్పు (నమూనా)", hi: "डेल्टा पूर्व (नमूना)" }, ring: sq(0.09, 0.06, 0.11, 0.1), cropAreaHa: [41000, 46000], yieldTPerHa: [5.6, 6.3], productionT: [230000, 290000], arrivalsT: [4200, 6100], pressure: "HIGH_PRESSURE", demandKnown: false, confidence: "medium", release: "2026-12-01", caveat: { en: "Harvest of late kharif peaks 8–20 Dec in the sample calendar. Arrivals are a mandi proxy, not total demand.", te: "నమూనా క్యాలెండర్‌లో ఆలస్య ఖరీఫ్ కోత డిసెంబర్ 8–20 గరిష్టం. రాకలు మండీ సూచిక మాత్రమే.", hi: "नमूना कैलेंडर में देर खरीफ कटाई 8–20 दिसंबर चरम पर। आवक मंडी संकेत है, कुल मांग नहीं।" } },
  { id: "reg-delta-west", name: { en: "Delta West (sample)", te: "డెల్టా పడమర (నమూనా)", hi: "डेल्टा पश्चिम (नमूना)" }, ring: sq(-0.14, 0.06, 0.12, 0.1), cropAreaHa: [33000, 39000], yieldTPerHa: [5.2, 6.0], productionT: [172000, 234000], arrivalsT: [3100, 4700], pressure: "NORMAL_RANGE", demandKnown: false, confidence: "medium", release: "2026-12-01", caveat: { en: "Within the usual range for this week in past sample seasons.", te: "గత నమూనా సీజన్లలో ఈ వారపు సాధారణ పరిధిలో.", hi: "पिछले नमूना मौसमों में इस सप्ताह की सामान्य सीमा में।" } },
  { id: "reg-coastal", name: { en: "Coastal belt (sample)", te: "తీర ప్రాంతం (నమూనా)", hi: "तटीय पट्टी (नमूना)" }, ring: sq(0.09, -0.17, 0.19, 0.12), cropAreaHa: [28000, 35000], yieldTPerHa: [4.8, 5.7], productionT: [134000, 200000], arrivalsT: [1800, 2900], pressure: "LOW_PRESSURE", demandKnown: false, confidence: "low", release: "2026-11-24", caveat: { en: "Most fields harvested earlier; fewer arrivals expected.", te: "చాలా పొలాలు ముందే కోశారు.", hi: "अधिकांश खेत पहले काटे गए।" } },
  { id: "reg-upland", name: { en: "Upland north (sample)", te: "మెట్ట ఉత్తరం (నమూనా)", hi: "ऊपरी उत्तर (नमूना)" }, ring: sq(-0.14, -0.17, 0.12, 0.12), cropAreaHa: null, yieldTPerHa: null, productionT: null, arrivalsT: null, pressure: "INSUFFICIENT_EVIDENCE", demandKnown: false, confidence: "low", release: "2026-10-15", caveat: { en: "Area statistics for this season are not yet released in the sample set.", te: "ఈ సీజన్ విస్తీర్ణ గణాంకాలు ఇంకా విడుదల కాలేదు.", hi: "इस मौसम के क्षेत्र आँकड़े अभी जारी नहीं।" } },
];

/** Context for the harvest decision (which field, maturity window, cash deadline). */
export const HARVEST_CONTEXT = {
  fieldId: "fld-north", variety: "BPT 5204", expectedQ: 38, expectedRangeQ: [34, 42] as [number, number], moisturePct: 20,
  window: ["2026-12-08", "2026-12-18"] as [string, string], cashDeadline: "2027-01-15",
};
/** Default market selection shown on Today/Maps (farmer preference in a real system). */
export const MARKET_DEFAULTS = { marketId: "mkt-guntur", cropId: "paddy", variety: "BPT 5204", grade: "FAQ", seasonLabel: { en: "Kharif 2026", te: "ఖరీఫ్ 2026", hi: "खरीफ 2026" } };
export const MARKET_SOURCE = { id: "src-mkt", kind: "sample-official" as const, name: { en: "Sample mandi report series (synthetic, generated from a fixed seed)" }, note: { en: "Format follows public mandi reports (min / modal / max per quintal). Values are illustrative." } };
export const SUPPLY_SOURCE = { id: "src-sup", kind: "model-estimate" as const, name: { en: "Regional statistics + arrivals proxy (synthetic sample)" }, note: { en: "Area/yield ranges are illustrative. Arrivals are a mandi proxy and do not measure demand." } };
export const SUPPLY_WEEKS = ["2026-12-07", "2026-12-14"];
export function supplyForWeek(week: string): SupplyRegion[] {
  if (week === SUPPLY_WEEKS[0]) return SUPPLY_REGIONS;
  return SUPPLY_REGIONS.map((r) => ({ ...r, arrivalsT: r.arrivalsT ? [Math.round(r.arrivalsT[0] * 0.85), Math.round(r.arrivalsT[1] * 1.25)] as [number, number] : null, confidence: "low" as const }));
}
export const MARKET_REPORT_DATES = ["2026-12-05", "2026-12-04", "2026-12-03", "2026-12-02"];
