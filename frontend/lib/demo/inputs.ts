/**
 * F03 fixtures — synthetic products, labels, receipts and quotes. Product identities are generic
 * ("Sample insecticide A") — never real brands; restriction outcomes come from a SAMPLE reviewed rule
 * table, not from regulators. No dosage or application rates are ever shown.
 */
import { rupees, paisePerKg, type Paise } from "../format";
import type { Product, Quote, InventoryItem, LText } from "./types";

export const PRODUCTS: Product[] = [
  { id: "prd-ins-a", category: "crop-protection", name: { en: "Sample insecticide A (synthetic label)", te: "నమూనా పురుగుమందు A (కృత్రిమ లేబుల్)", hi: "नमूना कीटनाशक A (कृत्रिम लेबल)" }, formulation: "Granules (sample formulation code SG-A)", packG: 500, registration: "verified-sample", restriction: "ALLOW", restrictionNote: { en: "Sample rule table: listed for paddy at this stage. Follow the printed label; KAIROS gives no dose.", te: "నమూనా నియమం: ఈ దశలో వరికి జాబితాలో ఉంది. లేబుల్ పాటించండి; KAIROS మోతాదు ఇవ్వదు.", hi: "नमूना नियम: इस अवस्था में धान हेतु सूचीबद्ध। लेबल देखें; KAIROS खुराक नहीं बताता।" } },
  { id: "prd-urea", category: "fertiliser", name: { en: "Urea 46% N (45 kg bag)", te: "యూరియా 46% N (45 కిలో బస్తా)", hi: "यूरिया 46% N (45 किग्रा बोरी)" }, formulation: "Prilled urea", packG: 45000, registration: "verified-sample", restriction: "ALLOW", restrictionNote: { en: "General fertiliser; no crop restriction in the sample table.", te: "సాధారణ ఎరువు; నమూనా పట్టికలో పరిమితి లేదు.", hi: "सामान्य उर्वरक; नमूना तालिका में प्रतिबंध नहीं।" } },
  { id: "prd-herb-y", category: "crop-protection", name: { en: "Sample herbicide Y (synthetic label)", te: "నమూనా కలుపు మందు Y (కృత్రిమ లేబుల్)", hi: "नमूना खरपतवारनाशी Y (कृत्रिम लेबल)" }, formulation: "Emulsifiable concentrate (sample code EC-Y)", packG: 1000, registration: "verified-sample", restriction: "DENY", restrictionNote: { en: "Sample rule table: not listed for transplanted paddy. Do not buy for this field.", te: "నమూనా నియమం: నాటిన వరికి జాబితాలో లేదు. ఈ పొలానికి కొనవద్దు.", hi: "नमूना नियम: रोपे गए धान हेतु सूचीबद्ध नहीं। इस खेत हेतु न खरीदें।" } },
  { id: "prd-unknown", category: "crop-protection", name: { en: "“GreenMax Super” (name on label not found)", te: "“GreenMax Super” (లేబుల్ పేరు దొరకలేదు)", hi: "“GreenMax Super” (लेबल नाम नहीं मिला)" }, formulation: "Not readable", packG: 0, registration: "not-found", restriction: "UNKNOWN", restrictionNote: { en: "Identity could not be matched to the sample catalogue. Similar names are never treated as the same product.", te: "నమూనా జాబితాలో గుర్తింపు దొరకలేదు. పోలిక పేర్లను ఒకే ఉత్పత్తిగా పరిగణించం.", hi: "नमूना सूची में पहचान नहीं मिली। मिलते-जुलते नाम एक उत्पाद नहीं माने जाते।" } },
];

export const INVENTORY: InventoryItem[] = [
  { productId: "prd-ins-a", requiredG: 1000, onHandG: 300, committedG: 0, asOf: "2026-12-05" },
  { productId: "prd-urea", requiredG: 135000, onHandG: 45000, committedG: 90000, asOf: "2026-12-05" },
  { productId: "prd-herb-y", requiredG: 0, onHandG: 0, committedG: 0, asOf: "2026-12-05" },
];

/** additional_need = max(0, required − usable_on_hand − already_committed) (same canonical unit, grams). */
export const additionalNeedG = (i: InventoryItem) => Math.max(0, i.requiredG - i.onHandG - i.committedG);

export type OcrField = { key: "product" | "pack" | "qty" | "price" | "delivery" | "seller" | "date" | "invoice"; value: string; confidence: "high" | "low"; note?: LText };
export interface SampleDoc {
  id: string; title: LText; kind: "receipt" | "label"; productId: string; packG: number; packs: number; price: Paise; delivery: Paise;
  seller: string; date: string; invoice?: string; fields: OcrField[]; duplicateOf?: string;
}

