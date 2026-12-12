import { describe, expect, it } from "vitest";
import { BEAT_WINDOWS, END_VH, STORY_CHAPTERS, chapterChannels, followDropState, leadDropState, storyAt, storyLayout } from "@/components/depth-engine/story";
import { capForGpu, stepDpr } from "@/components/depth-engine/tiers";
import { imageToViewport, viewWindow, viewportToImage } from "@/components/depth-engine/view";

const lay = storyLayout(STORY_CHAPTERS);
const boundary = (i: number) => lay.starts[i]! / lay.totalVh;

describe("story layout and transitions", () => {
  it("spans add up (chapters + quiet end)", () => {
    expect(lay.totalVh).toBe(STORY_CHAPTERS.reduce((a, c) => a + c.spanVh, 0) + END_VH);
  });
  it("each chapter is active inside its own span", () => {
    STORY_CHAPTERS.forEach((c, i) => {
      const mid = (lay.starts[i]! + c.spanVh * 0.5) / lay.totalVh;
      const st = storyAt(mid, STORY_CHAPTERS, lay);
      expect(st.index).toBe(i); expect(st.transition).toBeNull(); expect(st.local).toBeCloseTo(0.5, 6);
    });
  });
  it("ch01→ch02 is a drop-follow and ch02→ch03 a ripple, centred on the boundary", () => {
    const a = storyAt(boundary(1), STORY_CHAPTERS, lay), b = storyAt(boundary(2), STORY_CHAPTERS, lay);
    expect(a.transition).toMatchObject({ from: 0, to: 1, kind: "drop-follow" }); expect(a.transition!.t).toBeCloseTo(0.5, 6);
    expect(b.transition).toMatchObject({ from: 1, to: 2, kind: "ripple" }); expect(b.transition!.t).toBeCloseTo(0.5, 6);
  });
  it("transition t runs 0→1 monotonically across its window", () => {
    let prev = -1;
    for (let k = 0; k <= 200; k++) {
      const p = boundary(1) + ((k / 200 - 0.5) * (1 - 1e-9) * STORY_CHAPTERS[0]!.transitionOut!.vh) / lay.totalVh; // just inside both edges (float)
      const t = storyAt(p, STORY_CHAPTERS, lay).transition!.t;
      expect(t).toBeGreaterThanOrEqual(prev); prev = t;
    }
    expect(prev).toBeCloseTo(1, 6);
  });
  it("every copy beat sits wholly between the transitions, in order and without overlap", () => {
    STORY_CHAPTERS.forEach((c, i) => {
      const w = BEAT_WINDOWS[c.id]!;
      expect(w.length).toBeGreaterThan(0);
      const inEdge = i > 0 ? STORY_CHAPTERS[i - 1]!.transitionOut!.vh / 2 / c.spanVh : 0;
      const outEdge = c.transitionOut ? 1 - c.transitionOut.vh / 2 / c.spanVh : 1;
      w.forEach((b, k) => {
        expect(b.from).toBeGreaterThanOrEqual(inEdge); expect(b.to).toBeLessThanOrEqual(outEdge); expect(b.to).toBeGreaterThan(b.from + 0.2);
        if (k > 0) expect(b.from).toBeGreaterThan(w[k - 1]!.to);
        const mid = (lay.starts[i]! + c.spanVh * (b.from + b.to) / 2) / lay.totalVh;
        expect(storyAt(mid, STORY_CHAPTERS, lay)).toMatchObject({ index: i, transition: null, end: false });
      });
    });
  });
  it("the quiet end comes after ch03", () => {
    expect(storyAt(0.999, STORY_CHAPTERS, lay).end).toBe(true);
    expect(storyAt(0.999, STORY_CHAPTERS, lay).index).toBe(2);
  });
  it("chapter channels are continuous in scroll (no jumps) and pure in p", () => {
    for (let i = 0; i < STORY_CHAPTERS.length; i++) {
      let prev = chapterChannels(i, 0, STORY_CHAPTERS, lay);
      for (let k = 1; k <= 1000; k++) {
        const cur = chapterChannels(i, k / 1000, STORY_CHAPTERS, lay);
        for (const n of Object.keys(cur) as Array<keyof typeof cur>) expect(Math.abs(cur[n] - prev[n])).toBeLessThan(0.05);
        prev = cur;
      }
    }
  });
  it("ch01 ends in heavy rain with the title gone; ch02 releases its lead drop; ch03 ripples", () => {
    const c1 = chapterChannels(0, boundary(1), STORY_CHAPTERS, lay);
    expect(c1.rain).toBe(1); expect(c1.title).toBe(0);
    expect(chapterChannels(1, boundary(2), STORY_CHAPTERS, lay).lead).toBe(1);
    expect(chapterChannels(2, 0.95, STORY_CHAPTERS, lay).ripple).toBeGreaterThan(0);
  });
});

