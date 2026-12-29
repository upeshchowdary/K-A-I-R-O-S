import { tmpdir } from "node:os";
import path from "node:path";
import { unstable_cache } from "next/cache";
import { after } from "next/server";

/** Work the visitor does not wait for. A Vercel function stops with its answer unless told to stay; a server of our own just goes on. */
export function later(work: Promise<unknown>): void {
  const quiet = work.catch(() => {});
  if (!process.env.VERCEL) return;
  try { after(() => quiet); } catch { /* not inside a request: nothing to hold open */ }
}

/**
 * Next's data cache: it outlives a function and a deploy. An entry older than `seconds` is returned at once while `load`
 * runs behind it. A load that throws stores nothing, so the last good value stays.
 */
export async function kept<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> {
  // the cache names an entry after the function's text, which differs from build to build: give it a fixed one
  const named = Object.assign(() => load(), { toString: () => "kairos" });
  try {
    return await unstable_cache(named, [key], { revalidate: seconds })();
  } catch (e) {
    if (e instanceof Error && e.message.includes("incrementalCache missing")) return load(); // start-up work, outside any request
    throw e;
  }
}

const YEAR = 365 * 86_400;
/** What is stored under this key, however old, without loading anything. */
export const peek = <T>(key: string): Promise<T | null> => kept<T>(key, YEAR, () => Promise.reject(new Error("Nothing stored"))).catch(() => null);

const QUIET = 30; // ms: a stored value, old or not, comes back at once after its reload has started; a missing one waits for the load
/**
 * What is stored now, or null; when it is old or missing, `load` runs behind it. Ask this way, never with `peek` and then `kept`: online an old
 * entry counts as old for every reader, `peek`'s refusal then stands as this request's reload of the key, and the real one is dropped.
 */
export async function known<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T | null> {
  let started = () => {};
  const missing = new Promise<null>((none) => { started = () => { setTimeout(none, QUIET, null); }; });
  const value = kept<T>(key, seconds, () => { started(); return load(); });
  later(value);
  return Promise.race([value, missing]).catch(() => null);
}

/** A small file that survives a restart. On Vercel only the temp folder can be written, and it lasts as long as the instance. */
export const diskFile = (name: string) =>
  process.env.VERCEL ? path.join(tmpdir(), name) : path.join(/*turbopackIgnore: true*/ process.cwd(), ".next", "cache", name);
