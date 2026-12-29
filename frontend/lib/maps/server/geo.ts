import { AP_DISTRICTS, matchApDistrict } from "../apRegistry";
import { districtNameAt } from "../district";
import { townsLike } from "../towns";
import type { SearchPlaceResult } from "../types";
import { cached } from "./cache";

export { AP_DISTRICTS };

export function isInsideAndhraPradesh(lon: number, lat: number): boolean {
  return lat >= 12.55 && lat <= 19.2 && lon >= 76.7 && lon <= 84.9;
}

/** "16.5062, 80.648", and as other maps write it: "16.5062° N, 80.648° E". */
const COORD_RE = /^\s*(-?\d+(?:\.\d+)?)\s*°?\s*N?\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*°?\s*E?\s*$/i;

export async function searchLocations(query: string): Promise<SearchPlaceResult[]> {
  const q = query.trim();
  if (!q) return [];

  const coordMatch = COORD_RE.exec(q);
  if (coordMatch) {
    const a = Number(coordMatch[1]);
    const b = Number(coordMatch[2]);
    // Standard input is "lat, lon" for India; swap cleanly if first looks like India lon (> 65) and second is lat
    const looksLonLat = Math.abs(a) > 65 && Math.abs(b) <= 65;
    const lat = looksLonLat ? b : a;
    const lon = looksLonLat ? a : b;
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return [
        {
          id: `coord:${lat.toFixed(5)},${lon.toFixed(5)}`,
          kind: "coordinates",
          label: `${lat.toFixed(5)}°, ${lon.toFixed(5)}°`,
          subtitle: districtNameAt(lon, lat) ? `${districtNameAt(lon, lat)} district, Andhra Pradesh` : "Outside Andhra Pradesh",
          center: [lon, lat],
          bbox: [lon - 0.02, lat - 0.02, lon + 0.02, lat + 0.02],
          geojson: { type: "Point", coordinates: [lon, lat] },
          source: "Direct Coordinate Parse",
          inAgriculturalCoverage: isInsideAndhraPradesh(lon, lat),
        },
      ];
    }
  }

  return cached(`search:${q.toLowerCase()}`, 10 * 60_000, async () => {
    const out: SearchPlaceResult[] = [];
    const ql = q.toLowerCase();

    // Quick local match for AP 28 districts so districts/HQs work reliably with verified tight bounding boxes
    const directAlias = matchApDistrict(ql);
    const matchedDistricts = AP_DISTRICTS.filter(
      (d) =>
        d.id === directAlias?.id ||
        d.name.toLowerCase().includes(ql) ||
        d.hq.toLowerCase().includes(ql) ||
        d.aliases.some((a) => a.includes(ql))
    ).slice(0, 4);

    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", q);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("polygon_geojson", "1");
    url.searchParams.set("polygon_threshold", "0.005");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("limit", "8");
    url.searchParams.set("countrycodes", "in");
    // a preferred area, not a limit: Andhra Pradesh ranks first, the rest of India still matches
    url.searchParams.set("viewbox", "76.7,19.95,84.8,12.6");

    try {
      const res = await fetch(url.toString(), {
        headers: {
          "User-Agent": "FarmMargin/1.0 (https://farmmargin.local)",
          "Accept-Language": "en",
        },
        signal: AbortSignal.timeout(9000),
      });
      if (res.ok) {
        const items = (await res.json()) as {
          place_id: number;
          display_name: string;
          lat: string;
          lon: string;
          boundingbox?: [string, string, string, string];
          addresstype?: string;
          type?: string;
          geojson?: { type: "Polygon" | "MultiPolygon" | "Point" | "LineString"; coordinates: unknown };
        }[];

        for (const item of items) {
          const lat = Number(item.lat);
          const lon = Number(item.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          const bb = item.boundingbox
            ? ([
                Number(item.boundingbox[2]),
                Number(item.boundingbox[0]),
                Number(item.boundingbox[3]),
                Number(item.boundingbox[1]),
              ] as [number, number, number, number])
            : undefined;
          const kind =
            item.addresstype === "state"
              ? "state"
              : item.addresstype === "county" || item.addresstype === "state_district"
              ? "district"
              : "place";
          const inCov = isInsideAndhraPradesh(lon, lat);
          out.push({
            id: `osm:${item.place_id}`,
            kind,
            label: item.display_name.split(",").slice(0, 2).join(", ").trim(),
            subtitle: item.display_name,
            center: [lon, lat],
            bbox: bb,
            geojson: item.geojson ?? null,
            source: "OpenStreetMap Nominatim (ODbL)",
            inAgriculturalCoverage: inCov,
          });
        }
      }
    } catch {
      // Fall through to verified reference districts below.
    }

    for (const dist of matchedDistricts) {
      if (!out.some((o) => o.label.toLowerCase().includes(dist.name.toLowerCase()))) {
        out.push({
          id: dist.id,
          kind: "district",
          label: `${dist.name} District, Andhra Pradesh`,
          subtitle: `HQ: ${dist.hq} · Verified Andhra Pradesh 28-district registry`,
          center: dist.labelCenter,
          bbox: dist.bbox,
          geojson: null,
          source: "FarmMargin AP District Registry",
          inAgriculturalCoverage: true,
        });
      }
    }

    return [...out.filter((r) => r.inAgriculturalCoverage), ...out.filter((r) => !r.inAgriculturalCoverage)];
  });
}

