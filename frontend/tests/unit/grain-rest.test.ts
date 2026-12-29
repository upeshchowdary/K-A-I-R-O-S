import { describe, expect, it } from "vitest";
import { aimFor, glide, pushes, reach, restFor, setOff } from "../../grain/lib/resting";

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
describe("nothing the hand asks for is lost while the page is on its way", () => {
  const free: [number, number][] = [[3300, 5600]];
  it("answers like the wheel at rest where a picture is ahead", () => { expect(reach(0, 100, all, vh, [], false)).toBe(1100); expect(reach(1100, 100, all, vh, [], true)).toBe(2500); });
  it("runs on into a list by what is left of the pull", () => { expect(reach(2500, 1000, all, vh, free, true)).toBe(3500); expect(reach(2500, 300, all, vh, free, true)).toBe(3300); });
  it("goes on through a list, and never past its end", () => { expect(reach(3300, 100, all, vh, free, true)).toBe(3400); expect(reach(5000, 4000, all, vh, free, true)).toBe(5600); expect(reach(3500, -900, all, vh, free, true)).toBe(3300); });
  it("leaves a list to ordinary scrolling when the page stands", () => { expect(reach(3300, 100, all, vh, free, false)).toBeNull(); });
  it("stops at the end of a list before it goes on", () => { expect(reach(5550, 100, all, vh, free, false)).toBe(5600); expect(reach(3350, -100, all, vh, free, false)).toBe(3300); expect(reach(5500, 100, all, vh, free, false)).toBe(5600); expect(reach(5490, 100, all, vh, free, false)).toBeNull(); });
});
describe("a new push is told from the rest of the last one", () => {
  const swipe = () => { const l = [2, 6, 14, 26, 38, 46, 44]; for (let v = 42; v > 1; v *= 0.93) l.push(Math.round(v)); return l; };
  it("counts one swipe of a touch pad once, its long tail included", () => { const p = pushes(); let t = 0; expect(swipe().filter((d) => p((t += 9), d))).toEqual([2]); });
  it("counts a second swipe made while the first still runs out", () => { const p = pushes(); let t = 0; expect([...swipe().slice(0, 40), ...swipe()].filter((d) => p((t += 9), d)).length).toBe(2); });
  it("counts slow notches one by one and a quick turn as one", () => { const slow = pushes(), quick = pushes(); expect([0, 150, 300].filter((t) => slow(t, 100))).toHaveLength(3); expect([0, 30, 60, 90].filter((t) => quick(t, 100))).toHaveLength(1); });
});
describe("the glide", () => {
  const run = (way: number, hz: number) => { let x = 0, v = 0, t = 0, over = 0; while (t < 5 && (Math.abs(x - way) >= 0.7 || Math.abs(v) >= 14)) { [x, v] = glide(x, v, way, way, vh, 1 / hz); t += 1 / hz; over = Math.max(over, x - way); } return { t, over }; };
  it("arrives in about a second, however far, and never swings past", () => { for (const way of [220, 640, 960, 1870]) { const r = run(way, 60); expect(r.t).toBeGreaterThan(0.5); expect(r.t).toBeLessThan(1.35); expect(r.over).toBeLessThan(0.5); } });
  it("takes the same time on a slow screen and a fast one", () => { expect(Math.abs(run(960, 60).t - run(960, 240).t)).toBeLessThan(0.05); expect(Math.abs(run(960, 40).t - run(960, 240).t)).toBeLessThan(0.08); });
  it("takes over a throw of any speed without swinging past", () => { for (const speed of [600, 4000, 20000]) { let x = 0, v = setOff(500, speed, vh), over = 0; for (let i = 0; i < 480; i++) { [x, v] = glide(x, v, 500, 500, vh, 1 / 240); over = Math.max(over, x - 500); } expect(over).toBeLessThan(0.5); expect(Math.abs(x - 500)).toBeLessThan(0.7); } expect(setOff(500, -900, vh)).toBe(0); });
  it("answers a turn on the way without a jump of speed", () => { const [, v] = glide(400, 2200, 0, 400, vh, 1 / 240); expect(2200 - v).toBeGreaterThan(0); expect(2200 - v).toBeLessThan(400); });
});
