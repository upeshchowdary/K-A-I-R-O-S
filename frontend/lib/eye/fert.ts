/** Fertilizer label arithmetic (pure; the dose itself comes from the soil card, never from here). */
import type { Nutrient } from "./types";

/** kg of a nutrient in a pack: printed percent of the pack mass, one decimal. */
export const nutrientKg = (pct: number, packKg: number): number => Math.round(pct * packKg * 10 / 100) / 10;

/** The N-P-K label farmers know ("18-46-0"), with S or Zn appended when printed. */
export function gradeLabel(grade: Nutrient[]): string {
  const v = (k: Nutrient["key"]) => grade.find((g) => g.key === k)?.pct ?? 0;
  const base = `${v("N")}-${v("P2O5")}-${v("K2O")}`;
  const extra = grade.filter((g) => g.key === "S" || g.key === "Zn").map((g) => `${g.pct}${g.key === "S" ? "S" : "Zn"}`);
  return extra.length ? `${base}-${extra.join("-")}` : base;
}
