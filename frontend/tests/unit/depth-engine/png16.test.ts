import { describe, expect, it } from "vitest";
import zlib from "node:zlib";
import { decodePng16, type Inflate } from "@/components/depth-engine/png16";

const inflate: Inflate = async (z) => new Uint8Array(zlib.inflateSync(z));

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
/** 16-bit greyscale PNG with a different filter on each row (0..4) */
function png16(w: number, h: number, px: (x: number, y: number) => number): Uint8Array {
  const raw: number[] = [];
  let prev = new Uint8Array(w * 2);
  for (let y = 0; y < h; y++) {
    const cur = new Uint8Array(w * 2);
    for (let x = 0; x < w; x++) { const v = px(x, y); cur[x * 2] = v >> 8; cur[x * 2 + 1] = v & 255; }
    const ft = y % 5; raw.push(ft);
    for (let i = 0; i < cur.length; i++) {
      const a = i >= 2 ? cur[i - 2]! : 0, b = prev[i]!, c = i >= 2 ? prev[i - 2]! : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][ft]!;
      raw.push((cur[i]! - pred) & 255);
    }
    prev = cur;
  }
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 16; ihdr[9] = 0;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", new Uint8Array(zlib.deflateSync(Uint8Array.from(raw)))), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

describe("16-bit PNG decoder (depth maps)", () => {
  it("decodes every filter type exactly, keeping all 16 bits", async () => {
    const w = 37, h = 11, f = (x: number, y: number) => (x * 1777 + y * 9001 + ((x * y) % 7) * 3) % 65536;
    const d = await decodePng16(png16(w, h, f), inflate);
    expect([d.width, d.height, d.bitDepth]).toEqual([w, h, 16]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) expect(d.data[y * w + x]).toBe(f(x, y));
  });
  it("keeps the sky code 65535", async () => {
    const d = await decodePng16(png16(4, 4, () => 65535), inflate);
    expect(Array.from(d.data).every((v) => v === 65535)).toBe(true);
  });
  it("rejects non-PNG input", async () => {
    await expect(decodePng16(new Uint8Array(16), inflate)).rejects.toThrow("not a PNG");
  });
});
