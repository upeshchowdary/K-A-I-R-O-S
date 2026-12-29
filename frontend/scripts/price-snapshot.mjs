/** Before a build on Vercel: keeps today's known mandi prices in data/prices/snapshot.json, so the first visitor after a deploy does not wait
 *  for the sleeping backend. Every price keeps its own date. Without a backend, or when it does not answer, the build goes on without a file. */
import { mkdir, rename, writeFile } from "node:fs/promises"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../data/prices/snapshot.json");
const END = Date.now() + 6 * 60_000; // for everything together
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (back) => new Date(Date.now() + 19_800_000 - back * 86_400_000).toISOString().slice(0, 10); // the Indian calendar

async function ask(url, tries) {
  for (let i = 1; Date.now() < END; i++) {
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(Math.min(100_000, Math.max(1_000, END - Date.now()))) }).catch(() => null);
    if (res?.ok) return res.json();
    if (i >= tries || (res && ![429, 502, 503, 504].includes(res.status))) throw new Error(res ? `answered ${res.status}` : "no answer");
    await wait(Math.min(Number(res?.headers.get("retry-after")) * 1000 || 5_000, 20_000));
  }
  throw new Error("out of time");
}

try {
  const set = process.env.KAIROS_PRICES_URL?.trim() || process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (!set) throw new Error("no backend address is set (KAIROS_PRICES_URL)");
  const base = new URL(set).origin, releases = {};
  await ask(`${base}/api/v1/health/live`, 6); // up to a minute from sleep
  for (const name of ["current", day(0), day(1), day(2), day(3)]) {
    try {
      const report = await ask(`${base}/api/v1/market-report?day=${name}`, 3);
      if (!Array.isArray(report?.rows) || (name !== "current" && report.day !== name)) throw new Error("not a report of that day");
      releases[name] = { at: Date.now(), report };
      console.log(`price-snapshot: ${name}: ${report.rows.length} prices of ${report.day}`);
    } catch (e) { console.warn(`price-snapshot: ${name}: ${e.message}`); }
  }
  if (!Object.values(releases).some((r) => r.report.rows.length)) throw new Error("no prices came back");
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(`${OUT}.tmp`, JSON.stringify({ releases })); await rename(`${OUT}.tmp`, OUT);
} catch (e) { console.warn(`price-snapshot: ${e.message}; building without a snapshot`); }
