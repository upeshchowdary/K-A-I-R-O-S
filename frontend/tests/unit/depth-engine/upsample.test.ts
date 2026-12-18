import { describe, expect, it } from "vitest";
import { jointBilateralUpsample } from "@/components/depth-engine/upsample";
import { parseScene } from "@/components/depth-engine/contract";

/** guide: left half dark, right half bright; low-res depth: near on the left, far on the right */
function edgeCase(edgeX: number) {
  const W = 64, H = 16, lw = 16, lh = 4;
  const guide = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = x < edgeX ? 30 : 220; guide.set([v, v, v, 255], (y * W + x) * 4); }
  const lo = new Uint16Array(lw * lh);
  for (let j = 0; j < lh; j++) for (let i = 0; i < lw; i++) lo[j * lw + i] = (i + 0.5) * 4 < edgeX ? 10000 : 40000;
  return jointBilateralUpsample({ w: lw, h: lh, data: lo }, { w: W, h: H, data: guide });
}

describe("joint-bilateral depth upsampling (contract v1.2 lite)", () => {
  it("puts the depth edge on the colour edge: no intermediate 'halo' depths", () => {
    const out = edgeCase(30);
    for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
      const v = out.data[y * out.w + x]!;
      if (x < 29) expect(v).toBeLessThan(11000);
      if (x > 31) expect(v).toBeGreaterThan(39000);
    }
  });
  it("never blends sky with finite depth", () => {
    const W = 32, H = 8, lo = new Uint16Array(8 * 2).map((_, k) => (k % 8 < 4 ? 20000 : 65535));
    const guide = new Uint8ClampedArray(W * H * 4).fill(128);
    const out = jointBilateralUpsample({ w: 8, h: 2, data: lo }, { w: W, h: H, data: guide });
    for (const v of out.data) expect(v === 65535 || v === 20000).toBe(true);
  });
  it("contract accepts an optional lite geometry per layer", () => {
    const s = parseScene({ contract: 1.2, shotId: "x", source: { file: "a", url: "u", author: "b", licence: "Pexels" }, width: 4000, height: 3000, fovYDeg: 48, depth: { encoding: "log-u16", nearM: 1, farM: 400 }, layers: [{ id: "bg", color: { "3840": "a.avif" }, depth: "d.png", normals: "n.webp", lite: { depth: "dl.png", normals: "nl.webp" } }], masks: "m.webp", poster: "p.avif" });
    expect(s.layers[0]!.lite?.depth).toBe("dl.png");
  });
});
