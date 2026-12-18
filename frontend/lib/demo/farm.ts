/** F01 fixtures — synthetic, illustrative. Field geometry comes from geo.generated.ts (Blender world). */
import type { Farm, Field, Season, IndexObservation, SoilRecord, Observation, FarmTask, WeatherDay, WeatherWarning, SourceRef } from "./types";

export const SRC = {
  calendar: { id: "src-calendar", kind: "reviewed-guidance", name: { en: "Crop stage calendar (reviewed sample)", te: "పంట దశ క్యాలెండర్ (సమీక్షించిన నమూనా)", hi: "फसल अवस्था कैलेंडर (समीक्षित नमूना)" } },
  s2: { id: "src-s2", kind: "sample-observation", name: { en: "Sentinel-2-style sample scene (synthetic)", te: "సెంటినెల్-2 తరహా నమూనా దృశ్యం (కృత్రిమ)", hi: "सेंटिनल-2 जैसा नमूना दृश्य (कृत्रिम)" }, note: { en: "Synthetic values for the demo. Not a live satellite feed." } },
  soilGrid: { id: "src-soilgrid", kind: "model-estimate", name: { en: "Coarse soil map estimate (250 m, sample)", te: "స్థూల నేల పటం అంచనా (250 మీ, నమూనా)", hi: "मोटा मृदा मानचित्र अनुमान (250 मी, नमूना)" } },
  lab: { id: "src-lab", kind: "farmer-record", name: { en: "Soil test card (sample, entered by farmer)", te: "నేల పరీక్ష కార్డు (నమూనా, రైతు నమోదు)", hi: "मृदा परीक्षण कार्ड (नमूना, किसान द्वारा दर्ज)" } },
  farmer: { id: "src-farmer", kind: "farmer-record", name: { en: "Recorded by you", te: "మీరు నమోదు చేసినది", hi: "आपके द्वारा दर्ज" } },
  forecast: { id: "src-fc", kind: "model-estimate", name: { en: "Regional forecast (sample, 12 km grid)", te: "ప్రాంతీయ అంచనా (నమూనా, 12 కి.మీ గ్రిడ్)", hi: "क्षेत्रीय पूर्वानुमान (नमूना, 12 किमी ग्रिड)" } },
  obsWx: { id: "src-wxobs", kind: "sample-observation", name: { en: "Nearest weather station observation (sample)", te: "సమీప వాతావరణ కేంద్ర పరిశీలన (నమూనా)", hi: "निकटतम मौसम केंद्र अवलोकन (नमूना)" } },
  warning: { id: "src-warn", kind: "sample-official", name: { en: "Official-warning fixture (demo, not a real bulletin)", te: "అధికారిక హెచ్చరిక నమూనా (డెమో, నిజమైన బులెటిన్ కాదు)", hi: "आधिकारिक चेतावनी नमूना (डेमो, वास्तविक बुलेटिन नहीं)" } },
} satisfies Record<string, SourceRef>;

export const FARMS: Farm[] = [
  { id: "farm-kothapalli", kind: "main", name: { en: "Kothapalli sample farm", te: "కొత్తపల్లి నమూనా పొలం", hi: "कोत्तापल्ली नमूना खेत" }, village: { en: "Kothapalli (illustrative)", te: "కొత్తపల్లి (ఉదాహరణ)", hi: "कोत्तापल्ली (उदाहरण)" }, district: { en: "Delta district (sample)", te: "డెల్టా జిల్లా (నమూనా)", hi: "डेल्टा ज़िला (नमूना)" }, farmerName: { en: "Upesh Chowdary", te: "ఉపేష్ చౌదరి", hi: "उपेश चौधरी" }, fieldIds: ["fld-canal", "fld-east", "fld-north", "fld-palm"], seasonIds: ["ssn-rabi-2026", "ssn-kharif-2026", "ssn-rabi-2025"] },
  { id: "farm-gollapudi", kind: "small", name: { en: "Gollapudi sample plot", te: "గొల్లపూడి నమూనా ప్లాట్", hi: "गोल्लापुडी नमूना प्लॉट" }, village: { en: "Gollapudi (illustrative)", te: "గొల్లపూడి (ఉదాహరణ)", hi: "गोल्लापुडी (उदाहरण)" }, district: { en: "Upland district (sample)", te: "మెట్ట జిల్లా (నమూనా)", hi: "ऊपरी ज़िला (नमूना)" }, farmerName: { en: "Ravi", te: "రవి", hi: "रवि" }, fieldIds: ["fld-groundnut"], seasonIds: ["ssn-gn-rabi-2026"] },
  { id: "farm-empty", kind: "empty", name: { en: "Your own farm", te: "కొత్త పొలం (ఖాళీ ముసాయిదా)", hi: "नया खेत (खाली मसौदा)" }, village: { en: "Not recorded" }, district: { en: "Not recorded" }, farmerName: { en: "farmer", te: "డెమో రైతు", hi: "डेमो किसान" }, fieldIds: [], seasonIds: ["ssn-own-rabi-2026"] },
];