export const SAMPLE_DOCS: SampleDoc[] = [
  { id: "doc-ins-500", kind: "receipt", productId: "prd-ins-a", packG: 500, packs: 1, price: rupees(300), delivery: rupees(0), seller: "Sample agri store, Kothapalli", date: "2026-12-04", invoice: "SA-4471",
    title: { en: "Receipt — Sample insecticide A, 500 g", te: "రసీదు — నమూనా పురుగుమందు A, 500 గ్రా", hi: "रसीद — नमूना कीटनाशक A, 500 ग्रा" },
    fields: [
      { key: "product", value: "Sample insecticide A", confidence: "high" },
      { key: "pack", value: "500 g", confidence: "low", note: { en: "Smudged print: could be 500 g or 300 g. Confirm from the pack.", te: "ముద్రణ మసకగా ఉంది: 500 గ్రా లేదా 300 గ్రా కావచ్చు. ప్యాక్ చూసి నిర్ధారించండి.", hi: "छपाई धुंधली: 500 ग्रा या 300 ग्रा हो सकता है। पैक देखकर पुष्टि करें।" } },
      { key: "qty", value: "1", confidence: "high" },
      { key: "price", value: "300.00", confidence: "high" },
      { key: "delivery", value: "0.00", confidence: "high" },
      { key: "seller", value: "Sample agri store, Kothapalli", confidence: "high" },
      { key: "date", value: "2026-12-04", confidence: "high" },
      { key: "invoice", value: "SA-4471", confidence: "high" },
    ] },
  { id: "doc-urea-dup", kind: "receipt", productId: "prd-urea", packG: 45000, packs: 2, price: rupees(532), delivery: rupees(40), seller: "Sample fertiliser depot", date: "2026-07-30", invoice: "FD-1209", duplicateOf: "led-e2",
    title: { en: "Receipt — Urea 2 × 45 kg (possible duplicate)", te: "రసీదు — యూరియా 2 × 45 కిలో (నకిలీ కావచ్చు)", hi: "रसीद — यूरिया 2 × 45 किग्रा (संभावित दोहराव)" },
    fields: [
      { key: "product", value: "Urea 46% N", confidence: "high" }, { key: "pack", value: "45 kg", confidence: "high" }, { key: "qty", value: "2", confidence: "high" },
      { key: "price", value: "532.00", confidence: "low", note: { en: "Total printed near the fold — confirm the amount.", te: "మొత్తం మడత దగ్గర ఉంది — నిర్ధారించండి.", hi: "कुल राशि मोड़ के पास — पुष्टि करें।" } },
      { key: "delivery", value: "40.00", confidence: "high" }, { key: "seller", value: "Sample fertiliser depot", confidence: "high" }, { key: "date", value: "2026-07-30", confidence: "high" }, { key: "invoice", value: "FD-1209", confidence: "high" },
    ] },
  { id: "doc-unknown", kind: "label", productId: "prd-unknown", packG: 0, packs: 1, price: rupees(450), delivery: rupees(0), seller: "Roadside seller (not recorded)", date: "2026-12-05",
    title: { en: "Label photo — unreadable product name", te: "లేబుల్ ఫోటో — చదవలేని ఉత్పత్తి పేరు", hi: "लेबल फ़ोटो — अपठनीय उत्पाद नाम" },
    fields: [
      { key: "product", value: "GreenMax Super", confidence: "low", note: { en: "Name not found in the sample catalogue.", te: "నమూనా జాబితాలో పేరు లేదు.", hi: "नमूना सूची में नाम नहीं।" } },
      { key: "pack", value: "", confidence: "low", note: { en: "Pack size not visible.", te: "ప్యాక్ పరిమాణం కనిపించడం లేదు.", hi: "पैक आकार दिखाई नहीं देता।" } },
      { key: "price", value: "450.00", confidence: "high" },
    ] },
  { id: "doc-herb-y", kind: "label", productId: "prd-herb-y", packG: 1000, packs: 1, price: rupees(780), delivery: rupees(0), seller: "Sample agri store, Kothapalli", date: "2026-12-05",
    title: { en: "Label — Sample herbicide Y, 1 L", te: "లేబుల్ — నమూనా కలుపు మందు Y, 1 లీ", hi: "लेबल — नमूना खरपतवारनाशी Y, 1 ली" },
    fields: [{ key: "product", value: "Sample herbicide Y", confidence: "high" }, { key: "pack", value: "1 L", confidence: "high" }, { key: "price", value: "780.00", confidence: "high" }] },
];

