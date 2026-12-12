/**
 * Multi-chapter story on the one persistent canvas (ch01–ch03 preview). Pure data + maths, unit-tested:
 * each chapter owns a scroll span, its channel keyframes (camera path + effect presets), its scripted
 * focus and a transition out. The page supplies the shot-manifest facts (copy key, f-number); scenes and
 * effects live here. No copy in this file.
 */
import type { Key } from "./timeline";
import { completeKeys, sampleChannels } from "./timeline";
import type { Channels } from "./store";
import type { TransitionKind } from "./pipeline";
import { clamp, lerp, smoothstep } from "./math";

export type FocusPlan = "title-rock" | "far-drop" | "mid-near";

export interface ChapterConfig {
  id: string;
  sceneId: string;
  spanVh: number;
  keys: Key[];
  focus: FocusPlan;
  cropY?: number;
  zoom?: number;
  title3d?: boolean;
  leadDrop?: boolean;
  ripples?: boolean;
  transitionOut?: { kind: TransitionKind; vh: number };
}

/**
 * ch01: lush close green paddy terraces & mountains → clouds gather & paddy sways naturally in wind/rain
 * → camera tilts UP to focus on falling raindrops in mid-air → locks & zooms onto one hero drop falling
 * down toward the paddy leaf.
 */
const CH01: Key[] = [
  { at: 0, ch: {} },
  { at: 0.14, ch: { storm: 0.35, wind: 0.4, dolly: 0.14 } },
  { at: 0.32, ch: { storm: 0.95, haze: 0.24, wind: 0.85, dolly: 0.32, drift: -0.18, title: 0 } },
  { at: 0.56, ch: { storm: 1, rain: 0.9, wet: 0.85, haze: 0.45, wind: 1, dolly: 0.58, rise: 0.12, focusRock: 1 } },
  { at: 0.78, ch: { rain: 1, wet: 1, haze: 0.58, lightning: 1, wind: 1, dolly: 0.76, rise: 0.18, tilt: -0.95, focusRock: 0.18 } },
  { at: 1, ch: { rain: 1, dolly: 1, lightning: 0, tilt: 0.35, focusRock: 0.35 } },
];
/** ch02: drop lands on the rice blade, rack focus bokeh → drop, drop swells, slides, detaches downward. */
const CH02: Key[] = [
  { at: 0, ch: { storm: 0.25, sway: 0.0042, lead: 0.05, focusRock: 0, title: 0 } },
  { at: 0.28, ch: { sway: 0.0024, focusRock: 1, dolly: 0.16 } },
  { at: 0.72, ch: { lead: 0.75, dolly: 0.30, sway: 0.0018 } },
  { at: 1, ch: { lead: 1, dolly: 0.38, sway: 0.0012, tilt: 0.42 } },
];
/** ch03: water-level inside the flooded paddy valley: drop splash ripples, rice blades sway, green mountains behind. */
const CH03: Key[] = [
  { at: 0, ch: { storm: 0.22, rain: 0, wind: 0.24, ripple: 1, title: 0, focusRock: 0 } },
  { at: 0.5, ch: { dolly: 0.55, part: 0.02, rain: 0, wind: 0.28 } },
  { at: 1, ch: { dolly: 1, part: 0.045, storm: 0.06, golden: 0.32, rain: 0, wind: 0.25 } },
];

export const STORY_CHAPTERS: ChapterConfig[] = [
  { id: "ch01", sceneId: "ch01-sky", spanVh: 320, keys: CH01, focus: "title-rock", cropY: 0.46, zoom: 1.18, transitionOut: { kind: "drop-follow", vh: 84 } },
  { id: "ch02", sceneId: "ch02-drop", spanVh: 230, keys: CH02, focus: "far-drop", leadDrop: true, transitionOut: { kind: "ripple", vh: 80 } },
  { id: "ch03", sceneId: "ch03-furrow", spanVh: 230, keys: CH03, focus: "mid-near", cropY: 0.32, ripples: true },
];
/** a short end after the last chapter, then the page continues straight into the next section */
export const END_VH = 30;

/**
 * Where each chapter's copy beats sit (chapter-local 0..1) and where they are placed on the frame. Every
 * window stays clear of the transitions in and out, so text never rides a cut. `top` keeps the copy off
 * ch02's hero drop; `center` pairs ch01's opening, headline and first call to action on the path.
 */
export type BeatPlace = "bottom" | "top" | "center";
export interface BeatWindow { from: number; to: number; place: BeatPlace }
export const BEAT_WINDOWS: Record<string, BeatWindow[]> = {
  ch01: [{ from: 0, to: 0.3, place: "center" }, { from: 0.38, to: 0.84, place: "bottom" }],
  ch02: [{ from: 0.2, to: 0.49, place: "top" }, { from: 0.54, to: 0.8, place: "top" }],
  ch03: [{ from: 0.19, to: 0.56, place: "bottom" }, { from: 0.62, to: 0.97, place: "bottom" }],
};

