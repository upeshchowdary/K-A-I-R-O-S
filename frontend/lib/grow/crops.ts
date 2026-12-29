/**
 * Crop traits for the pair check and the planting plans.
 *
 * Traits (family, height, root depth, nitrogen fixing, water need, waterlogging and shade
 * tolerance) are standard agronomy. Sowing windows are the typical Andhra Pradesh windows
 * (kharif June–August, rabi October–January, summer February–March). They are a planning aid, and
 * a variety's own window from the KVK or the seed packet wins over them. The page says so.
 */
import type { Crop, CropId, Zone } from "./types";

const DELTA: Zone[] = ["godavari", "krishna", "north-coastal"];
const UPLAND: Zone[] = ["scarce-rainfall", "southern", "krishna"];

export const CROPS: Record<CropId, Crop> = {
  paddy: {
    // field days from transplanting: 115–150-day (seed to seed) varieties less a ~25-day nursery
    id: "paddy", name: { en: "Paddy" }, family: "poaceae", use: "cereal", days: [90, 125], height: "mid", root: "shallow", fixesN: false,
    water: "high", waterlog: "tolerant", shade: "none", soils: ["clay", "black", "loam"], pests: ["stem-borer"],
    windows: [{ season: "kharif", from: "06-10", to: "08-20" }, { season: "rabi", from: "11-15", to: "01-20", zones: [...DELTA, "southern"], note: { en: "Delta second crop; Nellore's main paddy season" } }],
  },
  blackgram: {
    id: "blackgram", name: { en: "Black gram (urad)" }, family: "fabaceae", use: "pulse", days: [70, 85], height: "low", root: "medium", fixesN: true,
    water: "low", waterlog: "none", shade: "some", soils: ["clay", "black", "loam", "red-sandy"], pests: ["whitefly-virus", "helicoverpa"], residualMoisture: true,
    windows: [{ season: "kharif", from: "06-15", to: "07-31" }, { season: "rabi", from: "11-01", to: "12-31", zones: DELTA, note: { en: "Rice-fallow sowing in the delta" } }, { season: "summer", from: "02-01", to: "03-10" }],
  },
  greengram: {
    id: "greengram", name: { en: "Green gram (moong)" }, family: "fabaceae", use: "pulse", days: [60, 75], height: "low", root: "medium", fixesN: true,
    water: "low", waterlog: "none", shade: "some", soils: ["clay", "black", "loam", "red-sandy"], pests: ["whitefly-virus", "helicoverpa"], residualMoisture: true,
    windows: [{ season: "kharif", from: "06-15", to: "07-31" }, { season: "rabi", from: "10-15", to: "12-20" }, { season: "summer", from: "02-01", to: "03-10" }],
  },
  redgram: {
    id: "redgram", name: { en: "Red gram (pigeon pea)" }, family: "fabaceae", use: "pulse", days: [150, 180], height: "tall", root: "deep", fixesN: true,
    water: "low", waterlog: "none", shade: "none", soils: ["red-sandy", "black", "loam"], pests: ["helicoverpa"],
    windows: [{ season: "kharif", from: "06-15", to: "07-31" }],
  },
  bengalgram: {
    id: "bengalgram", name: { en: "Bengal gram (chickpea)" }, family: "fabaceae", use: "pulse", days: [90, 110], height: "low", root: "deep", fixesN: true,
    water: "low", waterlog: "none", shade: "none", soils: ["black", "loam"], pests: ["helicoverpa", "wilt"], storedMoisture: true,
    windows: [{ season: "rabi", from: "10-01", to: "11-20", zones: UPLAND }],
  },
  cowpea: {
    id: "cowpea", name: { en: "Cowpea" }, family: "fabaceae", use: "pulse", days: [70, 90], height: "low", root: "medium", fixesN: true,
    water: "low", waterlog: "none", shade: "some", soils: ["red-sandy", "loam", "black", "sandy"], pests: ["spodoptera"],
    windows: [{ season: "kharif", from: "06-15", to: "08-15" }, { season: "summer", from: "02-01", to: "03-15" }],
  },
  groundnut: {
    id: "groundnut", name: { en: "Groundnut" }, family: "fabaceae", use: "oilseed", days: [105, 125], height: "low", root: "medium", fixesN: true,
    water: "medium", waterlog: "none", shade: "none", soils: ["red-sandy", "sandy", "loam"], pests: ["spodoptera", "thrips", "helicoverpa"],
    windows: [{ season: "kharif", from: "06-15", to: "07-31" }, { season: "rabi", from: "11-01", to: "12-31" }],
  },
  maize: {
    id: "maize", name: { en: "Maize" }, family: "poaceae", use: "cereal", days: [100, 120], height: "tall", root: "deep", fixesN: false,
    water: "medium", waterlog: "none", shade: "none", soils: ["loam", "black", "red-sandy", "clay"], pests: ["fall-armyworm", "stem-borer"],
    windows: [{ season: "kharif", from: "06-15", to: "07-31" }, { season: "rabi", from: "10-15", to: "12-20" }],
  },
  sorghum: {
    id: "sorghum", name: { en: "Sorghum (jowar)" }, family: "poaceae", use: "cereal", days: [100, 120], height: "tall", root: "deep", fixesN: false,
    water: "low", waterlog: "some", shade: "none", soils: ["black", "red-sandy", "loam"], pests: ["fall-armyworm", "stem-borer"], storedMoisture: true,
    windows: [{ season: "kharif", from: "06-15", to: "07-31" }, { season: "rabi", from: "09-15", to: "10-31", zones: UPLAND }],
  },
  sunflower: {
    id: "sunflower", name: { en: "Sunflower" }, family: "asteraceae", use: "oilseed", days: [90, 100], height: "tall", root: "deep", fixesN: false,
    water: "medium", waterlog: "none", shade: "none", soils: ["black", "loam", "red-sandy", "clay"], pests: ["helicoverpa", "spodoptera"], storedMoisture: true,
    windows: [{ season: "kharif", from: "06-15", to: "07-31" }, { season: "rabi", from: "10-15", to: "12-15" }],
  },
  sesame: {
    id: "sesame", name: { en: "Sesame (gingelly)" }, family: "pedaliaceae", use: "oilseed", days: [80, 95], height: "mid", root: "medium", fixesN: false,
    water: "low", waterlog: "none", shade: "none", soils: ["loam", "red-sandy", "sandy", "black"], pests: [],
    windows: [{ season: "summer", from: "01-15", to: "02-28", note: { en: "After rice, on rice-fallow moisture plus one or two irrigations" } }, { season: "kharif", from: "06-15", to: "07-15" }],
  },
  castor: {
    id: "castor", name: { en: "Castor" }, family: "euphorbiaceae", use: "oilseed", days: [150, 180], height: "tall", root: "deep", fixesN: false,
    water: "low", waterlog: "none", shade: "none", soils: ["red-sandy", "loam", "sandy"], pests: ["spodoptera"],
    windows: [{ season: "kharif", from: "06-15", to: "08-15" }],
  },
  cotton: {
    id: "cotton", name: { en: "Cotton" }, family: "malvaceae", use: "fibre", days: [150, 180], height: "tall", root: "deep", fixesN: false,
    water: "medium", waterlog: "none", shade: "none", soils: ["black", "loam", "red-sandy"], pests: ["whitefly-virus", "helicoverpa", "spodoptera", "thrips"],
    windows: [{ season: "kharif", from: "06-01", to: "07-31" }],
  },
  chilli: {
    id: "chilli", name: { en: "Chilli" }, family: "solanaceae", use: "spice", days: [150, 210], height: "mid", root: "medium", fixesN: false,
    water: "medium", waterlog: "none", shade: "some", soils: ["black", "loam", "red-sandy"], pests: ["thrips", "helicoverpa", "spodoptera", "wilt"],
    windows: [{ season: "kharif", from: "08-01", to: "10-15", note: { en: "Transplanting" } }],
  },
  onion: {
    id: "onion", name: { en: "Onion" }, family: "amaryllidaceae", use: "vegetable", days: [100, 130], height: "low", root: "shallow", fixesN: false,
    water: "medium", waterlog: "none", shade: "none", soils: ["loam", "red-sandy", "black"], pests: ["thrips"],
    windows: [{ season: "rabi", from: "10-15", to: "12-15", note: { en: "Transplanting" } }, { season: "kharif", from: "06-01", to: "07-31", zones: ["scarce-rainfall"], note: { en: "Kharif onion (Kurnool)" } }],
  },
  coriander: {
    id: "coriander", name: { en: "Coriander" }, family: "apiaceae", use: "spice", days: [45, 110], height: "low", root: "shallow", fixesN: false,
    water: "low", waterlog: "none", shade: "some", soils: ["black", "loam", "red-sandy"], pests: [], storedMoisture: true,
    windows: [{ season: "rabi", from: "10-01", to: "11-30" }],
  },
  turmeric: {
    id: "turmeric", name: { en: "Turmeric" }, family: "zingiberaceae", use: "spice", days: [210, 270], height: "mid", root: "shallow", fixesN: false,
    water: "high", waterlog: "none", shade: "tolerant", soils: ["loam", "red-sandy", "clay"], pests: [],
    windows: [{ season: "kharif", from: "05-15", to: "07-15" }],
  },
  sugarcane: {
    id: "sugarcane", name: { en: "Sugarcane" }, family: "poaceae", use: "cash", days: [330, 365], height: "tall", root: "deep", fixesN: false,
    water: "high", waterlog: "some", shade: "none", soils: ["loam", "black", "clay", "red-sandy"], pests: ["stem-borer"],
    windows: [{ season: "rabi", from: "12-15", to: "03-15", note: { en: "Planting (eksali)" } }],
  },
  tomato: {
    id: "tomato", name: { en: "Tomato" }, family: "solanaceae", use: "vegetable", days: [100, 140], height: "mid", root: "medium", fixesN: false,
    water: "medium", waterlog: "none", shade: "none", soils: ["loam", "red-sandy", "black"], pests: ["helicoverpa", "whitefly-virus", "thrips", "wilt", "nematode"],
    windows: [{ season: "rabi", from: "10-01", to: "12-15", note: { en: "Transplanting" } }, { season: "kharif", from: "06-15", to: "07-31", note: { en: "Transplanting" } }],
  },
  okra: {
    id: "okra", name: { en: "Okra (bhendi)" }, family: "malvaceae", use: "vegetable", days: [90, 110], height: "mid", root: "medium", fixesN: false,
    water: "medium", waterlog: "none", shade: "none", soils: ["loam", "red-sandy", "black"], pests: ["whitefly-virus", "helicoverpa", "nematode"],
    windows: [{ season: "kharif", from: "06-15", to: "07-31" }, { season: "summer", from: "02-01", to: "03-15" }],
  },
  marigold: {
    id: "marigold", name: { en: "Marigold" }, family: "asteraceae", use: "flower", days: [90, 120], height: "mid", root: "shallow", fixesN: false,
    water: "medium", waterlog: "none", shade: "some", soils: ["loam", "red-sandy", "black"], pests: ["helicoverpa"],
    windows: [{ season: "rabi", from: "09-15", to: "12-15" }, { season: "kharif", from: "06-15", to: "07-31" }],
  },
  dhaincha: {
    id: "dhaincha", name: { en: "Dhaincha (green manure)" }, family: "fabaceae", use: "green-manure", days: [45, 55], height: "tall", root: "deep", fixesN: true,
    water: "medium", waterlog: "tolerant", shade: "none", soils: ["clay", "black", "loam", "saline", "red-sandy"], pests: [],
    windows: [{ season: "summer", from: "04-15", to: "06-10", note: { en: "Sown before kharif and ploughed in at about 45 days" } }],
  },
  coconut: {
    id: "coconut", name: { en: "Coconut" }, family: "arecaceae", use: "plantation", days: [3650, 3650], height: "tall", root: "deep", fixesN: false,
    water: "high", waterlog: "some", shade: "none", soils: ["loam", "red-sandy", "sandy", "clay"], pests: [], windows: [], perennial: true,
  },
  oilpalm: {
    id: "oilpalm", name: { en: "Oil palm" }, family: "arecaceae", use: "plantation", days: [3650, 3650], height: "tall", root: "deep", fixesN: false,
    water: "high", waterlog: "some", shade: "none", soils: ["loam", "clay", "red-sandy"], pests: [], windows: [], perennial: true,
  },
  cocoa: {
    id: "cocoa", name: { en: "Cocoa" }, family: "malvaceae", use: "plantation", days: [3650, 3650], height: "mid", root: "medium", fixesN: false,
    water: "high", waterlog: "none", shade: "tolerant", soils: ["loam", "clay", "red-sandy"], pests: [], windows: [], perennial: true,
  },
};