export const QUOTES: Quote[] = [
  { id: "qt-1", productId: "prd-ins-a", seller: { en: "Sample agri store, Kothapalli" }, packG: 500, packs: 1, price: rupees(300), delivery: rupees(0), validTo: "2026-12-10T12:30:00Z", terms: { en: "Pick up at store. Sealed pack, batch shown on receipt.", te: "దుకాణంలో తీసుకోండి.", hi: "दुकान से लें।" }, quality: "Sealed, batch printed", comparable: true },
  { id: "qt-2", productId: "prd-ins-a", seller: { en: "Sample online input seller" }, packG: 1000, packs: 1, price: rupees(550), delivery: rupees(100), validTo: "2026-12-12T12:30:00Z", terms: { en: "Delivered in 3–5 days. Returns only if seal is intact.", te: "3–5 రోజుల్లో డెలివరీ.", hi: "3–5 दिनों में डिलीवरी।" }, quality: "Sealed, batch printed", comparable: true },
  { id: "qt-3", productId: "prd-ins-a", seller: { en: "Sample cooperative store" }, packG: 1000, packs: 1, price: rupees(520), delivery: rupees(0), validTo: "2026-12-01T12:30:00Z", terms: { en: "Members only. Quote has expired.", te: "సభ్యులకు మాత్రమే. గడువు ముగిసింది.", hi: "केवल सदस्य। कोटेशन समाप्त।" }, quality: "Sealed", comparable: true },
  { id: "qt-4", productId: "prd-ins-a", seller: { en: "Sample trader D" }, packG: 1000, packs: 1, price: rupees(410), delivery: rupees(60), validTo: "2026-12-15T12:30:00Z", terms: { en: "Different formulation (liquid). Not comparable.", te: "వేరే రూపం (ద్రవం). పోల్చలేం.", hi: "अलग फ़ॉर्मूलेशन (तरल)। तुलनीय नहीं।" }, quality: "Unsealed jerrycan", comparable: false, reasonNotComparable: { en: "Different formulation and no seal — price per kg is not comparable.", te: "వేరే రూపం, సీల్ లేదు — కిలో ధర పోల్చలేం.", hi: "अलग फ़ॉर्मूलेशन, सील नहीं — प्रति किग्रा तुलना संभव नहीं।" } },
];

export const deliveredPerKg = (q: { price: Paise; delivery: Paise; packG: number; packs: number }) =>
  paisePerKg((q.price + q.delivery) as Paise, q.packG * q.packs);

export type Verdict = "PASS_CHECKS" | "PRICE_ALERT" | "PRICE_NOT_ASSESSED" | "POSSIBLE_DUPLICATE" | "BLOCKED_RESTRICTION" | "UNKNOWN_IDENTITY" | "INSUFFICIENT_EVIDENCE" | "NOT_NEEDED";

/** `price`/`delivery` null = not entered: never ₹0. Without both, or with a price of ₹0, the price is not compared. */
export interface CheckInput { productId: string; packG: number; packs: number; price: Paise | null; delivery: Paise | null; invoice?: string; duplicateOf?: string }
export interface CheckResult { verdicts: Verdict[]; perKg: Paise | null; best: Quote | null; bestPerKg: Paise | null; needG: number | null; buyingG: number }

/**
 * Deterministic, fail-closed purchase check (identity → rule → duplicate → need → price).
 * "Passes" is only said when every check ran: a purchase without a price gets PRICE_NOT_ASSESSED instead.
 */
export function checkPurchase(i: CheckInput, ledgerInvoices: string[] = []): CheckResult {
  const v: Verdict[] = [];
  const p = PRODUCTS.find((x) => x.id === i.productId);
  const buyingG = Math.max(0, i.packG) * Math.max(0, i.packs);
  if (!p || p.registration !== "verified-sample") v.push("UNKNOWN_IDENTITY");
  else if (p.restriction === "DENY") v.push("BLOCKED_RESTRICTION");
  else if (p.restriction !== "ALLOW") v.push("INSUFFICIENT_EVIDENCE");
  if (buyingG <= 0 && !v.includes("INSUFFICIENT_EVIDENCE")) v.push("INSUFFICIENT_EVIDENCE");
  if (i.duplicateOf || (i.invoice && ledgerInvoices.includes(i.invoice))) v.push("POSSIBLE_DUPLICATE");
  const inv = INVENTORY.find((x) => x.productId === i.productId);
  const needG = inv ? additionalNeedG(inv) : null;
  if (needG === 0 && p && p.restriction === "ALLOW") v.push("NOT_NEEDED");
  const priced = i.price !== null && i.price > 0 && i.delivery !== null;
  const perKg = buyingG > 0 && priced ? paisePerKg(((i.price ?? 0) + (i.delivery ?? 0)) as Paise, buyingG) : null;
  if (!priced) v.push("PRICE_NOT_ASSESSED");
  const now = new Date("2026-12-06T03:30:00Z");
  const valid = QUOTES.filter((q) => q.productId === i.productId && q.comparable && new Date(q.validTo) > now);
  const best = valid.reduce<Quote | null>((a, q) => (!a || deliveredPerKg(q) < deliveredPerKg(a) ? q : a), null);
  const bestPerKg = best ? deliveredPerKg(best) : null;
  if (perKg !== null && bestPerKg !== null && perKg * 100 > bestPerKg * 105) v.push("PRICE_ALERT");
  const blocking = v.some((x) => x === "UNKNOWN_IDENTITY" || x === "BLOCKED_RESTRICTION" || x === "INSUFFICIENT_EVIDENCE");
  if (!blocking && !v.includes("POSSIBLE_DUPLICATE") && priced) v.unshift("PASS_CHECKS");
  return { verdicts: v, perKg, best, bestPerKg, needG, buyingG };
}