export const SEASONS: Season[] = [
  { id: "ssn-rabi-2026", farmId: "farm-kothapalli", name: { en: "Rabi 2026–27", te: "రబీ 2026–27", hi: "रबी 2026–27" }, start: "2026-10-25", end: "2027-04-15", status: "active", crop: { en: "Paddy (MTU 1010)", te: "వరి (MTU 1010)", hi: "धान (MTU 1010)" } },
  { id: "ssn-kharif-2026", farmId: "farm-kothapalli", name: { en: "Kharif 2026", te: "ఖరీఫ్ 2026", hi: "खरीफ 2026" }, start: "2026-06-10", end: "2026-12-20", status: "active", crop: { en: "Paddy (BPT 5204, MTU 7029)", te: "వరి (BPT 5204, MTU 7029)", hi: "धान (BPT 5204, MTU 7029)" } },
  { id: "ssn-rabi-2025", farmId: "farm-kothapalli", name: { en: "Rabi 2025–26", te: "రబీ 2025–26", hi: "रबी 2025–26" }, start: "2025-11-01", end: "2026-04-20", status: "closed", crop: { en: "Paddy (MTU 1010)", te: "వరి (MTU 1010)", hi: "धान (MTU 1010)" } },
  { id: "ssn-gn-rabi-2026", farmId: "farm-gollapudi", name: { en: "Rabi 2026–27", te: "రబీ 2026–27", hi: "रबी 2026–27" }, start: "2026-11-10", end: "2027-03-15", status: "active", crop: { en: "Groundnut", te: "వేరుశనగ", hi: "मूंगफली" } },
  // the farmer's own farm needs its own season, so entries never land in the sample farm's accounts
  { id: "ssn-own-rabi-2026", farmId: "farm-empty", name: { en: "Rabi 2026–27", te: "రబీ 2026–27", hi: "रबी 2026–27" }, start: "2026-10-25", end: "2027-04-15", status: "active", crop: { en: "Crop not recorded" } },
];

const paddy = { en: "Paddy", te: "వరి", hi: "धान" };
const canalIrr = { en: "Canal irrigation", te: "కాలువ నీటిపారుదల", hi: "नहर सिंचाई" };
const clayLoam = { en: "Clay loam (recorded)", te: "బంకమట్టి లోమ్ (నమోదు)", hi: "चिकनी दोमट (दर्ज)" };

