// Year planner: sequences are physically possible, rotate, and stay inside twelve months.
import { describe, expect, it } from "vitest";
import { addDays, daysBetween } from "@/lib/grow/engine";
import { yearPlans } from "@/lib/grow/sequence";
import { CROPS } from "@/lib/grow/crops";
import type { GrowFacts } from "@/lib/grow/types";

const base: GrowFacts = {
  fieldId: "t", fieldName: { en: "t" }, areaAcres: 1, zone: "krishna", soil: "clay", water: "canal", waterSure: "assured", drainage: "normal",
  state: { kind: "empty", readyFrom: "2027-06-01" }, budget: "medium", labour: "some-hired", recentSprays: [], animalsOk: true,
};
const fields: [string, GrowFacts, string][] = [
  ["delta after kharif paddy", { ...base, soil: "black", state: { kind: "empty", readyFrom: "2026-12-30", previous: "paddy" } }, "2026-12-30"],
  ["Guntur borewell loam", { ...base, district: "Guntur", soil: "loam", water: "borewell" }, "2027-06-01"],
  ["Anantapur rain-fed red soil", { ...base, district: "Anantapur", zone: "scarce-rainfall", soil: "red-sandy", water: "rainfed", waterSure: "none", drainage: "drains-fast" }, "2027-06-15"],
  ["Nellore canal clay in November", { ...base, district: "Sri Potti Sriramulu Nellore", zone: "southern" }, "2026-11-20"],
];

describe("year planner", () => {
  it.each(fields)("%s: possible, rotating, within twelve months", (_l, f, from) => {
    const prev = f.state.kind === "empty" ? f.state.previous : undefined;
    const plans = yearPlans(f, from, prev);
    expect(plans.length).toBeGreaterThan(0);
    expect(new Set(plans.map((p) => p.steps[0]!.crop)).size).toBe(plans.length); // real alternatives
    for (const p of plans) {
      expect(p.steps[0]!.sowFrom >= from).toBe(true);
      p.steps.forEach((s, i) => {
        expect(s.harvestBy[1] <= addDays(from, 365)).toBe(true);
        if (i > 0) {
          const before = p.steps[i - 1]!;
          expect(s.crop).not.toBe(before.crop);
          expect(daysBetween(before.harvestBy[1], s.sowFrom)).toBeGreaterThanOrEqual(7);
        }
      });
    }
    expect(JSON.stringify(yearPlans(f, from, prev))).toBe(JSON.stringify(plans));
  });

  it("delta clay after kharif paddy: the best year includes a pulse and avoids a family repeat", () => {
    const [best] = yearPlans(fields[0]![1], "2026-12-30", "paddy");
    expect(best!.steps.some((s) => CROPS[s.crop].fixesN)).toBe(true);
    expect(best!.why.some((w) => /follows itself, so pests/.test(w.en))).toBe(false);
  });

  it("an irrigated loam field gets more cropped months than a rain-fed Rayalaseema field", () => {
    const wet = yearPlans(fields[1]![1], "2027-06-01", undefined)[0]!;
    const dry = yearPlans(fields[2]![1], "2027-06-15", undefined)[0]!;
    expect(wet.coveredMonths).toBeGreaterThan(dry.coveredMonths);
  });
});