export interface StoryLayout { starts: number[]; totalVh: number; completed: Array<Array<{ at: number; ch: Channels }>> }

export function storyLayout(chs: ChapterConfig[]): StoryLayout {
  const starts: number[] = [];
  let y = 0;
  for (const c of chs) { starts.push(y); y += c.spanVh; }
  return { starts, totalVh: y + END_VH, completed: chs.map((c) => completeKeys(c.keys)) };
}

export interface StoryState {
  index: number;                      // chapter on screen (the outgoing one during a transition)
  local: number;                      // 0..1 within that chapter
  transition: { from: number; to: number; kind: TransitionKind; t: number } | null;
  end: boolean;                       // in the quiet end span
}

/** Scroll position (0..1 over the whole track) → chapter, local progress and transition. */
export function storyAt(p: number, chs: ChapterConfig[], lay: StoryLayout = storyLayout(chs)): StoryState {
  const y = clamp(p, 0, 1) * lay.totalVh;
  for (let i = 0; i < chs.length - 1; i++) {
    const tr = chs[i]!.transitionOut;
    const b = lay.starts[i + 1]!;
    if (tr && y >= b - tr.vh / 2 && y <= b + tr.vh / 2) {
      return { index: i, local: localOf(i, y, chs, lay), transition: { from: i, to: i + 1, kind: tr.kind, t: (y - (b - tr.vh / 2)) / tr.vh }, end: false };
    }
  }
  let i = chs.length - 1;
  while (i > 0 && y < lay.starts[i]!) i--;
  const lastEnd = lay.starts[chs.length - 1]! + chs[chs.length - 1]!.spanVh;
  return { index: i, local: localOf(i, y, chs, lay), transition: null, end: y > lastEnd };
}

export function localOf(i: number, y: number, chs: ChapterConfig[], lay: StoryLayout): number {
  return clamp((y - lay.starts[i]!) / chs[i]!.spanVh, 0, 1);
}

/** Channels of chapter i at story position p (clamped to the chapter, so transitions hold the ends). */
export function chapterChannels(i: number, p: number, chs: ChapterConfig[], lay: StoryLayout): Channels {
  return sampleChannels(lay.completed[i]!, localOf(i, clamp(p, 0, 1) * lay.totalVh, chs, lay));
}

/* ------------------------------------------------------------------ the lead drop (ch02, M5) */

export interface Hint { u: number; v: number; r?: number }
export interface DropState { u: number; v: number; r: number; vu: number; vv: number } // uv top-left, r in frame heights, velocity uv / exposure

export const DEFAULT_DROP_R = 0.035;

/**
 * Lead drop at phase 0..1 (ch02 `lead`): it swells (surface tension holds it) until ~0.6, then slides
 * a short way towards the blade tip (or straight down without a tip hint) in a stick-slip step, and is
 * released at 1. The engine applies this to the photographed drop itself (a local magnify + translate of
 * the photo), never as an overlay, and keeps the slide within ~1.2 radii so the blade is not smeared.
 */
export function leadDropState(phase: number, drop: Hint, tip?: Hint | null): DropState {
  const r0 = drop.r ?? DEFAULT_DROP_R;
  const swell = smoothstep(0, 0.6, phase);
  const r = r0 * (1 + 0.15 * swell);
  const dir = tip ? norm(tip.u - drop.u, tip.v - drop.v) : { x: 0, y: 1 };
  const slideT = smoothstep(0.6, 0.97, phase);
  const stick = slideT - 0.08 * Math.sin(slideT * Math.PI * 3) * slideT * (1 - slideT); // stick-slip
  const d = 1.2 * r0 * stick;
  const vel = 1.2 * r0 * (smoothstep(0.6, 0.97, Math.min(1, phase + 0.01)) - slideT) * 4; // short blur along the path
  return { u: drop.u + dir.x * d, v: drop.v + dir.y * d, r, vu: dir.x * vel, vv: dir.y * vel };
}

/**
 * ch01 → ch02 drop-follow: one CG drop is tracked while the camera tilts down; it lands exactly on the
 * ch02 lead drop (position and size) at the cut (t = 0.5). Before that it falls from upper frame,
 * motion-blurred, growing as it nears the lens.
 */
export function followDropState(t: number, target: DropState): DropState & { a: number } {
  const k = smoothstep(0, 0.5, t);
  const u = lerp(0.5, target.u, k), v = lerp(0.18, target.v, k);
  const r = lerp(target.r * 0.18, target.r, k * k);
  const dk = smoothstep(0, 0.5, Math.min(0.5, t + 0.02)) - k;
  return { u, v, r, vu: (target.u - 0.5) * dk, vv: (target.v - 0.18) * dk, a: t < 0.03 ? t / 0.03 : 1 };
}

function norm(x: number, y: number) { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; }
