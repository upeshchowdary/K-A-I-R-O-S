/** From what the Eye read on a pack to what the purchase check may believe. Only facts the reviewed lists gave are used. */
import type { EyeAnswer } from "@/lib/eye/types";
import { monthOr } from "./judge";
import type { Pack } from "./store";

export function packOf(a: EyeAnswer, day: string): Pack | null {
  if (a.kind === "pesticide") {
    const name = a.composition ?? a.labelSays?.product;
    if (!name) return null;
    const rule = ["BANNED", "REFUSED_REGISTRATION", "WITHDRAWN"].includes(a.legalStatus) ? "BANNED" : a.legalStatus === "RESTRICTED" ? "REVIEW_REQUIRED" : a.legalStatus === "NOT_ON_LIST" && a.usesStatus === "MATCHED" && a.uses.some((u) => /paddy|rice/i.test(u.crop)) ? "ALLOW" : "UNKNOWN";
    return { name: name.slice(0, 80), found: !a.composition ? "no" : a.compositionConfirmed && !a.readingsDiffer ? "yes" : "once", rule, mrp: a.printedMrpPaise, expires: monthOr((a.expiresOn ?? "").slice(0, 7)), packG: null, wet: /\b(EC|SL|SC|EW|AS|ME|OD|CS|SE)\b/.test(a.composition ?? ""), day };
  }
  if (a.kind === "fertilizer") {
    const known = a.grade.length > 0 && a.fcoGrade;
    return { name: a.product.en.slice(0, 80), found: !known ? "no" : a.gradeConfirmed && !a.readingsDiffer ? "yes" : "once", rule: known ? "ALLOW" : "UNKNOWN", mrp: a.printedMrpPaise, expires: monthOr((a.expiresOn ?? "").slice(0, 7)), packG: a.packKg && a.packKg > 0 ? Math.round(a.packKg * 1000) : null, wet: false, day };
  }
  return null;
}
