import { describe, expect, it } from "vitest";
import { analyzeScene, depthAt } from "@/components/depth-engine/analysis";
import { encodeLogU16 } from "@/components/depth-engine/math";
import { moveBudget, viewWindow, viewportToImage } from "@/components/depth-engine/view";
import { parseScene, pickColorTier } from "@/components/depth-engine/contract";
import { LensSim, SLIDE_R } from "@/components/depth-engine/lensSim";

/** a ground plane 1.6 m below the camera, sky above the horizon */
function groundScene(w = 160, h = 120, fovY = 50) {
  const near = 0.8, far = 4000, tanY = Math.tan((fovY * Math.PI) / 360);
  const bg = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ny = 1 - ((y + 0.5) / h) * 2; // +1 top
    const down = -ny * tanY;
    bg[y * w + x] = down > 1e-3 ? encodeLogU16(Math.min(1.6 / down, far), near, far) : 65535;
  }
  return analyzeScene({ w, h, bg, nearM: near, farM: far, fovYDeg: fovY, aspect: w / h, gridW: 80, splashCount: 200, seed: 1 });
}

describe("scene analysis", () => {
  const a = groundScene();
  it("finds sky and ground statistics", () => {
    expect(a.skyFrac).toBeGreaterThan(0.4); expect(a.skyFrac).toBeLessThan(0.6);
    expect(a.z5).toBeLessThan(a.zMed);
  });
  it("puts splash sites on the up-facing ground within range", () => {
    expect(a.splash.count).toBe(200);
    for (let i = 0; i < a.splash.count; i++) {
      expect(a.splash.nrm[i * 3 + 1]!).toBeGreaterThan(0.9);       // normal points up
      expect(a.splash.pos[i * 3 + 1]!).toBeCloseTo(-1.6, 0);        // on the plane
      expect(-a.splash.pos[i * 3 + 2]!).toBeLessThanOrEqual(28.5);  // within splash range
    }
  });
  it("is deterministic for a seed", () => { expect(Array.from(groundScene().splash.pos)).toEqual(Array.from(a.splash.pos)); });
  it("depthAt reads metric depth (sky = Infinity)", () => {
    expect(depthAt(a.grid, 0.5, 0.1)).toBe(Infinity);
    const z = depthAt(a.grid, 0.5, 0.9), tanY = Math.tan((50 * Math.PI) / 360);
    expect(z).toBeCloseTo(1.6 / (0.8 * tanY), 0);
  });
  it("places the title at a finite depth", () => { expect(Number.isFinite(a.title.z)).toBe(true); expect(a.title.z).toBeGreaterThan(0.8); });
});

describe("view window", () => {
  it("covers the viewport inside the photo with overscan, keeping perspective (off-axis crop)", () => {
    const w = viewWindow(4 / 3, 50, 16 / 9);
    expect(w.x).toBeGreaterThanOrEqual(0); expect(w.y).toBeGreaterThanOrEqual(0);
    expect(w.x + w.w).toBeLessThanOrEqual(w.fullW + 1e-6); expect(w.y + w.h).toBeLessThanOrEqual(w.fullH + 1e-6);
    expect(w.w / w.h).toBeCloseTo(16 / 9, 9);
    expect(w.tan.xMin).toBeCloseTo(-w.tan.xMax, 9);
  });
  it("portrait crops around the requested centre, clamped to the photo", () => {
    const w = viewWindow(3 / 2, 50, 390 / 844, 0.55);
    expect(viewportToImage(w, 0.5, 0.5).u).toBeCloseTo(0.55, 6);
    expect(viewportToImage(viewWindow(3 / 2, 50, 390 / 844, 0.99), 1, 0.5).u).toBeLessThanOrEqual(1);
  });
  it("move budget is ≤ 6 % of the median depth", () => {
    const b = moveBudget(40, 12);
    expect(b.dolly).toBeLessThanOrEqual(0.06 * 40); expect(b.lateral).toBeLessThanOrEqual(b.dolly + 1e-9); expect(b.look).toBeLessThanOrEqual(0.015 * 40);
  });
});

describe("contract", () => {
  const base = { contract: 1, shotId: "x", source: { file: "a", url: "u", author: "b", licence: "Pexels" }, width: 4000, height: 3000, fovYDeg: 48, depth: { encoding: "log-u16", nearM: 1, farM: 400 }, layers: [{ id: "bg", color: { "1600": "bg_1600.avif", "3840": "bg_3840.avif" }, depth: "bg_depth.png", normals: "bg_normals.webp" }], masks: "masks.webp", poster: "poster.avif" };
  it("accepts v1 and v1.1 sky plates", () => {
    expect(parseScene(base).focusHints).toEqual([]);
    expect(parseScene({ ...base, contract: 1.1, skyPlates: { storm: { color: { "1600": "s.avif" }, horizonV: 0.7 } } }).skyPlates?.storm?.horizonV).toBe(0.7);
  });
  it("refuses path traversal in file names", () => { expect(() => parseScene({ ...base, masks: "../x.webp" })).toThrow(); });
  it("picks the smallest sufficient colour tier", () => {
    expect(pickColorTier(base.layers[0]!.color, 1500)).toBe("bg_1600.avif");
    expect(pickColorTier(base.layers[0]!.color, 3000)).toBe("bg_3840.avif");
    expect(pickColorTier(base.layers[0]!.color, 9000)).toBe("bg_3840.avif");
  });
});

describe("lens droplets", () => {
  it("merges overlapping drops conserving volume", () => {
    const s = new LensSim(16 / 9, 50, false);
    s.drops.push({ x: 0.5, y: 0.5, r: 0.004, vy: 0, moving: false, stuck: 0, trail: 0, seed: 0 }, { x: 0.503, y: 0.5, r: 0.003, vy: 0, moving: false, stuck: 0, trail: 0, seed: 0 });
    s.step(1 / 60, 0.5, []);
    const big = s.drops.find((d) => d.r > 0.004)!;
    expect(big.r).toBeCloseTo(Math.cbrt(0.004 ** 3 + 0.003 ** 3), 6);
  });
  it("heavy drops slide down; the wipe clears drops under the stroke", () => {
    const s = new LensSim(16 / 9, 50, true);
    s.drops.push({ x: 0.3, y: 0.2, r: SLIDE_R * 1.8, vy: 0, moving: false, stuck: 0, trail: 0, seed: 0.1 });
    for (let i = 0; i < 60; i++) s.step(1 / 60, 0, []);
    expect(s.drops.some((d) => d.y > 0.25)).toBe(true);
    s.drops.push({ x: 1.0, y: 0.5, r: 0.003, vy: 0, moving: false, stuck: 0, trail: 0, seed: 0 });
    s.step(1 / 60, 0, [[1.0 / (16 / 9), 0.45], [1.0 / (16 / 9), 0.55]]);
    expect(s.drops.some((d) => Math.abs(d.x - 1.0) < 0.01 && Math.abs(d.y - 0.5) < 0.01)).toBe(false);
  });
});