export const FIELDS: Field[] = [
  { id: "fld-canal", farmId: "farm-kothapalli", name: { en: "Canal-side field", te: "కాలువ పక్క పొలం", hi: "नहर किनारे का खेत" }, areaAcres: 0.55, recordedAreaUnit: "acre", geometryVersion: 2, geometryUpdated: "2026-11-20", crop: paddy, variety: { en: "MTU 1010" }, stage: "tillering", transplantDate: "2026-11-02", seasonId: "ssn-rabi-2026", irrigation: canalIrr, soilType: clayLoam, quality: "good", lastObservation: "2026-12-04" },
  { id: "fld-east", farmId: "farm-kothapalli", name: { en: "East field", te: "తూర్పు పొలం", hi: "पूर्वी खेत" }, areaAcres: 0.6, recordedAreaUnit: "acre", geometryVersion: 1, geometryUpdated: "2026-06-12", crop: paddy, variety: { en: "MTU 1010" }, stage: "tillering", transplantDate: "2026-11-02", seasonId: "ssn-rabi-2026", irrigation: canalIrr, soilType: clayLoam, quality: "fair", lastObservation: "2026-11-29" },
  { id: "fld-north", farmId: "farm-kothapalli", name: { en: "North field", te: "ఉత్తర పొలం", hi: "उत्तरी खेत" }, areaAcres: 1.6, recordedAreaUnit: "acre", geometryVersion: 3, geometryUpdated: "2026-07-02", crop: paddy, variety: { en: "BPT 5204" }, stage: "mature", transplantDate: "2026-07-28", seasonId: "ssn-kharif-2026", irrigation: canalIrr, soilType: { en: "Black clay (recorded)", te: "నల్ల బంకమట్టి (నమోదు)", hi: "काली चिकनी मिट्टी (दर्ज)" }, quality: "good", lastObservation: "2026-12-05" },
  { id: "fld-palm", farmId: "farm-kothapalli", name: { en: "Palm-row field", te: "తాటి వరుస పొలం", hi: "ताड़ कतार वाला खेत" }, areaAcres: 0.35, recordedAreaUnit: "acre", geometryVersion: 1, geometryUpdated: "2026-06-12", crop: null, variety: null, stage: "harvested", seasonId: "ssn-kharif-2026", irrigation: canalIrr, soilType: clayLoam, quality: "poor", lastObservation: "2026-11-28" },
  { id: "fld-groundnut", farmId: "farm-gollapudi", name: { en: "Red-soil plot", te: "ఎర్ర నేల ప్లాట్", hi: "लाल मिट्टी प्लॉट" }, areaAcres: 1.0, recordedAreaUnit: "acre", geometryVersion: 1, geometryUpdated: "2026-11-08", crop: { en: "Groundnut", te: "వేరుశనగ", hi: "मूंगफली" }, variety: { en: "K-6" }, stage: "sown", sowDate: "2026-11-12", seasonId: "ssn-gn-rabi-2026", irrigation: { en: "Borewell (recorded)", te: "బోరుబావి (నమోదు)", hi: "बोरवेल (दर्ज)" }, soilType: { en: "Red sandy loam (recorded)", te: "ఎర్ర ఇసుక లోమ్ (నమోదు)", hi: "लाल बलुई दोमट (दर्ज)" }, quality: "fair" },
];

/** NDVI/NDMI sample series: each field demonstrates a distinct quality state. */
export const INDICES: IndexObservation[] = [
  // canal-side: valid, rising with tillering
  { id: "ix-c-1", fieldId: "fld-canal", index: "NDVI", date: "2026-11-19", value: 0.31, range: [0.27, 0.35], sensor: "S2-style sample", resolutionM: 10, coveragePct: 96, quality: "valid" },
  { id: "ix-c-2", fieldId: "fld-canal", index: "NDVI", date: "2026-11-29", value: 0.42, range: [0.38, 0.46], sensor: "S2-style sample", resolutionM: 10, coveragePct: 94, quality: "valid" },
  { id: "ix-c-3", fieldId: "fld-canal", index: "NDVI", date: "2026-12-04", value: 0.48, range: [0.44, 0.52], sensor: "S2-style sample", resolutionM: 10, coveragePct: 92, quality: "valid" },
  { id: "ix-c-4", fieldId: "fld-canal", index: "NDMI", date: "2026-12-04", value: 0.21, range: [0.17, 0.25], sensor: "S2-style sample", resolutionM: 20, coveragePct: 92, quality: "valid" },
  // east: latest scene cloudy
  { id: "ix-e-1", fieldId: "fld-east", index: "NDVI", date: "2026-11-29", value: 0.39, range: [0.35, 0.43], sensor: "S2-style sample", resolutionM: 10, coveragePct: 88, quality: "valid" },
  { id: "ix-e-2", fieldId: "fld-east", index: "NDVI", date: "2026-12-04", value: null, sensor: "S2-style sample", resolutionM: 10, coveragePct: 22, quality: "cloudy" },
  { id: "ix-e-3", fieldId: "fld-east", index: "NDMI", date: "2026-12-04", value: null, sensor: "S2-style sample", resolutionM: 20, coveragePct: 22, quality: "cloudy" },
  // north: only an old scene (stale)
  { id: "ix-n-1", fieldId: "fld-north", index: "NDVI", date: "2026-11-19", value: 0.56, range: [0.51, 0.61], sensor: "S2-style sample", resolutionM: 10, coveragePct: 97, quality: "stale" },
  { id: "ix-n-2", fieldId: "fld-north", index: "NDMI", date: "2026-11-19", value: 0.12, range: [0.08, 0.16], sensor: "S2-style sample", resolutionM: 20, coveragePct: 97, quality: "stale" },
  // palm-row: too small / mixed pixels near palms → insufficient
  { id: "ix-p-1", fieldId: "fld-palm", index: "NDVI", date: "2026-12-04", value: null, sensor: "S2-style sample", resolutionM: 10, coveragePct: 41, quality: "insufficient" },
];

