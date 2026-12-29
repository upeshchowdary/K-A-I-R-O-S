import { describe, expect, it } from "vitest";
import BANS from "@/data/eye/ppqs_restrictions.json";
import USES from "@/data/eye/ppqs_major_uses.json";
import { describePesticide, parseComposition, registeredFor } from "@/lib/eye/server/reference";
import { describeFertilizer, parseGrade } from "@/lib/eye/fertilizers";

describe("pesticide label -> government lists", () => {
  it("parses single and mixed compositions", () => {
    expect(parseComposition("Tricyclazole 75% WP")).toMatchObject({ form: "WP", actives: [{ name: "Tricyclazole", pct: "75" }] });
    const mix = parseComposition("Isoprothiolane 28% + Fipronil 5% EC")!;
    expect(mix.form).toBe("EC");
    expect(mix.actives.map((a) => a.name)).toEqual(["Isoprothiolane", "Fipronil"]);
    expect(parseComposition("")).toBeNull();
  });
  it("an exact registration shows its approved uses and is not on the ban list", () => {
    const r = describePesticide("Tricyclazole 75% WP", { confirmed: false });
    expect(r.usesStatus).toBe("MATCHED");
    expect(r.uses.some((u) => /rice|paddy/i.test(u.crop) && /blast/i.test(u.targets))).toBe(true);
    expect(r.legalStatus).toBe("NOT_ON_LIST");
  });
  it("never shows a crop among the uses that the same chemical is banned on", () => {
    const crops = (x: string) => describePesticide(x, { confirmed: true }).uses.map((u) => u.crop).join(", ");
    const chlor = crops("Chlorpyriphos 20% EC"); expect(chlor).toMatch(/Cotton/); expect(chlor).not.toMatch(/\bber\b|citrus|tobacco/i);
    for (const { composition } of USES.products) {
      const r = describePesticide(composition, { confirmed: true });
      for (const x of r.restrictions) for (const name of BANS.restricted.find((y) => y.chemical === x.chemical)?.crops_banned ?? []) expect(r.uses.filter((u) => new RegExp(`\\b${name}s?\\b`, "i").test(u.crop)), `${composition}: ${name}`).toEqual([]);
    }
  });
  it("reads real label spellings: dotted codes and variant active names", () => {
    expect(describePesticide("TRICYCLAZOLE 75% W.P.", { confirmed: false }).usesStatus).toBe("MATCHED");
    expect(describePesticide("Chlorpyriphos 20% EC", { confirmed: false }).usesStatus).not.toBe("NOT_FOUND");
    expect(describePesticide("Imidachloprid 17.8% SL", { confirmed: false }).usesStatus).toBe("MATCHED");
  });
  it("a different strength is not passed off as the registered product", () => {
    const r = describePesticide("Tricyclazole 18% WP", { confirmed: false });
    expect(r.usesStatus).toBe("STRENGTH_NOT_MATCHED");
    expect(r.uses).toEqual([]);
  });
  it("banned chemicals say so, and unreadable labels are UNKNOWN, never 'not banned'", () => {
    expect(describePesticide("Endosulfan 35% EC", { confirmed: false }).legalStatus).toBe("BANNED");
    expect(describePesticide(null, { confirmed: false }).legalStatus).toBe("UNKNOWN");
  });
  it("registered products for a crop problem come from the list, single actives first", () => {
    const blast = registeredFor("Rice", "Blast");
    expect(blast.length).toBeGreaterThan(3);
    expect(blast.map((x) => x.active)).toContain("Tricyclazole");
    expect(registeredFor("Rice", "Tungro")).toEqual([]); // a virus: no chemical cures it
  });
});

describe("fertilizer bag -> grade", () => {
  it("reads grades written several ways", () => {
    expect(parseGrade("NPK 10-26-26")).toEqual({ N: 10, P2O5: 26, K2O: 26 });
    expect(parseGrade("20:20:0:13")).toEqual({ N: 20, P2O5: 20, S: 13 });
    expect(parseGrade("Neem coated UREA")).toEqual({ N: 46 });
  });
  it("matches standard grades and does not call an unknown grade non-standard", () => {
    expect(describeFertilizer("18-46-0", null, 50, null)).toMatchObject({ fcoGrade: true, product: { en: "DAP (diammonium phosphate)" } });
    expect(describeFertilizer("11-22-33", null, null, null)!.fcoGrade).toBe(false);
    expect(describeFertilizer(null, "unreadable", null, null)).toBeNull();
  });
});
