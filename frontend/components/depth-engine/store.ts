/**
 * Transient engine store: one plain mutable object + `subscribe`. The GSAP timeline and pointer handlers
 * write into it; the render loop reads it every frame. Per-frame writes never notify React — only
 * coarse changes (ready, phase, error) call `emit()`.
 */

export interface Channels {
  /** scroll-keyed scene state, 0..1 unless noted */
  storm: number;     // storm sky + land grade
  golden: number;    // golden low-sun preview
  rain: number;      // rain streak + splash intensity
  wet: number;       // wetness of rock/ground
  lens: number;      // lens droplets on the front element
  haze: number;      // rain extinction (0..1 → 0..β_max)
  lightning: number; // 1 = strikes allowed
  dolly: number;     // camera push, fraction of the dolly budget
  rise: number;      // camera rise, fraction of the lateral budget
  drift: number;     // lateral drift, fraction of the lateral budget (−1..1)
  title: number;     // in-depth headline opacity
  focusRock: number; // scripted focus mix: 0 = first focus end (ch01: title plane), 1 = second (rock)
  tilt: number;      // camera pitch down (drop-follow), fraction of MAX_TILT_RAD
  sway: number;      // fg breeze sway (m at the tip)
  part: number;      // fg parting as the camera passes (m)
  wind: number;      // M4 crop wind strength
  ripple: number;    // T4 water ripple strength
  lead: number;      // lead-drop phase (ch02): 0 none … 1 released
}

export const CALM: Channels = { storm: 0, golden: 0, rain: 0, wet: 0, lens: 0, haze: 0, lightning: 0, dolly: 0, rise: 0, drift: 0, title: 1, focusRock: 0, tilt: 0, sway: 0, part: 0, wind: 0, ripple: 0, lead: 0 };

export type MotionMode = "full" | "reduced" | "off";
export type Phase = "calm" | "approach" | "drops" | "heavy" | "golden";

export interface EngineState {
  ch: Channels;
  progress: number;
  phase: Phase;
  /** pointer in viewport NDC (−1..1, y up) */
  pointer: { x: number; y: number; inside: boolean };
  gyro: { x: number; y: number } | null;
  /** tap-to-focus request in viewport uv (0..1, y down) */
  tap: { u: number; v: number } | null;
  tapFocusM: number | null;
  tapProgress: number;
  /** pending wipe stroke points in viewport uv (y down); consumed by the lens simulation */
  wipe: Array<[number, number]>;
  wipeActive: boolean;
  playing: boolean;
  motion: MotionMode;
  time: number;
  frames: number;
  flash: number;
  ready: boolean;
  /** set to snap springs to their targets on the next frame (seek / reduced motion) */
  snap: boolean;
  error: string | null;
  /** last N frame CPU costs (ms) of the render callback, for the capture harness */
  cpuMs: number[];
  /** live optics/scene numbers for the lab HUD and capture report */
  debug: Record<string, number>;
  /** lab-only diagnostic view: 0 off, 1 masks, 2 normals, 3 wetness */
  debugView: number;
}

export interface Store<T> { state: T; emit(): void; subscribe(fn: () => void): () => void }

export function createStore<T>(state: T): Store<T> {
  const subs = new Set<() => void>();
  return {
    state,
    emit() { subs.forEach((f) => f()); },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}

export function createEngineStore(): Store<EngineState> {
  return createStore<EngineState>({
    ch: { ...CALM }, progress: 0, phase: "calm",
    pointer: { x: 0, y: 0, inside: false }, gyro: null,
    tap: null, tapFocusM: null, tapProgress: 0,
    wipe: [], wipeActive: false,
    playing: true, motion: "full", time: 0, frames: 0, flash: 0,
    ready: false, snap: false, error: null, cpuMs: [], debug: {}, debugView: 0,
  });
}
