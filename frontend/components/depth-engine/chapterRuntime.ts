/**
 * Per-scene runtime: everything that turns scroll channels into one frame's uniforms for a resident
 * scene — critically damped camera springs, focus pulls, thin-lens optics, lightning, lens drops and the
 * grade. Used by the lab (one scene) and the story preview (one runtime per chapter).
 */
import * as THREE from "three";
import type { SceneAssets } from "./loadScene";
import type { TierSettings } from "./tiers";
import type { Channels } from "./store";
import type { FrameUniforms } from "./pipeline";
import { skyDistance } from "./pipeline";
import { OVERSCAN, moveBudget, photoHeightPx, pxPerTan, viewWindow, wideness, type ViewWindow } from "./view";
import { cocScaleMm, focalLengthMm, lerp, mmToPx, omegaFromHalfLife, springStep, whiteBalanceGains, type Spring } from "./math";
import { Lightning } from "./lightning";
import { LensSim } from "./lensSim";

export interface RuntimeInput {
  ch: Channels;
  time: number;          // animation clock (s)
  dt: number;            // real frame delta (s), clamped
  animDt: number;        // dt while playing in full motion, else 0
  full: boolean;         // full motion (false: reduced / off → no springs, rain, lens, lightning)
  playing: boolean;
  progress: number;      // story progress (drives bounded sky drift)
  look: { x: number; y: number };
  focusOverrideM: number | null;
  focusEnds: [number, number]; // scripted focus: log-lerp a → b by ch.focusRock
  fNumber?: number;
  wipe: Array<[number, number]>;
  debugView: number;
  extra?: Partial<FrameUniforms>;
}

export interface RuntimeOutput { f: FrameUniforms; moving: boolean; animated: boolean; focusM: number; kPx: number; radiusHalf: number; drops: number }

const sp = (x = 0): Spring => ({ x, v: 0 });
const WB_STORM = whiteBalanceGains(6500, 7400), WB_GOLD = whiteBalanceGains(6500, 5200), WB_LAND = whiteBalanceGains(6500, 8400);
/** camera pitch at |tilt| = 1 (~6.3° when zoomed with ample sky overscan) */
export const MAX_TILT_RAD = 0.095;

export class ChapterRuntime {
  win: ViewWindow | null = null;
  readonly lightning = new Lightning(7);
  private lens: LensSim | null = null;
  private lensBuf: Float32Array;
  private springs = { dolly: sp(), rise: sp(), drift: sp(), lookX: sp(), lookY: sp(), tilt: sp(), logFocus: sp(Math.log(10)) };
  private camPos = new THREE.Vector3();
  private winVec = new THREE.Vector4();
  private maxTilt = MAX_TILT_RAD;
  primed = false;
  frame = 0;

  constructor(readonly assets: SceneAssets, readonly settings: TierSettings) {
    this.lensBuf = new Float32Array(Math.max(4, settings.lensDrops * 2 * 4));
  }

  setView(viewAspect: number, crop: { cx: number; cy: number; zoom?: number }): ViewWindow {
    const j = this.assets.json;
    const z = crop.zoom ?? 1;
    this.maxTilt = MAX_TILT_RAD * (1 + Math.max(0, z - 1) * 3.2);
    this.win = viewWindow(j.width / j.height, j.fovYDeg, viewAspect, crop.cx, crop.cy, OVERSCAN * z);
    return this.win;
  }

  /** Configure the shared camera for this scene (projection is per scene: fov, aspect, view offset). */
  applyCamera(camera: THREE.PerspectiveCamera): void {
    const j = this.assets.json, win = this.win; if (!win) return;
    camera.fov = j.fovYDeg;
    camera.aspect = j.width / j.height;
    camera.near = Math.max(0.01, j.depth.nearM * 0.3);
    camera.far = skyDistance(j.depth.farM) * 1.6;
    camera.setViewOffset(win.fullW, win.fullH, win.x, win.y, win.w, win.h);
    camera.updateProjectionMatrix();
  }

