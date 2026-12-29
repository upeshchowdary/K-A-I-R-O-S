/**
 * Government reference lookups for Eye (server only).
 * - data/eye/ppqs_major_uses.json: CIB&RC "major uses" extract (fungicide, insecticide, herbicide...
 *   MUP PDFs as of 2026-09-30), copied from the FarmMargin backend (feat/farmmargin-pesticide).
 * - data/eye/ppqs_restrictions.json: PPQS banned / refused / withdrawn / restricted list (31.10.2026).
 * The lists are read from PDF tables and some rows are missed, so absence proves nothing: the
 * answer says "not found", never "not approved". No dose is stored or returned.
 */
import uses from "@/data/eye/ppqs_major_uses.json";
import restrictions from "@/data/eye/ppqs_restrictions.json";
import type { LegalStatus, PesticideReading } from "../types";

type Product = { composition: string; category: string; source_url: string; uses: { crop: string; targets: string }[] };
type Rule = { chemical: string; also?: string[]; note?: string; hide_uses?: boolean; crops_banned?: string[]; crops_only?: string[] };
const PRODUCTS = (uses as { products: Product[] }).products;
const R = restrictions as unknown as { as_of: string; source_url: string; banned: Rule[]; refused: Rule[]; withdrawn: Rule[]; restricted: Rule[] };
export const USES_AS_OF = (uses as { as_of: string }).as_of;

const FORM = "WP|EC|SL|SC|WG|WDG|SP|GR|G|DF|FS|AS|CS|OD|SE|ZC|EW|ME|DS|SG|WS|DP|D|SG|CG|TB|GEL|RB|CB|EG|FG|ULV|EC/SC";
const norm = (s: string) => s.toLowerCase().replace(/w\/[wv]/g, "").replace(/[^a-z0-9.%+ ]/g, " ").replace(/\s+/g, " ").trim();

export interface Composition { actives: { name: string; pct: string | null }[]; form: string | null; key: string }

/** Label spellings vary ("Chlorpyriphos", "Thiamethoxum"): map an active name to the official one. */
const ALIASES: Record<string, string> = { chlorpyriphos: "chlorpyrifos", imidachloprid: "imidacloprid", thiamethoxum: "thiamethoxam",
  mancozab: "mancozeb", carbendazime: "carbendazim", propiconazol: "propiconazole", hexaconazol: "hexaconazole" };
function lev(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]!; d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length]!;
}
let KNOWN: string[] = [];
const CANON = new Map<string, string>();
function canon(name: string): string {
  const n = name.toLowerCase().replace(/[^a-z]/g, "");
  const hit = CANON.get(n);
  if (hit !== undefined) return hit;
  const out = canonUncached(n);
  if (KNOWN.length) CANON.set(n, out);
  return out;
}
function canonUncached(n: string): string {
  if (ALIASES[n]) return ALIASES[n]!;
  if (!KNOWN.length || KNOWN.includes(n) || n.length < 7) return n;
  let best = n, bd = 3;
  for (const k of KNOWN) { if (Math.abs(k.length - n.length) > 2) continue; const dd = lev(n, k); if (dd < bd) { bd = dd; best = k; } }
  return bd <= 2 ? best : n; // at most two letters off a registered name
}

/** "Isoprothiolane 28% + Fipronil 5% EC" -> actives + formulation; null if nothing readable. */
export function parseComposition(text: string | null | undefined): Composition | null {
  if (!text) return null;
  // "W.P." / "E. C." -> "WP" / "EC"
  const t = text.replace(/[–—]/g, "-").replace(/\b([A-Za-z])\.\s?([A-Za-z])\.?(?=\s|$|[^A-Za-z])/g, "$1$2").replace(/\s+/g, " ").trim();
  const form = new RegExp(`\\b(${FORM})\\b\\s*$`, "i").exec(t)?.[1]?.toUpperCase() ?? new RegExp(`%\\s*(?:w/[wv])?\\s*(${FORM})\\b`, "i").exec(t)?.[1]?.toUpperCase() ?? null;
  const parts = t.replace(new RegExp(`\\b(${FORM})\\b\\s*$`, "i"), "").split(/\s*\+\s*/);
  const actives = parts.map((p) => {
    const m = /^(.*?)(\d+(?:[.,]\d+)?)\s*%/.exec(p);
    const name = (m ? m[1]! : p).replace(/\b(w\/[wv])\b/gi, "").replace(/[^A-Za-z\- ]/g, " ").replace(/\s+/g, " ").trim();
    return { name, pct: m ? m[2]!.replace(",", ".") : null };
  }).filter((a) => a.name.length >= 3);
  if (!actives.length) return null;
  const key = actives.map((a) => `${canon(a.name)} ${a.pct ?? "?"}`).sort().join(" + ") + ` ${form ?? "?"}`;
  return { actives, form, key };
}

