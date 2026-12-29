/**
 * Live check of every source behind the knowledge library: DOIs through the DOI service, other
 * pages by opening them. Writes data/knowledge/link-check.json, which the offline test reads.
 * Run from frontend/: node scripts/knowledge/check_links.mjs [--only id,id]
 *
 * A site that refuses automated visits (403, 429) counts as "there", and the record says so; a 404,
 * an unknown DOI or a site that does not exist counts as dead.
 */
/* eslint-disable no-restricted-globals -- a command-line check, never part of the site */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/knowledge");
const OUT = path.join(DATA, "link-check.json");
const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : null;
const hosts = read("hosts.json").hosts;
const allowed = (u) => { const h = new URL(u).hostname.replace(/^www\./, ""); return hosts.some((x) => h === x || h.endsWith(`.${x}`)); };
const sources = ["paddy.json", "cash-crops.json", "other-crops.json"].flatMap((f) => read(f).sources);
const old = fs.existsSync(OUT) ? read("link-check.json").links : {};
const links = {};
const UA = { "User-Agent": "Mozilla/5.0 (compatible; link-check/1.0)" };

async function open(url) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 40_000);
  try {
    const r = await fetch(url, { headers: UA, redirect: "follow", signal: c.signal });
    await r.body?.cancel();
    return r.status;
  } finally { clearTimeout(t); }
}

async function check(s) {
  if (!allowed(s.url)) return { ok: false, status: "host not on the allow-list" };
  try {
    if (s.doi) {
      // the DOI service answers whether the DOI exists without opening the publisher's page
      const r = await fetch(`https://doi.org/api/handles/${encodeURI(s.doi)}`, { headers: UA });
      const j = await r.json().catch(() => ({}));
      return { ok: j.responseCode === 1, status: j.responseCode === 1 ? "DOI registered" : `DOI not found (${r.status})` };
    }
    const status = await open(s.url);
    if (status === 403 || status === 429) return { ok: true, status: `${status}, refuses automated visits` };
    return { ok: status < 400, status };
  } catch (e) { return { ok: false, status: String(e.cause?.code ?? e.name) }; }
}

for (const s of sources) {
  if (only && !only.includes(s.id) && old[s.id]) { links[s.id] = old[s.id]; continue; }
  let r = await check(s);
  if (!r.ok) { await new Promise((f) => setTimeout(f, 3000)); r = await check(s); }
  const today = new Date().toISOString().slice(0, 10), was = old[s.id]?.url === s.url ? old[s.id] : undefined;
  // a government site that is down today is not a dead source: the day it last opened is kept
  const lastOk = r.ok ? today : (was?.lastOk ?? (was?.ok ? was.checked : undefined));
  links[s.id] = { url: s.url, ...r, checked: today, ...(lastOk ? { lastOk } : {}) };
  if (!r.ok) console.log(lastOk ? `DOWN (last opened ${lastOk})` : "DEAD", s.id, r.status, s.url);
  await new Promise((f) => setTimeout(f, 350));
}
fs.writeFileSync(OUT, JSON.stringify({ note: "Written by scripts/knowledge/check_links.mjs", links }, null, 1) + "\n");
const bad = Object.values(links).filter((l) => !l.ok && !l.lastOk).length;
console.log(`${Object.keys(links).length} sources checked, ${bad} dead`);
process.exitCode = bad ? 1 : 0;
