/**
 * Pack photos (pesticide, fertilizer): two independent readings of the label, as for leaves.
 * - Both read the same contents: the reading is confirmed (compositionConfirmed).
 * - One reading has less (a missing % or formulation) but nothing contradicts: shown, not confirmed.
 * - The readings contradict (another chemical, strength or N-P-K grade): Eye shows both, shows no
 *   approved uses or nutrient advice, and asks the farmer to check the pack. The ban check covers
 *   both readings, so a banned chemical is never hidden by a misread.
 */
import type { Vision } from "@/app/api/eye/vision";
import { describePesticide, parseComposition } from "@/lib/eye/server/reference";
import { describeFertilizer, parseGrade } from "@/lib/eye/fertilizers";
import type { FertilizerReading, LegalStatus, PesticideReading, UnclearReading } from "@/lib/eye/types";
import { labelSays, titleCase } from "@/lib/eye/server/leaf";

type Fit = "same" | "fits" | "differs" | "none";
const SEVERE: LegalStatus[] = ["BANNED", "REFUSED_REGISTRATION", "WITHDRAWN", "RESTRICTED", "UNKNOWN", "NOT_ON_LIST"];

export const compositionOf = (v: Vision) => [v.label_active_ingredient, v.label_strength_formulation].filter(Boolean).join(" ").trim();

/** How two label readings of the active ingredients compare. */
export function compareComposition(a: string, b: string): Fit {
  const x = parseComposition(a), y = parseComposition(b);
  if (!x || !y) return "none";
  if (x.key === y.key) return "same";
  const name = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  // the key holds canonical names; compare actives one by one through it
  const ax = x.key.replace(/ \S+$/, "").split(" + "), ay = y.key.replace(/ \S+$/, "").split(" + ");
  if (ax.length !== ay.length) return "differs";
  for (const p of ax) {
    const [n, pct] = [p.slice(0, p.lastIndexOf(" ")), p.slice(p.lastIndexOf(" ") + 1)];
    const q = ay.find((s) => name(s.slice(0, s.lastIndexOf(" "))) === name(n));
    if (!q) return "differs";
    const qp = q.slice(q.lastIndexOf(" ") + 1);
    if (pct !== "?" && qp !== "?" && Number(pct) !== Number(qp)) return "differs";
  }
  if (x.form && y.form && x.form !== y.form) return "differs";
  return "fits";
}

/** How two N-P-K readings compare. */
export function compareGrade(a: Vision, b: Vision): Fit {
  const x = parseGrade(a.label_npk_grade) ?? parseGrade(a.label_product_name), y = parseGrade(b.label_npk_grade) ?? parseGrade(b.label_product_name);
  if (!x || !y) return "none";
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]) as Set<keyof typeof x>;
  for (const k of keys) if ((x[k] ?? 0) !== (y[k] ?? 0)) return "differs";
  return "same";
}

export function pesticideReading(v: Vision, second: Vision | null): PesticideReading | UnclearReading {
  const comp = compositionOf(v);
  const says = labelSays(v) ?? (second ? labelSays(second) : undefined);
  const other = second ? compositionOf(second) : "";
  if (!comp && !says?.product) {
    // the first reading found nothing; a second reading alone is never enough to state a chemical
    return { kind: "unclear", issues: ["label"] };
  }
  const fit = comp && other ? compareComposition(comp, other) : "none";
  const r = describePesticide(comp || null, {
    confirmed: fit === "same",
    mrpPaise: v.label_mrp_rupees ? Math.round(v.label_mrp_rupees * 100) : null,
    expiresOn: /^\d{4}-\d{2}/.test(v.label_expiry) ? v.label_expiry.slice(0, 7) : null,
  });
  r.labelSays = says;
  if (fit !== "differs") return r;
  // contradiction: both readings shown, no uses, the worse ban status of the two
  const b = describePesticide(other, { confirmed: false });
  const worse = SEVERE.indexOf(b.legalStatus) < SEVERE.indexOf(r.legalStatus);
  return {
    ...r,
    compositionConfirmed: false,
    readingsDiffer: [comp, other],
    usesStatus: "NOT_FOUND", uses: [], categories: [],
    legalStatus: worse ? b.legalStatus : r.legalStatus,
    restrictions: [...r.restrictions, ...b.restrictions.filter((x) => !r.restrictions.some((y) => y.chemical === x.chemical))],
  };
}

export function fertilizerReading(v: Vision, second: Vision | null): FertilizerReading | UnclearReading {
  const says = labelSays(v);
  const mrp = v.label_mrp_rupees ? Math.round(v.label_mrp_rupees * 100) : null;
  const f = describeFertilizer(v.label_npk_grade || null, v.label_product_name || null, v.label_pack_size_kg, mrp);
  const fit = f && second ? compareGrade(v, second) : "none";
  const noGrade = (name: string): FertilizerReading => ({ kind: "fertilizer", product: { en: name }, grade: [], packKg: v.label_pack_size_kg, fcoGrade: false, roles: [], timing: [], printedMrpPaise: mrp, expiresOn: null, labelSays: says });
  if (f && fit === "differs") {
    // two readings of the grade disagree: no nutrient advice from either
    const g = (x: Vision) => (x.label_npk_grade || x.label_product_name || "").trim();
    return { ...noGrade(says?.product ?? f.product.en), readingsDiffer: [g(v), g(second!)] };
  }
  if (f) return { ...f, gradeConfirmed: fit === "same", labelSays: says };
  // no N-P-K grade printed or readable (micronutrient mix, bio-fertilizer, organic manure): say what the label says it is
  if (says?.product || says?.type) return noGrade(says.product ?? titleCase(says.type!));
  return { kind: "unclear", issues: ["label"] };
}
