// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cropKey, sameCondition } from "@/lib/eye/server/agree";
import { twoLeaf } from "@/lib/eye/server/leaf";
import { compareComposition, fertilizerReading, pesticideReading } from "@/lib/eye/server/pack";
import { firstJson, visionSchema, type Vision } from "@/app/api/eye/vision";

const v = (o: Partial<Vision>, model = "gemini-x"): Vision => ({
  ...visionSchema.parse({ subject: "plant_leaf_or_crop", ...o }), provider: "p", family: model.split("-")[0]!, model,
});

describe("Eye: do two opinions agree?", () => {
  it("maps crop names to one key", () => {
    expect(cropKey("Corn (maize)")).toBe("maize");
    expect(cropKey("paddy (rice)")).toBe(cropKey("Rice"));
    expect(cropKey("Peanut")).toBe("groundnut");
    expect(cropKey("unknown")).toBeNull();
  });
  it("treats synonyms as the same problem and near-names as different", () => {
    expect(sameCondition("Northern corn leaf blight", "Turcicum leaf blight")).toBe(true);
    expect(sameCondition("Early leaf spot (tikka)", "Tikka disease")).toBe(true);
    expect(sameCondition("Early blight", "Late blight")).toBe(false);
    expect(sameCondition("Early leaf spot", "Late leaf spot")).toBe(false);
    expect(sameCondition("leaf spot", "Cercospora leaf spot")).toBe(true);
    expect(sameCondition("leaf spot", "leaf blight")).toBe(false);
    expect(sameCondition("healthy", "Healthy")).toBe(true);
    expect(sameCondition("Healthy leaf", "Healthy")).toBe(true);
    expect(sameCondition("healthy", "rust")).toBe(false);
    expect(sameCondition("cannot tell", "cannot tell")).toBe(false);
  });
  it("states a problem only when both checks agree, with no percentage", () => {
    const r = twoLeaf(v({ crop: "maize", condition_name: "Northern corn leaf blight" }), v({ crop: "Corn", condition_name: "Turcicum leaf blight" }, "gemma-4"));
    expect(r.decision).toBe("ACCEPTED_TRIAGE");
    expect(r.agreedBy).toEqual(["gemini-x", "gemma-4"]);
    expect(r.guesses[0]!.p).toBe(0);
  });
  it("never confirms when the main (Gemini) check is missing from the pair", () => {
    const r = twoLeaf(v({ crop: "brinjal", condition_name: "little leaf" }, "gemma-4"), v({ crop: "brinjal", condition_name: "little leaf" }, "qwen-3"));
    expect(r.decision).toBe("UNCERTAIN");
    const h = twoLeaf(v({ crop: "rice", condition_name: "healthy" }, "gemma-4"), v({ crop: "rice", condition_name: "healthy" }, "qwen-3"));
    expect(h.decision).toBe("UNSUPPORTED");
  });
  it("shows both answers as possible when they disagree, and nothing to buy", () => {
    const r = twoLeaf(v({ crop: "tomato", condition_name: "early blight" }), v({ crop: "tomato", condition_name: "late blight" }, "gemma-4"));
    expect(r.decision).toBe("UNCERTAIN");
    expect(r.singleOpinion).toBe(true);
    expect(r.guesses.map((g) => g.name.en)).toEqual(["Early Blight", "Late Blight"]);
    expect(r.registered).toEqual([]);
  });
  it("never confirms when the crops differ", () => {
    const r = twoLeaf(v({ crop: "maize", condition_name: "rust" }), v({ crop: "sugarcane", condition_name: "rust" }, "gemma-4"));
    expect(r.decision).toBe("UNCERTAIN");
    expect(r.crop.en).toBe("Maize or Sugarcane");
  });
  it("uses the paddy class when both name one", () => {
    const r = twoLeaf(v({ crop: "rice", condition_name: "rice blast", rice_condition: "blast" }), v({ crop: "paddy", condition_name: "leaf blast", rice_condition: "blast" }, "gemma-4"));
    expect(r.decision).toBe("ACCEPTED_TRIAGE");
    expect(r.crop.en).toBe("Paddy (rice)");
    expect(r.registered.length).toBeGreaterThan(0);
  });
  it("reads JSON wrapped in model chatter", () => {
    expect(firstJson('Sure:\n```json\n{"subject":"other"}\n```')).toEqual({ subject: "other" });
  });
});

