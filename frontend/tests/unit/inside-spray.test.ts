import { describe, expect, it } from "vitest";
import { clock, hourStart, rupee } from "@/inside/words";

describe("words on the inside pages", () => {
  it("finds the whole hour in India, not the half", () => {
    expect(clock(hourStart(Date.parse("2026-12-24T18:10:00+05:30")))).toBe("6 pm");
    expect(clock(hourStart(Date.parse("2026-12-24T05:59:00+05:30")))).toBe("5 am");
  });
  it("puts the minus before the rupee sign", () => {
    expect(rupee(-31200)).toBe("−₹31,200");
    expect(rupee(118200)).toBe("₹1,18,200");
  });
});