export async function reverseDistrictLookup(lon: number, lat: number): Promise<{ state: string; district: string; label: string } | null> {
  return cached(`rev:${lon.toFixed(2)},${lat.toFixed(2)}`, 30 * 60_000, async () => {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=10&addressdetails=1`;
      const res = await fetch(url, {
        headers: { "User-Agent": "FarmMargin/1.0 (https://farmmargin.local)", "Accept-Language": "en" },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        display_name?: string;
        address?: {
          state?: string;
          state_district?: string;
          county?: string;
          city?: string;
          town?: string;
          village?: string;
        };
      };
      const rawDistrict = data.address?.state_district || data.address?.county || "";
      const cleanDistrict = rawDistrict.replace(/\s+district$/i, "").trim();
      return {
        state: data.address?.state ?? "",
        district: cleanDistrict,
        label: data.display_name ?? `${lat.toFixed(3)}, ${lon.toFixed(3)}`,
      };
    } catch {
      return null;
    }
  });
}

const OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

export async function fetchOverpassFeatures(
  bbox: [number, number, number, number],
  kind: "water" | "farmland"
): Promise<{
  type: "FeatureCollection";
  features: unknown[];
  source: string;
  licence: string;
  unavailableReason?: string;
}> {
  const span = Math.max(Math.abs(bbox[2] - bbox[0]), Math.abs(bbox[3] - bbox[1]));
  if (span > 0.35) {
    return {
      type: "FeatureCollection",
      features: [],
      source: "OpenStreetMap Overpass",
      licence: "ODbL 1.0",
      unavailableReason: "Zoom in (area <= 35 km wide) to load detailed vector canals, water bodies, or mapped farmland polygons.",
    };
  }

  const key = `overpass:${kind}:${bbox.map((v) => v.toFixed(3)).join(",")}`;
  return cached(key, 15 * 60_000, async () => {
    const [w, s, e, n] = bbox;
    const ql =
      kind === "water"
        ? `[out:json][timeout:12];(way["waterway"~"river|canal|drain|stream"](${s},${w},${n},${e});way["natural"="water"](${s},${w},${n},${e});way["landuse"="reservoir"](${s},${w},${n},${e}););out geom 250;`
        : `[out:json][timeout:12];(way["landuse"~"farmland|orchard|vineyard|plant_nursery|meadow"](${s},${w},${n},${e}););out geom 300;`;

    for (const mirror of OVERPASS_MIRRORS) {
      try {
        const res = await fetch(mirror, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": "FarmMargin/1.0",
          },
          body: new URLSearchParams({ data: ql }).toString(),
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          elements?: {
            id: number;
            tags?: Record<string, string>;
            geometry?: { lon: number; lat: number }[];
          }[];
        };
        const features = (json.elements ?? [])
          .filter((el) => Array.isArray(el.geometry) && el.geometry.length >= 2)
          .map((el) => {
            const coords = el.geometry!.map((g) => [g.lon, g.lat]);
            const first = coords[0]!;
            const last = coords.at(-1)!;
            const isClosed =
              coords.length >= 4 && Math.abs(first[0]! - last[0]!) < 1e-6 && Math.abs(first[1]! - last[1]!) < 1e-6;
            const isAreaTag =
              kind === "farmland" ||
              el.tags?.natural === "water" ||
              el.tags?.landuse === "reservoir";
            const asPolygon = isClosed && isAreaTag;
            return {
              type: "Feature",
              id: el.id,
              properties: {
                id: el.id,
                name: el.tags?.name ?? el.tags?.waterway ?? el.tags?.landuse ?? kind,
                category: el.tags?.waterway ?? el.tags?.natural ?? el.tags?.landuse ?? kind,
                crop: el.tags?.crop ?? null,
                provenance: kind === "farmland" ? "OSM Public Mapped Agricultural Landuse" : "OSM Waterways & Surface Water",
              },
              geometry: asPolygon
                ? { type: "Polygon", coordinates: [coords] }
                : { type: "LineString", coordinates: coords },
            };
          });
        return {
          type: "FeatureCollection",
          features,
          source: "OpenStreetMap Overpass API",
          licence: "© OpenStreetMap contributors (ODbL 1.0)",
        };
      } catch {
        // Try next mirror.
      }
    }

    return {
      type: "FeatureCollection",
      features: [],
      source: "OpenStreetMap Overpass API",
      licence: "ODbL 1.0",
      unavailableReason: "Overpass vector query timed out; try zooming closer or retrying in a moment.",
    };
  });
}

export async function fetchIndiaStateBoundaries(): Promise<{
  type: "FeatureCollection";
  features: unknown[];
  source: string;
  licence: string;
}> {
  return cached("geoboundaries:ind:adm1", 24 * 3600_000, async () => {
    try {
      const metaRes = await fetch("https://www.geoboundaries.org/api/current/gbOpen/IND/ADM1/", {
        signal: AbortSignal.timeout(10_000),
      });
      if (!metaRes.ok) throw new Error(`HTTP ${metaRes.status}`);
      const meta = (await metaRes.json()) as { simplifiedGeometryGeoJSON?: string };
      if (!meta.simplifiedGeometryGeoJSON) throw new Error("No simplified GeoJSON link");
      const gjRes = await fetch(meta.simplifiedGeometryGeoJSON, { signal: AbortSignal.timeout(15_000) });
      if (!gjRes.ok) throw new Error(`HTTP ${gjRes.status}`);
      const gj = (await gjRes.json()) as { features?: unknown[] };
      return {
        type: "FeatureCollection" as const,
        features: gj.features ?? [],
        source: "geoBoundaries IND ADM1",
        licence: "CC BY 4.0",
      };
    } catch {
      return {
        type: "FeatureCollection" as const,
        features: [],
        source: "geoBoundaries IND ADM1",
        licence: "CC BY 4.0",
      };
    }
  });
}

export async function fetchIndiaDistrictBoundaries(): Promise<{
  type: "FeatureCollection";
  features: unknown[];
  source: string;
  licence: string;
}> {
  return cached("geoboundaries:ind:adm2", 24 * 3600_000, async () => {
    try {
      const metaRes = await fetch("https://www.geoboundaries.org/api/current/gbOpen/IND/ADM2/", {
        signal: AbortSignal.timeout(10_000),
      });
      if (!metaRes.ok) throw new Error(`HTTP ${metaRes.status}`);
      const meta = (await metaRes.json()) as { simplifiedGeometryGeoJSON?: string };
      if (!meta.simplifiedGeometryGeoJSON) throw new Error("No simplified GeoJSON link");
      const gjRes = await fetch(meta.simplifiedGeometryGeoJSON, { signal: AbortSignal.timeout(20_000) });
      if (!gjRes.ok) throw new Error(`HTTP ${gjRes.status}`);
      const gj = (await gjRes.json()) as { features?: unknown[] };
      return {
        type: "FeatureCollection" as const,
        features: gj.features ?? [],
        source: "geoBoundaries IND ADM2 (Districts)",
        licence: "CC BY 4.0",
      };
    } catch {
      return {
        type: "FeatureCollection" as const,
        features: [],
        source: "geoBoundaries IND ADM2",
        licence: "CC BY 4.0",
      };
    }
  });
}

/**
 * Suggestions while the user types, from Photon (komoot; OpenStreetMap data, ODbL). Nominatim's usage policy
 * forbids search-as-you-type, Photon is built for it. Ranked toward the point the map is looking at, India only,
 * Andhra Pradesh first. The full Nominatim search (with outlines) still runs when the user presses Enter.
 */
export async function suggestLocations(query: string, near: [number, number] | null): Promise<SearchPlaceResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  if (COORD_RE.exec(q)) return searchLocations(q);
  const towns = townsLike(q);
  const key = `suggest:${q.toLowerCase()}:${near ? near.map((v) => v.toFixed(1)).join(",") : ""}`;
  return cached(key, 10 * 60_000, async () => {
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("q", q);
    url.searchParams.set("limit", "12");
    url.searchParams.set("lang", "en");
    if (near) {
      url.searchParams.set("lon", near[0].toFixed(3));
      url.searchParams.set("lat", near[1].toFixed(3));
    }
    const out: SearchPlaceResult[] = [];
    try {
      const res = await fetch(url.toString(), { headers: { "User-Agent": "FarmMargin/1.0 (https://farmmargin.local)" }, signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
      const body = (await res.json()) as {
        features?: {
          geometry?: { coordinates?: [number, number] };
          properties?: { osm_id?: number; osm_type?: string; name?: string; county?: string; district?: string; city?: string; state?: string; countrycode?: string; osm_key?: string; osm_value?: string; extent?: [number, number, number, number] };
        }[];
      };
      const seen = new Set<string>();
      for (const f of body.features ?? []) {
        const p = f.properties ?? {};
        const c = f.geometry?.coordinates;
        if (!p.name || !/\p{L}/u.test(p.name) || !c || p.countrycode !== "IN") continue;
        const where = [p.city && p.city !== p.name ? p.city : null, p.county ?? p.district, p.state].filter(Boolean).join(", ");
        const dedupe = `${p.name.toLowerCase()}|${where.toLowerCase()}`;
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);
        const [lon, lat] = c;
        const e = p.extent;
        out.push({
          id: `photon:${p.osm_type ?? ""}${p.osm_id ?? dedupe}`,
          kind: p.osm_key === "boundary" && p.osm_value === "administrative" ? "district" : "place",
          label: p.name,
          subtitle: where,
          center: [lon, lat],
          // Photon's extent is [west, north, east, south]
          bbox: e ? [Math.min(e[0], e[2]), Math.min(e[1], e[3]), Math.max(e[0], e[2]), Math.max(e[1], e[3])] : undefined,
          geojson: null,
          source: "Photon (komoot) · OpenStreetMap (ODbL)",
          inAgriculturalCoverage: isInsideAndhraPradesh(lon, lat) && (districtNameAt(lon, lat) !== null || /andhra/i.test(p.state ?? "")),
        });
      }
    } catch (e) {
      // silence is not "no such place": the page says that search did not answer, and nothing is kept
      if (!towns.length) throw e;
    }
    // a place called just that, then the rest; Andhra Pradesh first in both, keeping Photon's own order inside each group
    const named = (r: SearchPlaceResult) => r.label.toLowerCase() === q.toLowerCase(), rank = (r: SearchPlaceResult) => (named(r) ? 0 : 2) + (r.inAgriculturalCoverage ? 0 : 1);
    const sorted = [...out].sort((a, b) => rank(a) - rank(b));
    // the district towns are known here: a slip in the spelling finds them, and so does a day without the search service
    const exact = sorted.filter(named), known = towns.filter((x) => !exact.some((r) => r.label === x.label));
    return [...exact, ...known, ...sorted.filter((r) => !named(r) && !known.some((x) => x.label === r.label))].slice(0, 7);
  });
}