export const SOIL: SoilRecord[] = [
  { id: "soil-1", fieldId: "fld-canal", kind: "lab-sample", property: { en: "pH", te: "pH", hi: "pH" }, value: "7.4", unit: "", depthCm: "0–15", date: "2026-05-14", source: SRC.lab },
  { id: "soil-2", fieldId: "fld-canal", kind: "lab-sample", property: { en: "Organic carbon", te: "సేంద్రియ కార్బన్", hi: "जैविक कार्बन" }, value: "0.52", unit: "%", depthCm: "0–15", date: "2026-05-14", source: SRC.lab },
  { id: "soil-3", fieldId: "fld-canal", kind: "coarse-estimate", property: { en: "Clay content", te: "బంకమట్టి శాతం", hi: "चिकनी मिट्टी अंश" }, value: "38–46", unit: "%", depthCm: "0–30", date: "2026-01-01", source: SRC.soilGrid, uncertainty: { en: "250 m grid estimate — may not reflect this field. Not a lab result.", te: "250 మీ గ్రిడ్ అంచనా — ఈ పొలానికి సరిపోకపోవచ్చు. ల్యాబ్ ఫలితం కాదు.", hi: "250 मी ग्रिड अनुमान — इस खेत को न दर्शाए। लैब परिणाम नहीं।" } },
  { id: "soil-4", fieldId: "fld-east", kind: "farmer-observation", property: { en: "Surface cracking after drainage", te: "నీరు తీసిన తర్వాత పగుళ్లు", hi: "पानी निकालने के बाद दरारें" }, value: "Moderate", unit: "", depthCm: "surface", date: "2026-11-27", source: SRC.farmer },
  { id: "soil-5", fieldId: "fld-north", kind: "coarse-estimate", property: { en: "Clay content", te: "బంకమట్టి శాతం", hi: "चिकनी मिट्टी अंश" }, value: "44–55", unit: "%", depthCm: "0–30", date: "2026-01-01", source: SRC.soilGrid, uncertainty: { en: "250 m grid estimate — not measured on this field.", te: "250 మీ గ్రిడ్ అంచనా — ఈ పొలంలో కొలవలేదు.", hi: "250 मी ग्रिड अनुमान — इस खेत पर मापा नहीं गया।" } },
];

export const OBSERVATIONS: Observation[] = [
  { id: "obs-1", fieldId: "fld-canal", date: "2026-12-04", recordedAt: "2026-12-04T05:10:00Z", type: { en: "Standing water depth", te: "నిలిచిన నీటి లోతు", hi: "खड़े पानी की गहराई" }, value: "5", unit: "cm", source: "farmer" },
  { id: "obs-2", fieldId: "fld-canal", date: "2026-11-30", recordedAt: "2026-11-30T06:00:00Z", type: { en: "Tillers per hill (count of 5 hills)", te: "ఒక్కో కుదురుకు పిలకలు (5 కుదుళ్ల లెక్క)", hi: "प्रति पौधा कल्ले (5 पौधों की गिनती)" }, value: "9", unit: "", source: "farmer" },
  { id: "obs-3", fieldId: "fld-north", date: "2026-12-05", recordedAt: "2026-12-05T04:40:00Z", type: { en: "Grain moisture (hand meter, sample)", te: "గింజ తేమ (చేతి మీటర్, నమూనా)", hi: "दाने की नमी (हैंड मीटर, नमूना)" }, value: "21", unit: "%", source: "farmer", note: { en: "Harvest usually waits for about 20% or below.", te: "సాధారణంగా సుమారు 20% లేదా తక్కువ వచ్చే వరకు కోత వేచి ఉంటుంది.", hi: "कटाई आमतौर पर लगभग 20% या कम होने तक रुकती है।" } },
  { id: "obs-4", fieldId: "fld-east", date: "2026-11-27", recordedAt: "2026-11-27T05:20:00Z", type: { en: "Standing water depth", te: "నిలిచిన నీటి లోతు", hi: "खड़े पानी की गहराई" }, value: "3", unit: "cm", source: "farmer" },
  { id: "obs-5", fieldId: "fld-east", date: "2026-11-27", recordedAt: "2026-11-28T09:00:00Z", type: { en: "Standing water depth", te: "నిలిచిన నీటి లోతు", hi: "खड़े पानी की गहराई" }, value: "4", unit: "cm", source: "farmer", correctionOf: "obs-4", note: { en: "Corrected next day (measured at a deeper spot).", te: "మరుసటి రోజు సరిదిద్దారు.", hi: "अगले दिन सुधारा गया।" } },
];