const indexed = PRODUCTS.map((p) => ({ p, c: parseComposition(p.composition) })).filter((x) => x.c);
KNOWN = [...new Set(indexed.flatMap((x) => x.c!.actives.map((a) => a.name.toLowerCase().replace(/[^a-z]/g, ""))))];
const sameActives = (a: Composition, b: Composition) =>
  a.actives.length === b.actives.length && a.actives.every((x) => b.actives.some((y) => canon(y.name) === canon(x.name)));

const CITRUS = /\b(citrus|mandarins?|oranges?|lemons?|limes?|grapefruit|kinnow|mosambi)\b/i;
const isCrop = (crop: string, name: string) => (name === "citrus" ? CITRUS.test(crop) : new RegExp(`\\b${name}(?:s|es)?\\b`, "i").test(crop.replace(/ground nut/i, "groundnut")));
function legal(c: Composition): { status: LegalStatus; restrictions: PesticideReading["restrictions"]; hideUses: boolean; allowed: (crop: string) => boolean } {
  const order: [keyof typeof R & ("banned" | "refused" | "withdrawn" | "restricted"), LegalStatus][] = [
    ["banned", "BANNED"], ["refused", "REFUSED_REGISTRATION"], ["withdrawn", "WITHDRAWN"], ["restricted", "RESTRICTED"]];
  const hits: PesticideReading["restrictions"] = [];
  let status: LegalStatus = "NOT_ON_LIST", hideUses = false; const met: Rule[] = [];
  for (const a of c.actives) {
    const n = canon(a.name);
    for (const [list, st] of order) {
      for (const rule of R[list]) {
        const names = [rule.chemical, ...(rule.also ?? [])].map(canon);
        if (names.some((x) => x === n || (x.length > 5 && (n.startsWith(x) || x.startsWith(n))))) {
          met.push(rule); hits.push({ chemical: rule.chemical, status: st, note: rule.note ?? null });
          if (status === "NOT_ON_LIST" || order.findIndex((o) => o[1] === st) < order.findIndex((o) => o[1] === status)) status = st;
          hideUses ||= !!rule.hide_uses;
        }
      }
    }
  }
  // a crop the chemical is banned on is never shown among its uses, though the older list of uses still names it
  const allowed = (crop: string) => met.every((r) => !r.crops_banned?.some((x) => isCrop(crop, x)) && (!r.crops_only || r.crops_only.some((x) => isCrop(crop, x))));
  return { status, restrictions: hits, hideUses, allowed };
}

/** The pesticide answer for a composition read from a label (mirrors the backend describe()). */
export function describePesticide(text: string | null, opts: { confirmed: boolean; mrpPaise?: number | null; expiresOn?: string | null }): PesticideReading {
  const base: PesticideReading = {
    kind: "pesticide", composition: null, compositionConfirmed: false, categories: [], usesStatus: "NOT_FOUND", uses: [],
    usesNote: { en: "This may not list every registered crop. Check the official document or the label." },
    usesSourceUrl: null, usesAsOf: USES_AS_OF, legalStatus: "UNKNOWN", restrictions: [], legalSourceUrl: R.source_url,
    legalAsOf: R.as_of, printedMrpPaise: opts.mrpPaise ?? null, expiresOn: opts.expiresOn ?? null, expired: null,
  };
  const c = parseComposition(text);
  if (!c) return base; // nothing readable: UNKNOWN, never "not banned"
  const exact = indexed.find((x) => x.c!.key === c.key);
  const similar = exact ? null : indexed.find((x) => sameActives(x.c!, c));
  const hit = exact ?? similar;
  const lg = legal(c);
  return {
    ...base,
    composition: text!.trim(), compositionConfirmed: opts.confirmed,
    categories: hit ? [hit.p.category] : [],
    usesStatus: exact ? "MATCHED" : similar ? "STRENGTH_NOT_MATCHED" : "NOT_FOUND",
    // a different strength or formulation is a different registration: its uses are not shown as this product's
    uses: exact && !lg.hideUses ? exact.p.uses.filter((u) => lg.allowed(u.crop)).slice(0, 24) : [],
    usesSourceUrl: hit?.p.source_url ?? null,
    legalStatus: lg.status, restrictions: lg.restrictions,
    expired: opts.expiresOn ? expiredBy(opts.expiresOn) : null,
  };
}

