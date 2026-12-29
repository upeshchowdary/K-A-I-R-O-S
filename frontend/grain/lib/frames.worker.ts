/** Loads a numbered image sequence and decodes only the frames near the playhead, off the main thread. */
/** `null`: that frame is not shipped. `alt` replaces AVIF frames where AVIF cannot be decoded. */
interface Init { type: "init"; urls: (string | null)[]; alt: (string | null)[]; keep: number; /** The first film of the page waits for nobody. */ first: boolean }
interface Want { type: "want"; at: number }
const post = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void };
let urls: (string | null)[] = []; let blobs: (Blob | null)[] = []; let keep = 6; let at = 0; const sent = new Set<number>(); let busy = 0;
/** Frames a millisecond the playhead moves, when it last moved, and how long one picture takes to decode here. */
let rate = 0, turned = 0, cost = 24; const LANES = Math.min(3, Math.max(2, (navigator.hardwareConcurrency || 4) - 3));
/** The coarse film comes at once. The rest waits until the film before it is here, or until somebody watches this one. */
let go = () => {}; const allowed = new Promise<void>((r) => { go = r; });

/** Every 16th frame first, then 8th, 4th...: a coarse film exists almost at once and sharpens in time. */
function order(n: number) { const seen = new Set<number>([0, n - 1]); for (const k of [16, 8, 4, 2, 1]) for (let i = 0; i < n; i += k) seen.add(i); return [...seen].filter((i) => urls[i]); }

const AVIF = "AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADybWV0YQAAAAAAAAAoaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAGxpYmF2aWYAAAAADnBpdG0AAAAAAAEAAAAeaWxvYwAAAABEAAABAAEAAAABAAABGgAAAB0AAAAoaWluZgAAAAAAAQAAABppbmZlAgAAAAABAABhdjAxQ29sb3IAAAAAamlwcnAAAABLaXBjbwAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQ0MAAAAABNjb2xybmNseAACAAIAAYAAAAAXaXBtYQAAAAAAAAABAAEEAQKDBAAAACVtZGF0EgAKCBgANogQEAwgMg8f8D///8WfhwB8+ErK42A=";
async function canAvif() { try { const b = Uint8Array.from(atob(AVIF), (c) => c.charCodeAt(0)); (await createImageBitmap(new Blob([b], { type: "image/avif" }))).close(); return true; } catch { return false; } }

const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A phone line drops and comes back: three tries, none longer than fifteen seconds. */
async function get(url: string) { for (let i = 0; i < 3; i++) { const c = new AbortController(), late = setTimeout(() => c.abort(), 15e3); try { const r = await fetch(url, { signal: c.signal }); if (r.ok) return await r.blob(); if (r.status < 500) return null; } catch { /* again */ } finally { clearTimeout(late); } await nap(600 * (i + 1) ** 2); } return null; }

async function load(alt: (string | null)[], first: boolean) {
  if (alt.some(Boolean) && !(await canAvif())) urls = urls.map((u, i) => alt[i] ?? u);
  const q = order(urls.length); const total = q.length, coarse = first ? Math.ceil(urls.length / 4) : 1; let done = 0, taken = 0;
  const next = async (): Promise<void> => {
    if (taken++ >= coarse) await allowed;
    // the frame under the playhead always jumps the queue
    let j = q.findIndex((i) => Math.abs(i - at) <= 2); if (j < 0) j = 0;
    const i = q.splice(j, 1)[0]; if (i === undefined) return;
    blobs[i] = await get(urls[i]!); // a missing frame falls back to its neighbour
    post.postMessage({ type: "progress", done: ++done, total }); void decode(); return next();
  };
  await Promise.all([next(), next(), next(), next()]);
}