export const TASKS: FarmTask[] = [
  { id: "tsk-drain", fieldId: "fld-canal", priority: "high", status: "todo", due: "2026-12-07", basis: "crop-calendar", source: SRC.calendar,
    title: { en: "Lower water to 2–3 cm before top-dressing", te: "పై ఎరువు వేసే ముందు నీటిని 2–3 సెం.మీ.కు తగ్గించండి", hi: "ऊपरी खाद से पहले पानी 2–3 सेमी तक कम करें" },
    reason: { en: "Day 34 after transplanting (tillering). The sample forecast shows no significant rain for 48 hours.", te: "నాటిన 34వ రోజు (పిలకల దశ). నమూనా అంచనాలో 48 గంటలు గణనీయమైన వర్షం లేదు.", hi: "रोपाई के बाद 34वाँ दिन (कल्ले निकलना)। नमूना पूर्वानुमान में 48 घंटे तक खास बारिश नहीं।" } },
  { id: "tsk-moisture", fieldId: "fld-north", priority: "normal", status: "todo", due: "2026-12-08", basis: "observation", source: SRC.farmer,
    title: { en: "Re-check grain moisture before booking a harvester", te: "హార్వెస్టర్ బుక్ చేసే ముందు గింజ తేమ మళ్లీ చూడండి", hi: "हार्वेस्टर बुक करने से पहले दाने की नमी फिर जाँचें" },
    reason: { en: "Last reading 21% on 5 Dec. Harvest options depend on it.", te: "చివరి రీడింగ్ డిసెంబర్ 5న 21%. కోత ఎంపికలు దీనిపై ఆధారపడతాయి.", hi: "पिछली रीडिंग 5 दिसंबर को 21%। कटाई के विकल्प इस पर निर्भर हैं।" } },
  { id: "tsk-weeds", fieldId: "fld-east", priority: "normal", status: "todo", due: "2026-12-10", basis: "crop-calendar", source: SRC.calendar,
    title: { en: "Walk the East field for weeds and pests", te: "తూర్పు పొలంలో కలుపు, పురుగుల కోసం పరిశీలించండి", hi: "पूर्वी खेत में खरपतवार और कीट देखें" },
    reason: { en: "Latest satellite scene was cloudy, so a field visit replaces it this week.", te: "తాజా ఉపగ్రహ దృశ్యం మేఘావృతం, కాబట్టి ఈ వారం పొలం సందర్శన అవసరం.", hi: "नवीनतम उपग्रह दृश्य में बादल थे, इसलिए इस सप्ताह खेत का दौरा करें।" } },
  { id: "tsk-ledger", fieldId: "fld-palm", priority: "normal", status: "todo", due: "2026-12-12", basis: "observation", source: SRC.farmer,
    title: { en: "Record the Palm-row field harvest sale", te: "తాటి వరుస పొలం కోత అమ్మకాన్ని నమోదు చేయండి", hi: "ताड़ कतार खेत की बिक्री दर्ज करें" },
    reason: { en: "Harvested on 28 Nov; the sale is reported but has no receipt yet.", te: "నవంబర్ 28న కోత; అమ్మకం చెప్పారు కానీ రసీదు లేదు.", hi: "28 नवंबर को कटाई; बिक्री बताई गई पर रसीद नहीं।" } },
  { id: "tsk-nursery", fieldId: "fld-canal", priority: "normal", status: "done", due: "2026-11-02", basis: "crop-calendar", source: SRC.calendar,
    title: { en: "Transplant Rabi seedlings", te: "రబీ నారు నాటండి", hi: "रबी पौध रोपें" }, reason: { en: "Nursery age 25 days.", te: "నారు వయస్సు 25 రోజులు.", hi: "पौध की आयु 25 दिन।" } },
];