describe("lead drop (M5) and drop-follow", () => {
  const drop = { u: 0.6, v: 0.4, r: 0.03 }, tip = { u: 0.7, v: 0.5 };
  it("swells, then slides towards the tip by at most ~1.2 radii (never reveals the photographed drop)", () => {
    const a = leadDropState(0, drop, tip), b = leadDropState(0.6, drop, tip), c = leadDropState(1, drop, tip);
    expect(a.r).toBeCloseTo(0.03, 9); expect(b.r).toBeCloseTo(0.0345, 6);
    expect(b.u).toBeCloseTo(drop.u, 9);
    const moved = Math.hypot(c.u - drop.u, c.v - drop.v);
    expect(moved).toBeGreaterThan(0.02); expect(moved).toBeLessThanOrEqual(1.2 * 0.03 + 1e-9);
    expect(c.u - drop.u).toBeGreaterThan(0); expect(c.v - drop.v).toBeGreaterThan(0); // towards the tip
  });
  it("without a tip hint it slides straight down", () => {
    const c = leadDropState(1, drop);
    expect(c.u).toBeCloseTo(drop.u, 9); expect(c.v).toBeGreaterThan(drop.v);
  });
  it("the CG drop lands exactly on the ch02 lead drop at the cut", () => {
    const target = { u: 0.62, v: 0.44, r: 0.04, vu: 0, vv: 0 };
    const f = followDropState(0.5, target);
    expect(f.u).toBeCloseTo(target.u, 9); expect(f.v).toBeCloseTo(target.v, 9); expect(f.r).toBeCloseTo(target.r, 9);
    expect(followDropState(0.1, target).r).toBeLessThan(target.r);
  });
});

describe("GPU tiers and DPR", () => {
  it("caps integrated GPUs at tier 2", () => {
    expect(capForGpu(3, "intel uhd graphics 770")).toBe(2);
    expect(capForGpu(3, "intel iris xe graphics")).toBe(2);
    expect(capForGpu(3, "amd radeon(tm) graphics")).toBe(2);
    expect(capForGpu(3, "nvidia geforce rtx 4070 laptop gpu")).toBe(3);
    expect(capForGpu(1, "intel uhd graphics")).toBe(1);
    expect(capForGpu(3, null)).toBe(3);
  });
  it("PerformanceMonitor may go below DPR 1 on weak tiers (render scale floor)", () => {
    expect(stepDpr(0.85, 1.5, -1, 0.6)).toBe(0.6);
    expect(stepDpr(1, 2, -1)).toBe(1);
  });
});

describe("view mapping", () => {
  it("imageToViewport inverts viewportToImage", () => {
    const w = viewWindow(3 / 2, 47, 390 / 844, 0.55);
    for (const [u, v] of [[0.1, 0.2], [0.5, 0.5], [0.93, 0.8]] as const) {
      const img = viewportToImage(w, u, v), back = imageToViewport(w, img.u, img.v);
      expect(back.u).toBeCloseTo(u, 9); expect(back.v).toBeCloseTo(v, 9);
    }
  });
});
