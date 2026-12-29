/** Loads a numbered image sequence and decodes only the frames near the playhead, off the main thread. */
/** `null`: that frame is not shipped. `alt` replaces AVIF frames where AVIF cannot be decoded. */
interface Init { type: "init"; urls: (string | null)[]; alt: (string | null)[]; keep: number }
interface Want { type: "want"; at: number }
const post = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void };
let urls: (string | null)[] = []; let blobs: (Blob | null)[] = []; let keep = 6; let at = 0; const sent = new Set<number>(); let busy = 0;

/** Every 16th frame first, then 8th, 4th...: a coarse film exists almost at once and sharpens in time. */
function order(n: number) { const seen = new Set<number>([0, n - 1]); for (const k of [16, 8, 4, 2, 1]) for (let i = 0; i < n; i += k) seen.add(i); return [...seen].filter((i) => urls[i]); }

const AVIF = "AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADybWV0YQAAAAAAAAAoaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAGxpYmF2aWYAAAAADnBpdG0AAAAAAAEAAAAeaWxvYwAAAABEAAABAAEAAAABAAABGgAAAB0AAAAoaWluZgAAAAAAAQAAABppbmZlAgAAAAABAABhdjAxQ29sb3IAAAAAamlwcnAAAABLaXBjbwAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQ0MAAAAABNjb2xybmNseAACAAIAAYAAAAAXaXBtYQAAAAAAAAABAAEEAQKDBAAAACVtZGF0EgAKCBgANogQEAwgMg8f8D///8WfhwB8+ErK42A=";
async function canAvif() { try { const b = Uint8Array.from(atob(AVIF), (c) => c.charCodeAt(0)); (await createImageBitmap(new Blob([b], { type: "image/avif" }))).close(); return true; } catch { return false; } }

async function load(alt: (string | null)[]) {
  if (alt.some(Boolean) && !(await canAvif())) urls = urls.map((u, i) => alt[i] ?? u);
  const q = order(urls.length); const total = q.length; let done = 0;
  const next = async (): Promise<void> => {
    // the frame under the playhead always jumps the queue
    let j = q.findIndex((i) => Math.abs(i - at) <= 2); if (j < 0) j = 0;
    const i = q.splice(j, 1)[0]; if (i === undefined) return;
    try { const r = await fetch(urls[i]!); if (r.ok) blobs[i] = await r.blob(); } catch { /* a missing frame falls back to its neighbour */ }
    post.postMessage({ type: "progress", done: ++done, total }); void decode(); return next();
  };
  await Promise.all([next(), next(), next(), next()]);
}

// the frame just ahead (wider) first: the player magnifies it down to the exact moment
const nearest = (i: number) => { for (let d = 0; d < blobs.length; d++) { if (blobs[i + d]) return i + d; if (blobs[i - d]) return i - d; } return -1; };
async function decode() {
  if (busy >= 2) return;
  const want = nearest(at); let pick = -1;
  if (want >= 0 && !sent.has(want)) pick = want;
  else for (let d = 1; d <= keep && pick < 0; d++) for (const i of [at + d, at - d]) if (blobs[i] && !sent.has(i)) { pick = i; break; }
  if (pick < 0) return;
  busy++; sent.add(pick);
  try { const b = await createImageBitmap(blobs[pick]!); post.postMessage({ type: "frame", i: pick, b }, [b]); } catch { /* keep the previous frame */ }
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

self.onmessage = (e: MessageEvent<Init | Want | One | Cut | { type: "drop"; i: number }>) => {
  const m = e.data; if (m.type === "one") { void one(m); return; } if (m.type === "cut") { void cut(m); return; }
  if (m.type === "init") { urls = m.urls; keep = m.keep; blobs = urls.map(() => null); void load(m.alt); }
  else if (m.type === "want") { at = m.at; void decode(); void decode(); }
  else sent.delete(m.i);
};

/** A module of its own: names in one worker have nothing to do with those in another. */
export {};
