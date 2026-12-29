/**
 * Andhra Pradesh districts (2022 boundaries) mapped to the ANGRAU agro-climatic zone that covers
 * most of each one. Border mandals can fall in the next zone, so the page lets the farmer change it.
 */
import type { LText } from "@/lib/demo/types";
import type { Zone } from "./types";

export const ZONES: Record<Zone, { name: LText; station: string }> = {
  "north-coastal": { name: { en: "North Coastal" }, station: "RARS Anakapalle" },
  godavari: { name: { en: "Godavari" }, station: "RARS Maruteru" },
  krishna: { name: { en: "Krishna" }, station: "RARS Lam, Guntur" },
  southern: { name: { en: "Southern" }, station: "RARS Tirupati" },
  "scarce-rainfall": { name: { en: "Scarce Rainfall (Rayalaseema)" }, station: "RARS Nandyal" },
  "high-altitude": { name: { en: "High Altitude and Tribal" }, station: "RARS Chintapalli" },
};

export const DISTRICT_ZONE: Record<string, Zone> = {
  Srikakulam: "north-coastal", Vizianagaram: "north-coastal", Visakhapatnam: "north-coastal", Anakapalli: "north-coastal",
  "Parvathipuram Manyam": "high-altitude", "Alluri Sitharama Raju": "high-altitude",
  Kakinada: "godavari", "East Godavari": "godavari", "Dr. B.R. Ambedkar Konaseema": "godavari", "West Godavari": "godavari", Eluru: "godavari",
  Krishna: "krishna", NTR: "krishna", Guntur: "krishna", Bapatla: "krishna", Palnadu: "krishna", Prakasam: "krishna",
  "Sri Potti Sriramulu Nellore": "southern", Tirupati: "southern", Chittoor: "southern", Annamayya: "southern",
  Kurnool: "scarce-rainfall", Nandyal: "scarce-rainfall", Anantapur: "scarce-rainfall", "Sri Sathya Sai": "scarce-rainfall", "YSR Kadapa": "scarce-rainfall",
};

export const DISTRICTS = Object.keys(DISTRICT_ZONE).sort((a, b) => a.localeCompare(b));
