/**
 * Verified Andhra Pradesh (28 Districts post Dec-2025 reorganization), neighbouring state labels,
 * and major agricultural waterways/canals/barrages for accurate search, CGWB WRIS fallback, and crisp map labeling.
 */

import { districtNameAt } from "./agro";

export interface ApDistrictSpec {
  id: string;
  name: string;
  shortLabel: string;
  hq: string;
  abbr: string;
  labelCenter: [number, number];
  hqCenter: [number, number];
  bbox: [number, number, number, number];
  aliases: string[];
  wrisDistricts: string[];
}

export interface RegionalLabelFeature {
  id: string;
  name: string;
  sublabel?: string;
  kind: "state" | "river" | "canal" | "reservoir";
  minZoom: number;
  maxZoom: number;
  coordinates: [number, number];
}

export const AP_DISTRICTS: ApDistrictSpec[] = [
  { id: "IN-AP.alluri-sitharama-raju", name: "Alluri Sitharama Raju", shortLabel: "ASR (Paderu)", hq: "Paderu", abbr: "ALL", labelCenter: [82.48, 17.92], hqCenter: [82.66, 18.08], bbox: [81.65, 17.35, 83.05, 18.45], aliases: ["asr", "paderu", "araku", "chintapalli"], wrisDistricts: ["Alluri Sitharama Raju", "Visakhapatnam", "East Godavari"] },
  { id: "IN-AP.anakapalli", name: "Anakapalli", shortLabel: "Anakapalli", hq: "Anakapalli", abbr: "AKP", labelCenter: [82.88, 17.66], hqCenter: [83.00, 17.69], bbox: [82.52, 17.36, 83.18, 17.98], aliases: ["anakapalle", "narsipatnam", "yelamanchili"], wrisDistricts: ["Anakapalli", "Anakapalle", "Visakhapatnam"] },
  { id: "IN-AP.ananthapuramu", name: "Ananthapuramu", shortLabel: "Ananthapuramu", hq: "Anantapuram", abbr: "ANA", labelCenter: [77.52, 14.72], hqCenter: [77.60, 14.68], bbox: [76.82, 14.22, 78.15, 15.18], aliases: ["anantapur", "anantapuramu", "tadpatri", "gooty"], wrisDistricts: ["Ananthapuramu", "Anantapur", "Anantapuramu"] },
  { id: "IN-AP.annamayya", name: "Annamayya", shortLabel: "Annamayya", hq: "Madanapalle", abbr: "ANN", labelCenter: [78.75, 13.88], hqCenter: [78.50, 13.55], bbox: [78.18, 13.38, 79.35, 14.42], aliases: ["madanapalle", "madanapalli", "rayachoti", "rajampet"], wrisDistricts: ["Annamayya", "Kadapa", "Y.S.R.", "Chittoor"] },
  { id: "IN-AP.bapatla", name: "Bapatla", shortLabel: "Bapatla", hq: "Bapatla", abbr: "BAP", labelCenter: [80.42, 15.96], hqCenter: [80.47, 15.90], bbox: [80.08, 15.68, 80.88, 16.22], aliases: ["chirala", "repalle", "addanki"], wrisDistricts: ["Bapatla", "Guntur", "Prakasam"] },
  { id: "IN-AP.chittoor", name: "Chittoor", shortLabel: "Chittoor", hq: "Chittoor", abbr: "CHI", labelCenter: [78.92, 13.22], hqCenter: [79.10, 13.22], bbox: [78.42, 12.65, 79.35, 13.52], aliases: ["palamaner", "kuppam", "nagari"], wrisDistricts: ["Chittoor"] },
  { id: "IN-AP.dr-b-r-ambedkar-konaseema", name: "Dr. B. R. Ambedkar Konaseema", shortLabel: "Konaseema", hq: "Amalapuram", abbr: "KON", labelCenter: [82.00, 16.60], hqCenter: [82.00, 16.58], bbox: [81.72, 16.36, 82.34, 16.86], aliases: ["konaseema", "amalapuram", "ramachandrapuram", "ravulapalem"], wrisDistricts: ["Dr. B. R. Ambedkar Konaseema", "Konaseema", "East Godavari"] },
  { id: "IN-AP.east-godavari", name: "East Godavari", shortLabel: "East Godavari", hq: "Rajamahendravaram", abbr: "EAS", labelCenter: [81.76, 17.02], hqCenter: [81.78, 17.00], bbox: [81.52, 16.78, 82.04, 17.28], aliases: ["rajahmundry", "rajamahendravaram", "kovvur", "nidadavole"], wrisDistricts: ["East Godavari", "West Godavari"] },
  { id: "IN-AP.eluru", name: "Eluru", shortLabel: "Eluru", hq: "Eluru", abbr: "ELU", labelCenter: [81.14, 16.82], hqCenter: [81.10, 16.71], bbox: [80.72, 16.48, 81.52, 17.22], aliases: ["nuzvid", "jangareddygudem", "kaikaluru"], wrisDistricts: ["Eluru", "West Godavari", "Krishna"] },
  { id: "IN-AP.guntur", name: "Guntur", shortLabel: "Guntur", hq: "Guntur", abbr: "GUN", labelCenter: [80.52, 16.30], hqCenter: [80.44, 16.31], bbox: [80.24, 16.08, 80.78, 16.52], aliases: ["tenali", "mangalagiri", "tadepalle", "ponnur", "kothapalli"], wrisDistricts: ["Guntur"] },
  { id: "IN-AP.kakinada", name: "Kakinada", shortLabel: "Kakinada", hq: "Kakinada", abbr: "KAK", labelCenter: [82.22, 17.08], hqCenter: [82.24, 16.99], bbox: [81.98, 16.80, 82.58, 17.46], aliases: ["samalkot", "peddapuram", "tuni", "pithapuram"], wrisDistricts: ["Kakinada", "East Godavari"] },
  { id: "IN-AP.krishna", name: "Krishna", shortLabel: "Krishna", hq: "Machilipatnam", abbr: "KRI", labelCenter: [81.02, 16.26], hqCenter: [81.13, 16.19], bbox: [80.74, 15.88, 81.36, 16.56], aliases: ["machilipatnam", "gudivada", "vuyyuru", "avani", "avanigadda"], wrisDistricts: ["Krishna"] },
  { id: "IN-AP.kurnool", name: "Kurnool", shortLabel: "Kurnool", hq: "Kurnool", abbr: "KUR", labelCenter: [77.66, 15.72], hqCenter: [78.04, 15.83], bbox: [76.96, 15.32, 78.20, 16.06], aliases: ["adoni", "yemmiganur", "aluru"], wrisDistricts: ["Kurnool"] },
  { id: "IN-AP.markapuram", name: "Markapuram", shortLabel: "Markapuram", hq: "Markapuram", abbr: "MAR", labelCenter: [79.18, 15.68], hqCenter: [79.27, 15.74], bbox: [78.78, 15.24, 79.64, 16.08], aliases: ["markapur", "giddalur", "kanigiri", "yerragondapalem"], wrisDistricts: ["Markapuram", "Prakasam"] },
  { id: "IN-AP.nandyal", name: "Nandyal", shortLabel: "Nandyal", hq: "Nandyal", abbr: "NAN", labelCenter: [78.42, 15.44], hqCenter: [78.48, 15.48], bbox: [77.82, 14.94, 78.92, 15.96], aliases: ["dhone", "banaganapalle", "allagadda", "srisailam"], wrisDistricts: ["Nandyal", "Kurnool"] },
  { id: "IN-AP.sri-potti-sriramulu-nellore", name: "Sri Potti Sriramulu Nellore", shortLabel: "SPSR Nellore", hq: "Nellore", abbr: "NEL", labelCenter: [79.82, 14.52], hqCenter: [79.99, 14.44], bbox: [79.32, 14.02, 80.22, 15.04], aliases: ["nellore", "spsr nellore", "kavali", "atmakur"], wrisDistricts: ["Sri Potti Sriramulu Nellore", "Nellore", "SPSR Nellore"] },
  { id: "IN-AP.ntr", name: "NTR", shortLabel: "NTR (Vijayawada)", hq: "Vijayawada", abbr: "NTR", labelCenter: [80.44, 16.72], hqCenter: [80.65, 16.51], bbox: [80.02, 16.46, 80.78, 17.12], aliases: ["vijayawada", "nandigama", "jaggayyapeta", "mylavaram", "tiruvuru"], wrisDistricts: ["NTR", "Krishna"] },
  { id: "IN-AP.palnadu", name: "Palnadu", shortLabel: "Palnadu", hq: "Narasaraopeta", abbr: "PAL", labelCenter: [79.86, 16.32], hqCenter: [80.05, 16.24], bbox: [79.24, 15.96, 80.32, 16.74], aliases: ["narasaraopeta", "macherla", "sattenapalli", "chilakaluripet", "gurazala"], wrisDistricts: ["Palnadu", "Guntur"] },
  { id: "IN-AP.parvathipuram-manyam", name: "Parvathipuram Manyam", shortLabel: "Manyam", hq: "Parvathipuram", abbr: "PAR", labelCenter: [83.56, 18.68], hqCenter: [83.43, 18.78], bbox: [83.12, 18.42, 83.96, 19.04], aliases: ["parvathipuram", "palakonda", "salur"], wrisDistricts: ["Parvathipuram Manyam", "Vizianagaram", "Srikakulam"] },
  { id: "IN-AP.polavaram", name: "Polavaram", shortLabel: "Polavaram", hq: "Rampachodavaram", abbr: "POL", labelCenter: [81.62, 17.44], hqCenter: [81.78, 17.44], bbox: [81.08, 17.12, 82.06, 17.88], aliases: ["rampachodavaram", "chinturu"], wrisDistricts: ["Polavaram", "Alluri Sitharama Raju", "East Godavari"] },
  { id: "IN-AP.prakasam", name: "Prakasam", shortLabel: "Prakasam", hq: "Ongole", abbr: "PRA", labelCenter: [79.88, 15.44], hqCenter: [80.05, 15.51], bbox: [79.48, 14.96, 80.22, 15.92], aliases: ["ongole", "kandukur", "darsi"], wrisDistricts: ["Prakasam"] },
  { id: "IN-AP.srikakulam", name: "Srikakulam", shortLabel: "Srikakulam", hq: "Srikakulam", abbr: "SRI", labelCenter: [84.02, 18.44], hqCenter: [83.90, 18.30], bbox: [83.62, 18.12, 84.78, 19.12], aliases: ["amadalavalasa", "narasannapeta", "tekkali", "ichchapuram"], wrisDistricts: ["Srikakulam"] },
  { id: "IN-AP.sri-sathya-sai", name: "Sri Sathya Sai", shortLabel: "Sri Sathya Sai", hq: "Puttaparthi", abbr: "SSS", labelCenter: [77.78, 14.12], hqCenter: [77.81, 14.17], bbox: [77.12, 13.68, 78.34, 14.52], aliases: ["puttaparthi", "hindupur", "dharmavaram", "kadiri", "penukonda"], wrisDistricts: ["Sri Sathya Sai", "Anantapur", "Ananthapuramu"] },
  { id: "IN-AP.tirupati", name: "Tirupati", shortLabel: "Tirupati", hq: "Tirupati", abbr: "TIR", labelCenter: [79.64, 13.78], hqCenter: [79.42, 13.63], bbox: [79.16, 13.38, 80.18, 14.22], aliases: ["gudur", "sullurpeta", "srikalahasti", "venkatagiri"], wrisDistricts: ["Tirupati", "Chittoor", "Nellore", "Sri Potti Sriramulu Nellore"] },
  { id: "IN-AP.visakhapatnam", name: "Visakhapatnam", shortLabel: "Visakhapatnam", hq: "Visakhapatnam", abbr: "VSP", labelCenter: [83.24, 17.74], hqCenter: [83.22, 17.69], bbox: [83.06, 17.58, 83.46, 17.92], aliases: ["vizag", "bheemunipatnam", "gajuwaka"], wrisDistricts: ["Visakhapatnam", "Visakhapatanam"] },
  { id: "IN-AP.vizianagaram", name: "Vizianagaram", shortLabel: "Vizianagaram", hq: "Vizianagaram", abbr: "VIZ", labelCenter: [83.42, 18.18], hqCenter: [83.40, 18.11], bbox: [83.08, 17.88, 83.74, 18.48], aliases: ["bobbili", "cheepurupalli", "srungavarapukota"], wrisDistricts: ["Vizianagaram", "Vijayanagaram"] },
  { id: "IN-AP.west-godavari", name: "West Godavari", shortLabel: "West Godavari", hq: "Bhimavaram", abbr: "WES", labelCenter: [81.56, 16.64], hqCenter: [81.52, 16.54], bbox: [81.28, 16.32, 81.82, 16.92], aliases: ["bhimavaram", "tadepalligudem", "tanuku", "narasapuram", "palakollu"], wrisDistricts: ["West Godavari"] },
  { id: "IN-AP.ysr-kadapa", name: "YSR Kadapa", shortLabel: "YSR Kadapa", hq: "Kadapa", abbr: "CUD", labelCenter: [78.68, 14.62], hqCenter: [78.82, 14.47], bbox: [78.12, 14.18, 79.32, 15.08], aliases: ["kadapa", "cuddapah", "proddatur", "jammalamadugu", "pulivendula"], wrisDistricts: ["YSR Kadapa", "Y.S.R.", "Kadapa", "Cuddapah"] },
];

