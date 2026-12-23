// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cropKey, sameCondition } from "@/lib/eye/server/agree";
import { twoLeaf } from "@/lib/eye/server/leaf";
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