const ISSUED = "2026-12-06T00:30:00Z"; // 06:00 IST
export const WEATHER: WeatherDay[] = [
  { date: "2026-12-03", issued: "2026-12-04T00:00:00Z", validFrom: "2026-12-03T00:00:00Z", validTo: "2026-12-03T23:59:00Z", kind: "observation", rainMm: 0, tMinC: 19, tMaxC: 29, resolutionKm: 0 },
  { date: "2026-12-04", issued: "2026-12-05T00:00:00Z", validFrom: "2026-12-04T00:00:00Z", validTo: "2026-12-04T23:59:00Z", kind: "observation", rainMm: 2.4, tMinC: 20, tMaxC: 28, resolutionKm: 0 },
  { date: "2026-12-05", issued: "2026-12-06T00:00:00Z", validFrom: "2026-12-05T00:00:00Z", validTo: "2026-12-05T23:59:00Z", kind: "observation", rainMm: null, tMinC: 20, tMaxC: 29, resolutionKm: 0 },
  ...[
    [6, 0, 10, 19, 29, 9], [7, 0, 10, 18, 29, 11], [8, 1.2, 35, 19, 28, 12], [9, 8.5, 70, 21, 26, 18], [10, 14.0, 80, 21, 25, 24], [11, 3.1, 45, 20, 27, 14], [12, 0, 15, 19, 28, 10],
  ].map(([d, r, p, lo, hi, w]) => ({
    date: `2026-12-${String(d).padStart(2, "0")}`, issued: ISSUED, validFrom: `2026-12-${String(d).padStart(2, "0")}T00:00:00Z`, validTo: `2026-12-${String(d).padStart(2, "0")}T23:59:00Z`,
    kind: "forecast" as const, rainMm: r ?? null, rainProbPct: p, tMinC: lo ?? null, tMaxC: hi ?? null, windKmh: w, resolutionKm: 12,
  })),
];

export const WARNINGS: WeatherWarning[] = [
  { id: "wrn-rain", level: "advisory", source: SRC.warning, issued: "2026-12-06T01:00:00Z", validTo: "2026-12-11T12:30:00Z",
    title: { en: "Demo advisory: moderate to heavy rain possible, 9–10 Dec", te: "డెమో సూచన: డిసెంబర్ 9–10 మోస్తరు నుండి భారీ వర్షం అవకాశం", hi: "डेमो सलाह: 9–10 दिसंबर को मध्यम से भारी बारिश संभव" },
    body: { en: "Fixture written in the style of an official advisory. It is not a real bulletin. Plan harvest and drying with this uncertainty in mind.", te: "అధికారిక సూచన శైలిలో రాసిన నమూనా. ఇది నిజమైన బులెటిన్ కాదు.", hi: "आधिकारिक सलाह की शैली में लिखा नमूना। यह वास्तविक बुलेटिन नहीं है।" } },
  { id: "wrn-old", level: "watch", source: SRC.warning, issued: "2026-11-20T01:00:00Z", validTo: "2026-11-22T12:30:00Z",
    title: { en: "Demo watch: strong winds (expired)", te: "డెమో గమనిక: బలమైన గాలులు (గడువు ముగిసింది)", hi: "डेमो निगरानी: तेज़ हवाएँ (समाप्त)" },
    body: { en: "Expired fixture kept to show how past notices are dismissed.", te: "గడువు ముగిసిన నమూనా.", hi: "समाप्त नमूना।" } },
];

/** The regional forecast grid cell covering the sample farm (abstract coordinates, illustrative). */
export const WEATHER_CELL: [number, number][] = [[-0.0009, -0.0006], [0.0024, -0.0006], [0.0024, 0.0014], [-0.0009, 0.0014], [-0.0009, -0.0006]];