  frameUniforms(camera: THREE.PerspectiveCamera, size: THREE.Vector2, inp: RuntimeInput): RuntimeOutput {
    const win = this.win!, an = this.assets.analysis, j = this.assets.json, ch = inp.ch, s = this.springs;
    this.frame++;
    const budget = moveBudget(an.zMed, an.z5);
    const w = omegaFromHalfLife(0.22), wl = omegaFromHalfLife(0.35);
    const step = (spr: Spring, target: number, om: number) => { const r = inp.full && this.primed ? springStep(spr, target, om, inp.dt) : { x: target, v: 0 }; spr.x = r.x; spr.v = r.v; return r.x; };
    const dolly = step(s.dolly, ch.dolly * budget.dolly, w);
    const rise = step(s.rise, ch.rise * budget.lateral, w);
    const drift = step(s.drift, ch.drift * budget.lateral, w);
    const lx = step(s.lookX, inp.look.x * budget.look, wl);
    const ly = step(s.lookY, inp.look.y * budget.look * 0.6, wl);
    const tilt = step(s.tilt, ch.tilt * this.maxTilt, w);
    this.applyCamera(camera);
    camera.position.set(drift + lx, rise + ly, -dolly);
    camera.rotation.set(-tilt, 0, 0);
    camera.updateMatrixWorld();
    this.camPos.copy(camera.position);

    const [fa, fb] = inp.focusEnds;
    const scripted = Math.exp(lerp(Math.log(fa), Math.log(fb), ch.focusRock));
    const focusM = Math.exp(step(s.logFocus, Math.log(inp.focusOverrideM ?? scripted), omegaFromHalfLife(0.28)));

    const fMm = focalLengthMm(j.fovYDeg);
    const wide = wideness(an.z95);
    const kMm = cocScaleMm(focusM, fMm, inp.fNumber ?? (wide > 0.5 ? 8 : 4));
    const kPx = mmToPx(kMm, photoHeightPx(win, size.y)); // CoC diameter, full-res px, at z = ∞
    const maxHalf = this.settings.dofMaxPx * (size.y / 1080);
    const zNear = Math.max(an.z1, j.depth.nearM);
    const radiusHalf = Math.min(maxHalf, Math.max(Math.abs(kPx * (1 - focusM / zNear)), Math.abs(kPx)) / 4);

    const flash = inp.full ? this.lightning.update(inp.time, ch.lightning > 0.5 && ch.rain > 0.5) : 0;
    if (!this.lens) this.lens = new LensSim(win.w / win.h, this.settings.lensDrops, this.settings.lensTrails);
    this.lens.aspect = win.w / win.h;
    // lens drops only in close scenes: on a wide f/8 landscape they read as beads, not water
    const lensIntensity = inp.full ? ch.lens * (1 - wide) : 0;
    if (inp.full && (inp.playing || inp.wipe.length)) this.lens.step(inp.playing ? inp.animDt : inp.dt, inp.playing ? lensIntensity : 0, inp.wipe);
    if (!inp.full) this.lens.clear();
    const nDrops = this.lens.instances(this.lensBuf);

    const g = Math.pow(2, -0.25 * ch.storm + 0.06 * ch.golden); // the land gets another −0.55 EV in the layer shader
    const gain = [0, 1, 2].map((i) => g * lerp(1, WB_STORM[i]!, ch.storm) * lerp(1, WB_GOLD[i]!, ch.golden)) as [number, number, number];
    this.winVec.set(win.tan.xMin, win.tan.xMax, win.tan.yMin, win.tan.yMax);
    const f: FrameUniforms = {
      time: inp.time, dt: inp.animDt,
      rain: inp.full ? ch.rain * lerp(1, 0.85, wide) : 0, wet: ch.wet, lens: lensIntensity, hazeBeta: ch.haze,
      cloudShadow: ch.storm * (1 - 0.4 * ch.rain), veil: ch.rain * wide, rainTime: inp.time,
      stormLand: ch.storm, stormSky: ch.storm, landWB: [0, 1, 2].map((i) => lerp(1, WB_LAND[i]!, ch.storm)) as [number, number, number],
      golden: ch.golden, flash, flashPos: this.lightning.pos,
      skyDriftT: inp.progress * 30 + 20 * Math.tanh(inp.time / 20),
      focusM, cocDiamPxPerUnit: kPx, dofRadiusHalfPx: radiusHalf, dofMaxHalfPx: maxHalf,
      win: this.winVec, fpx: pxPerTan(win, size.y),
      gain, sat: 1 - 0.12 * ch.storm + 0.06 * ch.golden, contrast: 0.04 * ch.storm + 0.05 * ch.golden,
      shoulder: Math.min(1, flash * 2 + ch.golden * 0.6),
      camPos: this.camPos,
      lensDrops: this.lensBuf, lensDropCount: nDrops, lensSegments: this.lens.segments, lensSegmentCount: this.lens.segmentCount,
      aspect: win.w / win.h, frame: this.frame, debugView: inp.debugView,
      sway: ch.sway, part: ch.part, riceWind: ch.wind, rippleAmt: ch.ripple, swayTime: inp.time,
      ...inp.extra,
    };
    this.primed = true;
    const moving = Object.values(s).reduce((a, x) => a + Math.abs(x.v), 0) > 1e-4;
    const animated = inp.playing && inp.full && (
      ch.rain > 0.002 || ch.lens > 0.002 || nDrops > 0 || flash > 0.001 || ch.sway > 0.001 || ch.wind > 0.001 || ch.ripple > 0.001 ||
      (j.skyPlates !== undefined && (ch.storm > 0.01 || inp.time < 120)));
    return { f, moving, animated, focusM, kPx, radiusHalf, drops: nDrops };
  }

  snap(): void { this.primed = false; }
}
