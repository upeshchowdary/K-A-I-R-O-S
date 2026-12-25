import { describe, expect, it } from "vitest";
import { validateFieldPolygon, measureDistanceMeters, haversineKm, bboxWidthDeg } from "@/lib/maps/geometry";



describe("geospatial polygon validation and measurements", () => {
  it("computes accurate geodesic area and perimeter for a Guntur rice paddy parcel", () => {
    // ~1.0 acre parcel near Guntur/Vijayawada (~63m x 64m)
    const ring: [number, number][] = [
      [80.62, 16.49],
      [80.6206, 16.49],
      [80.6206, 16.4906],
      [80.62, 16.4906],
      [80.62, 16.49],
    ];
    const res = validateFieldPolygon(ring);
    expect(res.valid).toBe(true);
    expect(res.areaSqm).toBeGreaterThan(3500);
    expect(res.areaSqm).toBeLessThan(5000);
    expect(res.areaAcres).toBeCloseTo(res.areaSqm / 4046.8564224, 3);
    expect(res.areaHectares).toBeCloseTo(res.areaSqm / 10000, 4);
    expect(res.perimeterM).toBeGreaterThan(200);
    expect(res.centroid[0]).toBeCloseTo(80.6203, 3);
    expect(res.centroid[1]).toBeCloseTo(16.4903, 3);
  });

  it("rejects self-intersecting bowtie polygons cleanly", () => {
    const bowtie: [number, number][] = [
      [80.62, 16.49],
      [80.621, 16.491],
      [80.621, 16.49],
      [80.62, 16.491],
      [80.62, 16.49],
    ];
    const res = validateFieldPolygon(bowtie);
    expect(res.valid).toBe(false);
    expect(res.reason?.toLowerCase()).toContain("self-intersection");
  });

  it("rejects tiny polygons under 25 sq m and fewer than 3 corners", () => {
    expect(validateFieldPolygon([[80.6, 16.5], [80.61, 16.5]]).valid).toBe(false);
    expect(
      validateFieldPolygon([
        [80.6, 16.5],
        [80.60001, 16.5],
        [80.60001, 16.50001],
        [80.6, 16.50001],
      ]).valid
    ).toBe(false);
  });

  it("measures distances and bbox spans accurately", () => {
    const dist = measureDistanceMeters([
      [80.62, 16.49],
      [80.63, 16.49],
    ]);
    expect(dist).toBeGreaterThan(1000);
    expect(dist).toBeLessThan(1200);
    expect(haversineKm([80.62, 16.49], [80.63, 16.49])).toBeCloseTo(dist / 1000, 2);
    expect(bboxWidthDeg([80.52, 16.4, 80.72, 16.56])).toBeCloseTo(0.2, 5);
  });
});
