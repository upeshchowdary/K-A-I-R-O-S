import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { wordsForMine } from "@/lib/i18n/mine";

const all = (x: unknown, at = ""): [string, string][] => (typeof x === "string" ? [[at, x]] : x && typeof x === "object" ? Object.entries(x).flatMap(([k, v]) => all(v, `${at}.${k}`)) : []);
describe("words for somebody with an account", () => {
  // these speak of the device itself, or of the older copy that only the demo has
  const FINE = /^\.(help\.more\.book|help\.more\.data\.leaves|help\.ask|supply\.actions\.what)/;
  const words = all(wordsForMine(en).inside);
  it("never say that things are only on this phone, or that the sample farm comes back", () => { expect(words.filter(([k, v]) => !FINE.test(k) && /(saved|kept|stays?|keeps?|goe?s?) (only )?(on|from) this phone|sample farm (comes|goes|is) back|no account behind/i.test(v))).toEqual([]); });
  it("leave the demo's own words as they were", () => { expect(all(en.inside).some(([, v]) => v.includes("Saved on this phone"))).toBe(true); });
});
