/**
 * Common fertilizer grades notified under the Fertiliser Control Order, 1985 (Schedule I), as
 * printed on Indian bags. This is a partial list of the grades a paddy farmer meets: a grade
 * missing here is reported as "not in Eye's list", never as non-standard.
 */
import type { FertilizerReading, Nutrient } from "./types";
import type { LText } from "@/lib/demo/types";

type G = { name: string; aka?: RegExp; grade: Partial<Record<Nutrient["key"], number>> };
export const FCO_GRADES: G[] = [
  { name: "Urea", aka: /\burea\b/i, grade: { N: 46 } },
  { name: "DAP (diammonium phosphate)", aka: /\b(dap|di-?ammonium phosphate)\b/i, grade: { N: 18, P2O5: 46 } },
  { name: "MOP (muriate of potash)", aka: /\b(mop|muriate of potash)\b/i, grade: { K2O: 60 } },
  { name: "SSP (single super phosphate)", aka: /\b(ssp|single super ?phosphate)\b/i, grade: { P2O5: 16, S: 11 } },
  { name: "Ammonium sulphate", aka: /\bammonium sulph?f?ate\b/i, grade: { N: 20.6, S: 23 } },
  { name: "SOP (sulphate of potash)", aka: /\b(sop|sulph?f?ate of potash)\b/i, grade: { K2O: 50, S: 17.5 } },
  { name: "NPK 10-26-26", grade: { N: 10, P2O5: 26, K2O: 26 } },
  { name: "NPK 12-32-16", grade: { N: 12, P2O5: 32, K2O: 16 } },
  { name: "NPK 14-35-14", grade: { N: 14, P2O5: 35, K2O: 14 } },
  { name: "NPK 15-15-15", grade: { N: 15, P2O5: 15, K2O: 15 } },
  { name: "NPK 17-17-17", grade: { N: 17, P2O5: 17, K2O: 17 } },
  { name: "NPK 19-19-19 (water soluble)", grade: { N: 19, P2O5: 19, K2O: 19 } },
  { name: "NP 20-20-0-13", grade: { N: 20, P2O5: 20, S: 13 } },
  { name: "NP 16-20-0-13", grade: { N: 16, P2O5: 20, S: 13 } },
  { name: "NP 28-28-0", grade: { N: 28, P2O5: 28 } },
  { name: "NP 24-24-0", grade: { N: 24, P2O5: 24 } },
  { name: "MAP 12-61-0", grade: { N: 12, P2O5: 61 } },
  { name: "MKP 0-52-34", grade: { P2O5: 52, K2O: 34 } },
  { name: "Potassium nitrate 13-0-45", grade: { N: 13, K2O: 45 } },
  { name: "Zinc sulphate (heptahydrate)", aka: /\bzinc sulph?f?ate\b/i, grade: { Zn: 21 } },
];

const ROLE: Record<Nutrient["key"], LText> = {
  N: { en: "Nitrogen: green leaves and tillers. Too much makes paddy soft and invites blast and plant hoppers." },
  P2O5: { en: "Phosphorus: roots and early growth. Most useful at planting." },
  K2O: { en: "Potash: strong stems, fuller grain and better resistance to disease and lodging." },
  S: { en: "Sulphur: helps the plant use nitrogen; often short in paddy soils." },
  Zn: { en: "Zinc: prevents khaira (rusty brown leaves, stunted tillers) in paddy; usually put on once at planting." },
};
const TIMING: Partial<Record<Nutrient["key"], LText>> = {
  N: { en: "Paddy: split nitrogen, never all at once: some at planting, some at tillering (about 3 weeks), the rest when the panicle starts." },
  P2O5: { en: "Paddy: phosphate goes in at planting or in the last puddling, mixed into the soil, not as a top-dressing." },
  K2O: { en: "Paddy: potash mostly at planting; on light soils, part of it at panicle start." },
  Zn: { en: "Paddy: zinc once at planting (or as advised after a soil test), not mixed with phosphate in the same tin." },
};

/** "18-46-0", "20:20:0:13", "46% N" ... -> grade; null when nothing readable. */
export function parseGrade(text: string | null | undefined): Partial<Record<Nutrient["key"], number>> | null {
  if (!text) return null;
  const t = text.replace(/[–—]/g, "-");
  const m = /\b(\d{1,2}(?:\.\d)?)\s*[-:]\s*(\d{1,2}(?:\.\d)?)\s*[-:]\s*(\d{1,2}(?:\.\d)?)(?:\s*[-:]\s*(\d{1,2}(?:\.\d)?))?\b/.exec(t);
  if (m) {
    const [n, p, k, s] = m.slice(1).map((x) => (x === undefined ? undefined : Number(x)));
    const g: Partial<Record<Nutrient["key"], number>> = {};
    if (n) g.N = n; if (p) g.P2O5 = p; if (k) g.K2O = k; if (s) g.S = s;
    return Object.keys(g).length ? g : null;
  }
  const named = FCO_GRADES.find((x) => x.aka?.test(t));
  return named ? named.grade : null;
}

const same = (a: Partial<Record<string, number>>, b: Partial<Record<string, number>>) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => k !== "S" || (a.S && b.S)));
  return [...keys].every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < 0.6);
};

export function describeFertilizer(gradeText: string | null, productText: string | null, packKg: number | null, mrpPaise: number | null): FertilizerReading | null {
  const g = parseGrade(gradeText) ?? parseGrade(productText);
  if (!g) return null;
  const std = FCO_GRADES.find((x) => same(x.grade, g));
  const grade: Nutrient[] = (["N", "P2O5", "K2O", "S", "Zn"] as const).filter((k) => g[k]).map((k) => ({ key: k, pct: g[k]! }));
  return {
    kind: "fertilizer",
    product: { en: std?.name ?? (productText?.trim() || "Fertilizer") },
    grade, packKg, fcoGrade: !!std,
    roles: grade.map((n) => ({ key: n.key, text: ROLE[n.key] })),
    timing: grade.map((n) => TIMING[n.key]).filter((x): x is LText => !!x),
    printedMrpPaise: mrpPaise, expiresOn: null,
  };
}
