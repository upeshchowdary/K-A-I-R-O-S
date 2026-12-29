import turfArea from "@turf/area";
import turfBbox from "@turf/bbox";
import turfCentroid from "@turf/centroid";
import turfDistance from "@turf/distance";
import turfKinks from "@turf/kinks";
import turfLength from "@turf/length";
import type { GeoRing } from "./types";

const SQM_PER_ACRE = 4046.8564224;
const SQM_PER_HECTARE = 10000;

/**
 * Square metres on the earth's true shape (WGS84), the way the farm book's PostGIS and a surveyor's GPS count them.
 * turf measures on a round ball, which gives 0.35% too much in Andhra Pradesh: a third of a cent on every acre.
 */
export function landArea(closedRing: number[][]): number {
  const lat = closedRing.reduce((a, p) => a + p[1]!, 0) / Math.max(1, closedRing.length);
  const e2 = 0.00669437999014, w = 1 - e2 * Math.sin((lat * Math.PI) / 180) ** 2;
  return (turfArea({ type: "Polygon", coordinates: [closedRing] }) * (6378137 ** 2 * (1 - e2))) / (w * w) / 6371008.8 ** 2;
}

export interface PolygonValidation {
  valid: boolean;
  reason?: string;
  closedRing: GeoRing;
  areaSqm: number;
  areaHectares: number;
  areaAcres: number;
  perimeterM: number;
  centroid: [number, number];
  bbox: [number, number, number, number];
}

export function closeRing(coords: [number, number][]): GeoRing {
  if (coords.length === 0) return [];
  const cleaned: [number, number][] = [];
  for (const pt of coords) {
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
    if (pt[0] < -180 || pt[0] > 180 || pt[1] < -90 || pt[1] > 90) continue;
    const prev = cleaned.at(-1);
    if (!prev || Math.abs(prev[0] - pt[0]) > 1e-9 || Math.abs(prev[1] - pt[1]) > 1e-9) {
      cleaned.push([Number(pt[0].toFixed(7)), Number(pt[1].toFixed(7))]);
    }
  }
  if (cleaned.length >= 2) {
    const first = cleaned[0]!;
    const last = cleaned.at(-1)!;
    if (Math.abs(first[0] - last[0]) > 1e-9 || Math.abs(first[1] - last[1]) > 1e-9) {
      cleaned.push([first[0], first[1]]);
    }
  }
  return cleaned;
}

export function validateFieldPolygon(rawCoords: [number, number][]): PolygonValidation {
  const closedRing = closeRing(rawCoords);
  const empty: PolygonValidation = {
    valid: false,
    reason: "Draw at least 3 distinct boundary corners.",
    closedRing,
    areaSqm: 0,
    areaHectares: 0,
    areaAcres: 0,
    perimeterM: 0,
    centroid: [0, 0],
    bbox: [0, 0, 0, 0],
  };

  if (closedRing.length < 4) {
    return empty;
  }

  const poly = {
    type: "Feature" as const,
    properties: {},
    geometry: {
      type: "Polygon" as const,
      coordinates: [closedRing],
    },
  };

  const kinks = turfKinks(poly);
  if (kinks.features.length > 0) {
    return {
      ...empty,
      reason: "Field boundary edges cross each other (self-intersection). Drag vertices to fix the shape.",
    };
  }

  const areaSqm = landArea(closedRing);
  if (!Number.isFinite(areaSqm) || areaSqm < 25) {
    return {
      ...empty,
      reason: "Field polygon area must be at least 25 m².",
    };
  }
  if (areaSqm > 50_000_000) {
    return {
      ...empty,
      reason: "Single field boundary exceeds 5,000 hectares limit. Draw a smaller parcel.",
    };
  }

  const line = {
    type: "Feature" as const,
    properties: {},
    geometry: {
      type: "LineString" as const,
      coordinates: closedRing,
    },
  };

  const perimeterM = turfLength(line, { units: "meters" });
  const centerPt = turfCentroid(poly).geometry.coordinates;
  const bb = turfBbox(poly);

  return {
    valid: true,
    closedRing,
    areaSqm: Math.round(areaSqm * 100) / 100,
    areaHectares: Math.round((areaSqm / SQM_PER_HECTARE) * 10000) / 10000,
    areaAcres: Math.round((areaSqm / SQM_PER_ACRE) * 10000) / 10000,
    perimeterM: Math.round(perimeterM * 100) / 100,
    centroid: [Number(centerPt[0]!.toFixed(6)), Number(centerPt[1]!.toFixed(6))],
    bbox: [Number(bb[0].toFixed(6)), Number(bb[1].toFixed(6)), Number(bb[2].toFixed(6)), Number(bb[3].toFixed(6))],
  };
}

export function measureDistanceMeters(points: [number, number][]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += turfDistance(points[i - 1]!, points[i]!, { units: "meters" });
  }
  return Math.round(total * 100) / 100;
}

export function haversineKm(a: [number, number], b: [number, number]): number {
  return Math.round(turfDistance(a, b, { units: "kilometers" }) * 100) / 100;
}

export function padBbox(bbox: [number, number, number, number], padDeg = 0.01): [number, number, number, number] {
  return [
    Math.max(-180, Number((bbox[0] - padDeg).toFixed(5))),
    Math.max(-85, Number((bbox[1] - padDeg).toFixed(5))),
    Math.min(180, Number((bbox[2] + padDeg).toFixed(5))),
    Math.min(85, Number((bbox[3] + padDeg).toFixed(5))),
  ];
}

export function bboxWidthDeg(bbox: [number, number, number, number]): number {
  return Math.max(Math.abs(bbox[2] - bbox[0]), Math.abs(bbox[3] - bbox[1]));
}