export const REGIONAL_LABELS: RegionalLabelFeature[] = [
  { id: "st-ap", name: "ANDHRA PRADESH", sublabel: "Pilot Coverage State", kind: "state", minZoom: 4, maxZoom: 8.6, coordinates: [79.82, 15.91] },
  { id: "st-ts", name: "TELANGANA", kind: "state", minZoom: 4, maxZoom: 8.6, coordinates: [79.01, 17.85] },
  { id: "st-ka", name: "KARNATAKA", kind: "state", minZoom: 4, maxZoom: 8.6, coordinates: [76.42, 14.85] },
  { id: "st-tn", name: "TAMIL NADU", kind: "state", minZoom: 4, maxZoom: 8.6, coordinates: [78.65, 11.45] },
  { id: "st-od", name: "ODISHA", kind: "state", minZoom: 4, maxZoom: 8.6, coordinates: [84.42, 20.15] },
  { id: "riv-krishna", name: "Krishna River", kind: "river", minZoom: 7.5, maxZoom: 13.5, coordinates: [80.35, 16.55] },
  { id: "riv-krishna-delta", name: "Krishna Delta", kind: "river", minZoom: 8.5, maxZoom: 13.5, coordinates: [80.78, 16.22] },
  { id: "riv-godavari", name: "Godavari River", kind: "river", minZoom: 7.5, maxZoom: 13.5, coordinates: [81.72, 16.95] },
  { id: "riv-tungabhadra", name: "Tungabhadra River", kind: "river", minZoom: 7.5, maxZoom: 13.5, coordinates: [77.85, 15.86] },
  { id: "riv-pennar", name: "Pennar River", kind: "river", minZoom: 7.5, maxZoom: 13.5, coordinates: [79.55, 14.52] },
  { id: "can-nsrc", name: "Nagarjuna Sagar Right Canal", kind: "canal", minZoom: 9.5, maxZoom: 14, coordinates: [80.14, 16.28] },
  { id: "can-eluru", name: "Eluru Irrigation Canal", kind: "canal", minZoom: 10.5, maxZoom: 15, coordinates: [80.82, 16.62] },
  { id: "can-kwc", name: "Krishna Western Main Canal", kind: "canal", minZoom: 10.5, maxZoom: 15, coordinates: [80.60, 16.43] },
  { id: "res-prakasam", name: "Prakasam Barrage", kind: "reservoir", minZoom: 10, maxZoom: 15.5, coordinates: [80.605, 16.506] },
  { id: "res-dowleswaram", name: "Dowleswaram Barrage", kind: "reservoir", minZoom: 9.5, maxZoom: 14.5, coordinates: [81.778, 16.935] },
  { id: "res-nagarjuna", name: "Nagarjuna Sagar Reservoir", kind: "reservoir", minZoom: 7.5, maxZoom: 13, coordinates: [79.31, 16.57] },
  { id: "res-srisailam", name: "Srisailam Reservoir", kind: "reservoir", minZoom: 7.5, maxZoom: 13, coordinates: [78.89, 16.09] },
];

export function matchApDistrict(queryOrName: string): ApDistrictSpec | null {
  const q = queryOrName.replace(/\s+district$/i, "").trim().toLowerCase();
  if (!q) return null;
  return (
    AP_DISTRICTS.find(
      (d) =>
        d.name.toLowerCase() === q ||
        d.shortLabel.toLowerCase() === q ||
        d.hq.toLowerCase() === q ||
        d.aliases.some((a) => a === q || q.includes(a))
    ) ??
    AP_DISTRICTS.find((d) => d.name.toLowerCase().includes(q) || q.includes(d.name.toLowerCase())) ??
    null
  );
}

export function findDistrictByPoint(lon: number, lat: number): ApDistrictSpec | null {
  const name = districtNameAt(lon, lat);
  return name ? AP_DISTRICTS.find((d) => d.name === name) ?? null : null;
}
