// Overview v3 §04/§09: the shot manifest is the single time authority. These invariants keep the
// film timeline, page chapters and route links consistent before any frame is rendered.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { matchRoute } from "@/lib/route-map";

interface Seg { id: string; frames: [number, number]; lensMm: [number, number] }
interface Chapter {
  id: string; frameStart: number; frameEnd: number; segments: Seg[];
  cuts: { atFrame: number }[]; ctas: { route: string; primary?: boolean }[];
  overlayCues: { frames: [number, number] }[]; a11ySummary: string;
}
const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../docs/frontend/overview/SHOT_MANIFEST.json"), "utf8")) as { fps: number; frames: number; chapters: Chapter[] };
const ch = manifest.chapters;

describe("SHOT_MANIFEST timeline", () => {
  it("has 11 chapters at 24 fps covering 2016 frames exactly", () => {
    expect(ch).toHaveLength(11);
    expect(manifest.fps).toBe(24);
    expect(manifest.frames).toBe(2016);
    expect(ch[0].frameStart).toBe(0);
    expect(ch.at(-1)!.frameEnd).toBe(2016);
  });

  it("chapters are contiguous and ordered ch01…ch11", () => {
    ch.forEach((c, i) => {
      expect(c.id).toBe(`ch${String(i + 1).padStart(2, "0")}`);
      expect(c.frameEnd).toBeGreaterThan(c.frameStart);
      if (i > 0) expect(c.frameStart).toBe(ch[i - 1].frameEnd);
    });
  });

  it.each(ch.map((c) => [c.id, c] as const))("%s segments tile the chapter; cuts and cues stay inside", (_id, c) => {
    expect(c.segments[0].frames[0]).toBe(c.frameStart);
    expect(c.segments.at(-1)!.frames[1]).toBe(c.frameEnd);
    c.segments.forEach((s, i) => { if (i > 0) expect(s.frames[0]).toBe(c.segments[i - 1].frames[1]); });
    const boundaries = new Set(c.segments.flatMap((s) => s.frames));
    for (const cut of c.cuts) expect(cut.atFrame === c.frameStart || boundaries.has(cut.atFrame)).toBe(true);
    for (const cue of c.overlayCues) {
      expect(cue.frames[0]).toBeGreaterThanOrEqual(c.frameStart);
      expect(cue.frames[1]).toBeLessThanOrEqual(c.frameEnd);
    }
    expect(c.a11ySummary.length).toBeGreaterThan(20);
  });

  it("every CTA points to a real route or an in-page chapter anchor; at most one primary per chapter", () => {
    const ids = new Set(ch.map((c) => c.id));
    for (const c of ch) {
      expect(c.ctas.filter((x) => x.primary).length).toBeLessThanOrEqual(1);
      for (const { route } of c.ctas) {
        if (route.startsWith("#")) expect(ids.has(route.slice(1))).toBe(true);
        else expect(matchRoute(route), route).not.toBeNull();
      }
    }
  });
});