describe("Eye: chilli leaf curl look-alikes", () => {
  it("never confirms thrips, mites or leaf curl virus on chilli, even when both checks agree", () => {
    const r = twoLeaf(v({ crop: "Chilli", condition_name: "Thrips" }), v({ crop: "chilli", condition_name: "thrips damage" }, "gemma-4"));
    expect(r.decision).toBe("UNCERTAIN");
    expect(r.guesses.map((g) => g.name.en)).toEqual(["Thrips", "Yellow mite", "Leaf curl virus"]);
    expect(r.registered).toEqual([]);
  });
  it("names all three when the checks pick different ones", () => {
    const r = twoLeaf(v({ crop: "Chilli", condition_name: "Leaf Curl Virus" }), v({ crop: "Chilli", condition_name: "Yellow mite" }, "gemma-4"));
    expect(r.guesses).toHaveLength(3);
  });
  it("still confirms other chilli problems both checks agree on", () => {
    const r = twoLeaf(v({ crop: "Chilli", condition_name: "Anthracnose" }), v({ crop: "Chilli", condition_name: "anthracnose" }, "gemma-4"));
    expect(r.decision).toBe("ACCEPTED_TRIAGE");
  });
});

describe("Eye: two readings of a pack label", () => {
  const p = (o: Partial<Vision>, model = "gemini-x") => v({ subject: "pesticide_pack", ...o } as Partial<Vision>, model);
  it("confirms when both readings name the same chemical and strength", () => {
    expect(compareComposition("Tricyclazole 75% W.P.", "TRICYCLAZOLE 75 % WP")).toBe("same");
    const r = pesticideReading(p({ label_active_ingredient: "Tricyclazole", label_strength_formulation: "75% WP" }),
      p({ label_active_ingredient: "Tricyclazole", label_strength_formulation: "75% W.P." }, "gemma-4"));
    expect(r.kind === "pesticide" && r.compositionConfirmed && !r.readingsDiffer).toBe(true);
  });
  it("does not confirm, nor warn, when one reading only has less", () => {
    expect(compareComposition("Tricyclazole 75% WP", "Tricyclazole")).toBe("fits");
  });
  it("shows both readings and no uses when strength or chemical differ", () => {
    expect(compareComposition("Imidacloprid 17.8% SL", "Imidacloprid 70% WG")).toBe("differs");
    const r = pesticideReading(p({ label_active_ingredient: "Imidacloprid", label_strength_formulation: "17.8% SL" }),
      p({ label_active_ingredient: "Imidacloprid", label_strength_formulation: "70% WG" }, "gemma-4"));
    expect(r.kind).toBe("pesticide");
    if (r.kind !== "pesticide") return;
    expect(r.readingsDiffer).toHaveLength(2);
    expect(r.uses).toEqual([]);
    expect(r.compositionConfirmed).toBe(false);
  });
  it("never hides a banned chemical behind a misread", () => {
    const r = pesticideReading(p({ label_active_ingredient: "Mancozeb", label_strength_formulation: "75% WP" }),
      p({ label_active_ingredient: "Aldicarb", label_strength_formulation: "10% GR" }, "gemma-4"));
    expect(r.kind === "pesticide" && r.legalStatus).toBe("BANNED");
  });
  it("gives no nutrient advice when two N-P-K readings differ", () => {
    const f = (g: string, m?: string) => v({ subject: "fertilizer_pack", label_npk_grade: g } as Partial<Vision>, m);
    const r = fertilizerReading(f("18-46-0"), f("10-26-26", "gemma-4"));
    expect(r.kind === "fertilizer" && r.grade.length === 0 && r.readingsDiffer?.length === 2).toBe(true);
    const ok = fertilizerReading(f("18-46-0"), f("18:46:0", "gemma-4"));
    expect(ok.kind === "fertilizer" && ok.gradeConfirmed).toBe(true);
  });
});