// the frame just ahead (wider) first: the player magnifies it down to the exact moment
const nearest = (i: number) => { for (let d = 0; d < blobs.length; d++) { if (blobs[i + d]) return i + d; if (blobs[i - d]) return i - d; } return -1; };
async function decode() {
  if (busy >= LANES) return;
  // a picture takes time to decode: while the film runs, the one that will be asked for by then comes first, and those already passed come last
  const v = performance.now() - turned < 120 ? rate : 0, dir = v < 0 ? -1 : 1, lead = v ? Math.min(keep - 1, Math.round(Math.abs(v) * cost)) : 0; let pick = -1;
  const free = (i: number) => i >= 0 && blobs[i] !== undefined && blobs[i] !== null && !sent.has(i);
  for (const i of [nearest(at + dir * lead), nearest(at)]) if (pick < 0 && free(i)) pick = i;
  if (v) for (let d = lead + 1; d <= keep && pick < 0; d++) if (free(at + dir * d)) pick = at + dir * d;
  for (let d = 1; d <= keep && pick < 0; d++) for (const i of [at + dir * d, at - dir * d]) if (free(i)) { pick = i; break; }
  if (pick < 0) return;
  busy++; sent.add(pick); const t = performance.now();
  try { const b = await createImageBitmap(blobs[pick]!); cost += (performance.now() - t - cost) * 0.25; post.postMessage({ type: "frame", i: pick, b }, [b]); } catch { /* keep the previous frame */ }
  busy--; void decode();
}

interface One { type: "one"; url: string; options?: ImageBitmapOptions }
async function one(m: One) { try { const r = await fetch(m.url); const b = await createImageBitmap(await r.blob(), m.options); post.postMessage({ type: "one", b }, [b]); } catch { post.postMessage({ type: "one", b: null }); } }

/** Pieces share two pixels with their neighbours, so no seam shows where they meet. */
interface Cut { type: "cut"; url: string; side: number }
async function cut(m: Cut) {
  try {
    const g = await createImageBitmap(await (await fetch(m.url)).blob()), cols = Math.ceil(g.width / m.side), rows = Math.ceil(g.height / m.side), tw = Math.ceil(g.width / cols), th = Math.ceil(g.height / rows), b: ImageBitmap[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const x = Math.max(0, c * tw - 2), y = Math.max(0, r * th - 2); b.push(await createImageBitmap(g, x, y, Math.min(g.width, (c + 1) * tw + 2) - x, Math.min(g.height, (r + 1) * th + 2) - y)); }
    post.postMessage({ b: { width: g.width, height: g.height, cols, rows, tw, th, b } }, b); g.close();
  } catch { post.postMessage({ b: null }); }
}

/** The values of a picture, all four channels or only the first; or the picture upside down, as a graphics chip wants it. Null where a worker cannot draw: the page then does it itself. */
interface Read { type: "pixels" | "grey" | "flip"; url: string }
async function look(m: Read) {
  try {
    const g = await createImageBitmap(await (await fetch(m.url)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), { width, height } = g, c = new OffscreenCanvas(width, height), x = c.getContext("2d", { willReadFrequently: m.type !== "flip" })!;
    if (m.type === "flip") { x.setTransform(1, 0, 0, -1, 0, height); x.drawImage(g, 0, 0); const b = c.transferToImageBitmap(); post.postMessage({ b }, [b]); return; }
    x.drawImage(g, 0, 0); g.close(); const p = x.getImageData(0, 0, width, height).data; let data: Uint8Array | Uint8ClampedArray = p; if (m.type === "grey") { data = new Uint8Array(width * height); for (let i = 0; i < data.length; i++) data[i] = p[i * 4]!; }
    post.postMessage({ b: { width, height, data } }, [data.buffer as ArrayBuffer]);
  } catch { post.postMessage({ b: null }); }
}

self.onmessage = (e: MessageEvent<Init | Want | One | Cut | Read | { type: "go" } | { type: "drop"; i: number }>) => {
  const m = e.data; if (m.type === "go") { go(); return; } if (m.type === "pixels" || m.type === "grey" || m.type === "flip") { void look(m); return; } if (m.type === "one") { void one(m); return; } if (m.type === "cut") { void cut(m); return; }
  if (m.type === "init") { urls = m.urls; keep = m.keep; blobs = urls.map(() => null); void load(m.alt, m.first); }
  else if (m.type === "want") { const now = performance.now(), v = (m.at - at) / Math.max(8, now - turned); rate = now - turned > 120 ? v : rate + (v - rate) * 0.5; turned = now; at = m.at; if (at > 0) go(); for (let i = 0; i < LANES; i++) void decode(); }
  else if (m.type === "drop") sent.delete(m.i);
};

/** A module of its own: names in one worker have nothing to do with those in another. */
export {};