export const CROP_IDS = Object.keys(CROPS) as CropId[];
/** Other names a farmer or a shop writes. */
const ALSO: Partial<Record<CropId, string[]>> = { paddy: ["rice"], maize: ["corn"], chilli: ["chili", "chillies", "chilies", "mirchi"], groundnut: ["peanut"], cotton: ["kapas"], tomato: ["tomatoes"], redgram: ["kandi", "toor", "tur"], blackgram: ["blackgram", "minumulu"], greengram: ["greengram", "pesalu"], bengalgram: ["bengalgram", "chana"], okra: ["ladies finger"], coconut: ["coconuts"], sesame: ["til"] };
const NAMED = CROP_IDS.flatMap((id) => { const [whole, inside] = CROPS[id].name.en.toLowerCase().replace(")", "").split(" ("); return [whole!, ...(inside && id !== "dhaincha" ? [inside] : []), ...(ALSO[id] ?? [])].map((n) => [n, id] as const); }).sort((a, b) => b[0].length - a[0].length);
/** The crop in a name as typed ("Black gram LBG 752"), by a whole name inside it. Null when none is known. */
export const cropNamed = (name: string | null | undefined): CropId | null => { const n = ` ${(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `; return NAMED.find(([x]) => n.includes(` ${x} `) || n.includes(` ${x}s `))?.[1] ?? null; };
/** crops a farmer can choose as a field's main crop (cocoa only grows under palms) */
export const MAIN_CROPS: CropId[] = CROP_IDS.filter((c) => c !== "cocoa" && c !== "marigold" && c !== "dhaincha");
