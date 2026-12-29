/** The place a question is about, or nothing: a missing or impossible one must never be answered for some other place. */
export function pointOf(q: URLSearchParams): [lon: number, lat: number] | [undefined, undefined] {
  const read = (k: string, most: number) => { const raw = q.get(k)?.trim(), n = raw ? Number(raw) : NaN; return Math.abs(n) <= most ? n : undefined; };
  const lon = read("lon", 180), lat = read("lat", 85);
  return lon === undefined || lat === undefined ? [undefined, undefined] : [lon, lat];
}