function expiredBy(s: string): boolean | null {
  const m = /^(\d{4})-(\d{2})/.exec(s);
  if (!m) return null;
  const now = new Date(Date.now() + 5.5 * 3600_000); // India date
  return Number(m[1]) * 12 + Number(m[2]) < now.getUTCFullYear() * 12 + now.getUTCMonth() + 1;
}

const CROP_WORDS: Record<string, RegExp> = {
  rice: /\b(rice|paddy)\b/i, chilli: /\bchil+i|capsicum|pepper\b/i, cotton: /\bcotton\b/i, maize: /\b(maize|corn)\b/i,
  groundnut: /\b(groundnut|peanut)\b/i, tomato: /\btomato\b/i, banana: /\bbanana\b/i, sugarcane: /\bsugarcane\b/i,
  mango: /\bmango\b/i, potato: /\bpotato\b/i, brinjal: /\b(brinjal|eggplant)\b/i, onion: /\bonion\b/i,
  redgram: /\b(red ?gram|pigeon ?pea|tur|arhar)\b/i, blackgram: /\b(black ?gram|urd)\b/i, greengram: /\b(green ?gram|mung)\b/i,
  bengalgram: /\b(bengal ?gram|chickpea|gram)\b/i, soybean: /\bsoy/i, wheat: /\bwheat\b/i, grape: /\bgrape/i, citrus: /\b(citrus|lemon|orange|lime)\b/i,
};
const STOP = new Set(["leaf", "leaves", "disease", "infection", "damage", "spot", "the", "and", "of", "on", "plant", "rice", "paddy", "crop"]);

const LEGAL = new Map(indexed.map(({ p, c }) => [p, legal(c!)] as const));

/** Products registered against a problem on a crop: names only, single-active first. */
export function registeredFor(crop: string, condition: string): { active: string; formulation?: string }[] {
  const key = Object.keys(CROP_WORDS).find((k) => CROP_WORDS[k]!.test(crop));
  const cropRx = key ? CROP_WORDS[key]! : new RegExp(`\\b${crop.trim().split(/\s+/)[0]!.replace(/[^a-z]/gi, "")}`, "i");
  const words = norm(condition).split(" ").filter((w) => w.length > 3 && !STOP.has(w));
  if (!words.length) return [];
  const phrase = norm(condition);
  const out: { active: string; formulation?: string; multi: boolean; exact: boolean; only: boolean }[] = [];
  for (const { p, c } of indexed) {
    if (LEGAL.get(p)!.status !== "NOT_ON_LIST") continue; // never suggest a banned or restricted chemical
    const use = p.uses.find((u) => cropRx.test(u.crop) && (norm(u.targets).includes(phrase) || words.every((w) => norm(u.targets).includes(w))));
    if (!use) continue;
    const m = /^(.*?)\s+(\d.*)$/.exec(p.composition);
    out.push({ active: m ? m[1]! : p.composition, formulation: m?.[2], multi: c!.actives.length > 1, exact: norm(use.targets).includes(phrase), only: norm(use.targets) === phrase });
  }
  const seen = new Set<string>();
  // registered for exactly this problem first, then single actives, then any mention
  return out.sort((a, b) => Number(b.only) - Number(a.only) || Number(a.multi) - Number(b.multi) || Number(b.exact) - Number(a.exact))
    .filter((x) => !seen.has(x.active + x.formulation) && seen.add(x.active + x.formulation))
    .slice(0, 8).map(({ active, formulation }) => ({ active, formulation }));
}
