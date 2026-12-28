import { describe, expect, it } from "vitest";
import { aimFor, restFor } from "../../grain/lib/resting";

const vh = 1000, all = [0, 1100, 2500, 3300, 9000];
describe("the page comes to rest on a finished picture", () => {
  it("goes on in the direction of travel", () => { expect(restFor(300, 1, all, vh, 0)).toBe(1100); expect(restFor(2300, -1, all, vh, 2500)).toBe(1100); });
  it("stays where a picture is already finished", () => { expect(restFor(1100, 1, all, vh, 0)).toBeNull(); expect(restFor(1102, 1, all, vh, 0)).toBeNull(); });
  it("lets a list be read at any speed", () => { expect(restFor(1700, 1, all, vh, 1100, [[1100, 2500]])).toBeNull(); expect(restFor(2700, 1, all, vh, 2500, [[1100, 2500]])).toBe(3300); });
  it("takes a slight nudge back", () => { expect(restFor(1120, 1, all, vh, 1100)).toBe(1100); expect(restFor(2480, -1, all, vh, 2500)).toBe(2500); });
  it("leaves long ordinary stretches and the end of the page alone", () => { expect(restFor(5000, 1, all, vh, 3300)).toBeNull(); expect(restFor(9500, 1, all, vh, 9000)).toBeNull(); });
});
describe("the wheel knows at its first turn where it leads", () => {
  const free: [number, number][] = [[3300, 5600]];
  it("goes to the next picture, whatever the turn", () => { expect(aimFor(0, 100, all, vh)).toBe(1100); expect(aimFor(1100, -100, all, vh)).toBe(0); });
  it("goes further when pulled further", () => { expect(aimFor(0, 1200, all, vh)).toBe(1100); expect(aimFor(0, 1700, all, vh)).toBe(2500); });
  it("turns round on the way", () => { expect(aimFor(600, -100, all, vh)).toBe(0); expect(aimFor(600, 100, all, vh)).toBe(1100); });
  it("hands over to ordinary scrolling where a list begins", () => { expect(aimFor(3300, 100, all, vh, free)).toBeNull(); expect(aimFor(2500, 2000, all, vh, free)).toBe(3300); expect(aimFor(4000, -100, all, vh, free)).toBeNull(); });
});
