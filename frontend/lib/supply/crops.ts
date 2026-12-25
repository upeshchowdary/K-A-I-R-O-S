/** The crops of the supply outlook. How long a crop keeps decides which advice is safe to show. */
import type { SupplyCropId } from "./types";

type Keeps = "dry" | "weeks" | "days";
export const SUPPLY_CROPS: Record<SupplyCropId, { name: string; keeps: Keeps; aliases: string[] }> = {
  paddy: { name: "Paddy", keeps: "dry", aliases: ["rice", "dhan", "vari"] },
  cotton: { name: "Cotton", keeps: "dry", aliases: ["kapas", "patti"] },
  maize: { name: "Maize", keeps: "dry", aliases: ["corn", "makka", "mokkajonna"] },
  chilli: { name: "Dry chilli", keeps: "dry", aliases: ["chilli", "chili", "red chilli", "mirchi", "mirapa", "dry chillies"] },
  groundnut: { name: "Groundnut", keeps: "dry", aliases: ["peanut", "verusenaga"] },
  turmeric: { name: "Turmeric", keeps: "dry", aliases: ["pasupu", "haldi"] },
  blackgram: { name: "Black gram", keeps: "dry", aliases: ["urad", "minumulu", "urd"] },
  greengram: { name: "Green gram", keeps: "dry", aliases: ["moong", "mung", "pesalu"] },
  bengalgram: { name: "Bengal gram", keeps: "dry", aliases: ["chickpea", "chana", "gram", "senagalu"] },
  redgram: { name: "Red gram", keeps: "dry", aliases: ["tur", "toor", "arhar", "pigeon pea", "kandulu"] },
  tomato: { name: "Tomato", keeps: "days", aliases: ["tamata"] },
  onion: { name: "Onion", keeps: "weeks", aliases: ["ulli", "pyaz"] },
  banana: { name: "Banana", keeps: "days", aliases: ["arati"] },
  mango: { name: "Mango", keeps: "days", aliases: ["mamidi"] },
};
export const SUPPLY_CROP_IDS = Object.keys(SUPPLY_CROPS) as SupplyCropId[];

/** another crop under a like name, with its own arrivals: never answered with the record of the one it sounds like */
export const OTHER_CROP = /\b(?:green|fresh) ?chil|\bhorse ?gram|\b(?:sweet|baby) ?corn|\brice bran/i;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
/** one crop is sold under many names: "Mirchi", "Red Chillies" and "chilli" are the same choice here */
export function supplyCrop(raw: unknown): SupplyCropId | null {
  if (typeof raw !== "string") return null;
  const q = squash(raw), one = q.replace(/(es|s)$/, "");
  if (!q) return null;
  if (OTHER_CROP.test(raw)) return null;
  return SUPPLY_CROP_IDS.find((id) => [id, SUPPLY_CROPS[id].name, ...SUPPLY_CROPS[id].aliases].some((n) => [q, one].includes(squash(n)) || squash(n).replace(/(es|s)$/, "") === one)) ?? null;
}

/** 28 districts since 31 December 2025. AGMARKNET spells some of them its own way. */
export const SUPPLY_DISTRICTS = [
  "Alluri Sitharama Raju", "Anakapalli", "Anantapur", "Annamayya", "Bapatla", "Chittoor", "Dr. B.R. Ambedkar Konaseema", "East Godavari", "Eluru",
  "Guntur", "Kakinada", "Krishna", "Kurnool", "Markapuram", "NTR", "Nandyal", "Palnadu", "Parvathipuram Manyam", "Polavaram", "Prakasam",
  "Sri Potti Sriramulu Nellore", "Sri Sathya Sai", "Srikakulam", "Tirupati", "Visakhapatnam", "Vizianagaram", "West Godavari", "YSR Kadapa",
] as const;
const AGMARKNET_SPELLING: Record<string, string> = {
  anakapally: "Anakapalli", ananthapuramu: "Anantapur", chittor: "Chittoor", drbrakonaseema: "Dr. B.R. Ambedkar Konaseema", spsrnellore: "Sri Potti Sriramulu Nellore",
  tirupathi: "Tirupati", vijayanagaram: "Vizianagaram", nellore: "Sri Potti Sriramulu Nellore", konaseema: "Dr. B.R. Ambedkar Konaseema", kadapa: "YSR Kadapa", vijayawada: "NTR", vizag: "Visakhapatnam",
};
export function supplyDistrict(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const q = squash(raw.replace(/\bdistrict\b/i, ""));
  return SUPPLY_DISTRICTS.find((d) => squash(d) === q) ?? AGMARKNET_SPELLING[q] ?? null;
}
