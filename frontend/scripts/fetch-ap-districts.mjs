// One-off: current Andhra Pradesh district outlines from OpenStreetMap (ODbL), one Nominatim lookup.
// Relation ids are the OSM admin_level=5 relations inside IN-AP. Usage: node scripts/fetch-ap-districts.mjs
import { writeFileSync } from "node:fs";

const IDS = {
  "Srikakulam": 2022096, "Vizianagaram": 2022097, "Visakhapatnam": 2022111, "East Godavari": 2022126, "West Godavari": 2022127,
  "Krishna": 2022135, "Guntur": 2022220, "Kurnool": 2022277, "Prakasam": 2022278, "YSR Kadapa": 2022290,
  "Sri Potti Sriramulu Nellore": 2022291, "Ananthapuramu": 2022303, "Chittoor": 2022304, "Tirupati": 13997802, "Annamayya": 13997864,
  "Sri Sathya Sai": 13997968, "Bapatla": 13998258, "Parvathipuram Manyam": 13998425, "Eluru": 13999189, "Alluri Sitharama Raju": 13999461,
  "Dr. B. R. Ambedkar Konaseema": 13999603, "Kakinada": 13999862, "Anakapalli": 13999884, "Nandyal": 14000280, "NTR": 14000341,
  "Palnadu": 14000417, "Polavaram": 20181344, "Markapuram": 20182419,
};
const round = (c) => (typeof c[0] === "number" ? [Math.round(c[0] * 1e4) / 1e4, Math.round(c[1] * 1e4) / 1e4] : c.map(round));
const url = `https://nominatim.openstreetmap.org/lookup?format=jsonv2&polygon_geojson=1&polygon_threshold=0.0012&osm_ids=${Object.values(IDS).map((i) => `R${i}`).join(",")}`;
// eslint-disable-next-line no-restricted-globals -- one-off Node data script, not app code
const res = await fetch(url, { headers: { "User-Agent": "KairosMaps/1.0", "Accept-Language": "en" } });
if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
const hits = await res.json();
const features = Object.entries(IDS).flatMap(([name, id]) => {
  const hit = hits.find((h) => h.osm_id === id && /Polygon/.test(h.geojson?.type));
  return hit ? [{ type: "Feature", properties: { name, osmId: id }, geometry: { type: hit.geojson.type, coordinates: round(hit.geojson.coordinates) } }] : [];
});
if (features.length !== Object.keys(IDS).length) throw new Error(`Only ${features.length} of ${Object.keys(IDS).length} districts returned`);
writeFileSync(new URL("../lib/maps/ap-districts.json", import.meta.url), JSON.stringify({ type: "FeatureCollection", source: "© OpenStreetMap contributors (ODbL)", fetched: new Date().toISOString().slice(0, 10), features }));
console.log("wrote", features.length);
