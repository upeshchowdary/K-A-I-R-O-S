interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const store = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
const MAX_ENTRIES = 250;

/** `ttlMs` may look at the answer: one that came back empty is asked for again soon. */
export async function cached<T>(key: string, ttlMs: number | ((value: T) => number), loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key) as CacheEntry<T> | undefined;
  if (hit && hit.expiresAt > now) {
    return hit.value;
  }

  const pending = inflight.get(key) as Promise<T> | undefined;
  if (pending) return pending;

  const task = loader()
    .then((value) => {
      if (store.size >= MAX_ENTRIES) {
        const firstKey = store.keys().next().value;
        if (firstKey !== undefined) store.delete(firstKey);
      }
      store.set(key, { value, expiresAt: Date.now() + (typeof ttlMs === "function" ? ttlMs(value) : ttlMs) });
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, task);
  return task;
}

/**
 * Like cached(), but an expired value younger than staleMs is returned at once while a
 * fresh one loads in the background: a spoken question never waits on a slow provider
 * for data it already had minutes ago.
 */
export async function cachedStale<T>(key: string, ttlMs: number, staleMs: number, loader: () => Promise<T>): Promise<T> {
  const hit = store.get(key) as CacheEntry<T> | undefined;
  const now = Date.now();
  if (hit && hit.expiresAt <= now && hit.expiresAt + staleMs > now) {
    if (!inflight.has(key)) void cached(key, ttlMs, loader).catch(() => {});
    return hit.value;
  }
  return cached(key, ttlMs, loader);
}
