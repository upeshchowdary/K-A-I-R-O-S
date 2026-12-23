/** Loads a numbered image sequence and decodes only the frames near the playhead, off the main thread. */
interface Init { type: "init"; urls: string[]; keep: number }
interface Want { type: "want"; at: number }
const post = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void };
let urls: string[] = []; let blobs: (Blob | null)[] = []; let keep = 6; let at = 0; const sent = new Set<number>(); let busy = 0;

/** Every 16th frame first, then 8th, 4th...: a coarse film exists almost at once and sharpens in time. */
function order(n: number) { const seen = new Set<number>([0, n - 1]); for (const k of [16, 8, 4, 2, 1]) for (let i = 0; i < n; i += k) seen.add(i); return [...seen]; }

async function load() {
  const q = order(urls.length); let done = 0;
  const next = async (): Promise<void> => {
    // the frame under the playhead always jumps the queue
    let j = q.findIndex((i) => Math.abs(i - at) <= 2); if (j < 0) j = 0;
    const i = q.splice(j, 1)[0]; if (i === undefined) return;
    try { const r = await fetch(urls[i]!); if (r.ok) blobs[i] = await r.blob(); } catch { /* a missing frame falls back to its neighbour */ }
    post.postMessage({ type: "progress", done: ++done, total: urls.length }); void decode(); return next();
  };
  await Promise.all([next(), next(), next(), next()]);
}

const nearest = (i: number) => { for (let d = 0; d < blobs.length; d++) { if (blobs[i - d]) return i - d; if (blobs[i + d]) return i + d; } return -1; };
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

self.onmessage = (e: MessageEvent<Init | Want | { type: "drop"; i: number }>) => {
  const m = e.data;
  if (m.type === "init") { urls = m.urls; keep = m.keep; blobs = urls.map(() => null); void load(); }
  else if (m.type === "want") { at = m.at; void decode(); void decode(); }
  else sent.delete(m.i);
};
