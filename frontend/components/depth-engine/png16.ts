/**
 * Minimal PNG decoder for the 16-bit greyscale depth maps of the scene contract. Browsers quantise
 * 16-bit PNGs to 8 bits when decoding through <img>/ImageBitmap, which would destroy metric depth, so we
 * inflate and un-filter the scanlines ourselves. Supports bit depth 8/16, colour types 0/2/4/6 (first
 * channel is returned), no interlacing. `inflate` is injected (DecompressionStream in browsers/workers,
 * node:zlib in tests).
 */

export interface Png16 { width: number; height: number; bitDepth: 8 | 16; data: Uint16Array }
export type Inflate = (zlib: Uint8Array) => Promise<Uint8Array>;

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

export async function decodePng16(buf: ArrayBuffer | Uint8Array, inflate: Inflate): Promise<Png16> {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  for (let i = 0; i < 8; i++) if (b[i] !== SIG[i]) throw new Error("not a PNG");
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = -1, interlace = 0;
  const idat: Uint8Array[] = [];
  let idatLen = 0;
  while (p + 8 <= b.length) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(b[p + 4]!, b[p + 5]!, b[p + 6]!, b[p + 7]!);
    const body = b.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") {
      width = dv.getUint32(p + 8); height = dv.getUint32(p + 12);
      bitDepth = body[8]!; colorType = body[9]!; interlace = body[12]!;
    } else if (type === "IDAT") { idat.push(body); idatLen += len; }
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (!width || !height) throw new Error("PNG without IHDR");
  if (bitDepth !== 8 && bitDepth !== 16) throw new Error(`unsupported PNG bit depth ${bitDepth}`);
  const ch = CHANNELS[colorType];
  if (!ch) throw new Error(`unsupported PNG colour type ${colorType}`);
  if (interlace) throw new Error("interlaced PNG not supported");

  const z = new Uint8Array(idatLen);
  let o = 0;
  for (const c of idat) { z.set(c, o); o += c.length; }
  const raw = await inflate(z);

  const bpp = (ch * bitDepth) / 8; // bytes per pixel
  const stride = width * bpp;
  if (raw.length < height * (stride + 1)) throw new Error("PNG data truncated");
  const out = new Uint16Array(width * height);
  let prev = new Uint8Array(stride);
  let cur = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const ft = raw[rowStart]!;
    const src = raw.subarray(rowStart + 1, rowStart + 1 + stride);
    unfilter(ft, src, cur, prev, bpp);
    const rowOut = y * width;
    if (bitDepth === 16) for (let x = 0; x < width; x++) { const i = x * bpp; out[rowOut + x] = (cur[i]! << 8) | cur[i + 1]!; }
    else for (let x = 0; x < width; x++) out[rowOut + x] = cur[x * bpp]! * 257;
    const t = prev; prev = cur; cur = t;
  }
  return { width, height, bitDepth: bitDepth as 8 | 16, data: out };
}

function unfilter(ft: number, src: Uint8Array, cur: Uint8Array, prev: Uint8Array, bpp: number): void {
  const n = src.length;
  switch (ft) {
    case 0: cur.set(src); return;
    case 1: for (let i = 0; i < n; i++) cur[i] = (src[i]! + (i >= bpp ? cur[i - bpp]! : 0)) & 255; return;
    case 2: for (let i = 0; i < n; i++) cur[i] = (src[i]! + prev[i]!) & 255; return;
    case 3: for (let i = 0; i < n; i++) cur[i] = (src[i]! + (((i >= bpp ? cur[i - bpp]! : 0) + prev[i]!) >> 1)) & 255; return;
    case 4:
      for (let i = 0; i < n; i++) {
        const a = i >= bpp ? cur[i - bpp]! : 0, b = prev[i]!, c = i >= bpp ? prev[i - bpp]! : 0;
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        cur[i] = (src[i]! + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      return;
    default: throw new Error(`bad PNG filter ${ft}`);
  }
}

/** Browser/worker inflate via the native DecompressionStream (runs off the JS thread). */
export const inflateNative: Inflate = async (zlib) => {
  const ds = new DecompressionStream("deflate");
  const copy = new Uint8Array(zlib.byteLength); copy.set(zlib);
  const stream = new Blob([copy]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
};
