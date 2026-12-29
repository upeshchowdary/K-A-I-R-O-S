import { describe, expect, it } from "vitest";
import { GATE, greenShare, isPhoto, judge, laplacianVariance, mean, toGrey } from "@/lib/eye/quality";
import { gradeLabel, nutrientKg } from "@/lib/eye/fert";
import { routeDemo } from "@/lib/data/eye";
import { EYE_SAMPLES, LEAF_SAMPLES, PESTICIDE_SAMPLE } from "@/lib/demo/eye";

const W = 64, H = 64;
function rgba(fn: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const a = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [r, g, b] = fn(x, y); const i = (y * W + x) * 4; a[i] = r; a[i + 1] = g; a[i + 2] = b; a[i + 3] = 255; }
  return a;
}

describe("Eye quality gate", () => {
  it("a sharp, well-lit photo passes", () => {
    const px = rgba((x, y) => ((x >> 2) + (y >> 2)) % 2 ? [200, 200, 200] : [60, 60, 60]); // checkerboard: lots of edges
    const g = toGrey(px, W, H);
    const q = judge(laplacianVariance(g, W, H), mean(g), 1600, 1200);
    expect(q.ok).toBe(true);
    expect(q.issues).toEqual([]);
  });
  it("a flat (out of focus) photo is blurry", () => {
    const g = toGrey(rgba(() => [120, 140, 110]), W, H);
    expect(judge(laplacianVariance(g, W, H), mean(g), 1600, 1200).issues).toEqual(["blurry"]);
  });
  it("a dark photo says dark, not blurry: the farmer fixes the light first", () => {
    const g = toGrey(rgba(() => [10, 12, 10]), W, H);
    expect(judge(laplacianVariance(g, W, H), mean(g), 1600, 1200).issues).toEqual(["dark"]);
  });
  it("a burnt-out photo is too bright, and a thumbnail is too small", () => {
    expect(judge(500, 250, 1600, 1200).issues).toEqual(["bright"]);
    expect(judge(500, 120, GATE.minSide - 1, 900).issues).toEqual(["small"]);
  });
});

describe("Eye demo router", () => {
  it("green photos are leaves; others make the farmer choose", () => {
    const leaf = rgba(() => [40, 140, 50]);
    const pack = rgba(() => [210, 40, 30]);
    expect(greenShare(leaf)).toBeGreaterThan(0.9);
    expect(greenShare(pack)).toBe(0);
    expect(routeDemo(greenShare(leaf))).toMatchObject({ guess: "leaf", ask: false });
    expect(routeDemo(greenShare(pack)).ask).toBe(true);
    expect(routeDemo(0.15)).toMatchObject({ guess: "other", ask: true });
  });
});

describe("Eye fertilizer arithmetic", () => {
  it("nutrient in the bag is percent of the bag mass", () => {
    expect(nutrientKg(46, 45)).toBe(20.7); // urea 45 kg
    expect(nutrientKg(18, 50)).toBe(9);    // DAP N
    expect(nutrientKg(46, 50)).toBe(23);   // DAP P2O5
  });
  it("prints the grade the way it is written on the bag", () => {
    expect(gradeLabel([{ key: "N", pct: 18 }, { key: "P2O5", pct: 46 }])).toBe("18-46-0");
    expect(gradeLabel([{ key: "N", pct: 20 }, { key: "P2O5", pct: 20 }, { key: "S", pct: 13 }])).toBe("20-20-0-13S");
  });
});

describe("Eye samples never give a dose", () => {
  it("no step or note carries a quantity per area or per litre", () => {
    const text = JSON.stringify([LEAF_SAMPLES, PESTICIDE_SAMPLE]);
    expect(text).not.toMatch(/\b\d+(\.\d+)?\s*(ml|g|kg|l)\s*(\/|per)\s*(acre|ha|hectare|litre|liter|l)\b/i);
  });
  it("every sample resolves", () => {
    expect(EYE_SAMPLES.length).toBeGreaterThan(5);
    for (const s of EYE_SAMPLES.filter((x) => x.kind === "leaf")) expect(LEAF_SAMPLES[s.id]).toBeDefined();
  });
});

it("a file is a photo by its first bytes, not by its name", () => {
  const of = (...x: number[]) => new Uint8Array([...x, ...new Array(12).fill(0)]), text = (s: string) => new TextEncoder().encode(s);
  expect(isPhoto(of(0xff, 0xd8, 0xff, 0xe0))).toBe(true); expect(isPhoto(of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe(true); expect(isPhoto(text("RIFF1234WEBPVP8 "))).toBe(true);
  for (const x of ["<html><script>", "%PDF-1.7 and more", "RIFF1234WAVEfmt ", ""]) expect(isPhoto(text(x))).toBe(false);
});
