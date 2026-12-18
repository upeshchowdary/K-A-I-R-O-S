/**
 * Render pipeline (imperative three.js, owned by <DepthStage>). One frame:
 *   1. scene pass  → sceneRT (linear HDR colour + float depth): bg, fg (solid + soft fringe), title
 *   2. rain pass   → rainRT (premultiplied streaks + splashes, occluded against sceneRT depth)
 *   3. DOF         → half-res prefilter (colour + signed CoC) → golden-angle gather
 *   4. lens        → clear-field ping-pong + droplet heights (MAX blend)
 *   5. final       → DOF composite, rain, lens + lead drop refraction, grade, sRGB + dither → screen
 *                    (or → an offscreen frame; two frames are then mixed by a chapter transition)
 * Scenes live in SceneSlots (meshes + their own uniforms), so several chapters can be resident on the one
 * persistent canvas and a transition can render both. A T4 ripple height field is shared by all slots.
 */
import * as THREE from "three";
import type { SceneAssets } from "./loadScene";
import type { TierSettings } from "./tiers";
import { mulberry32 } from "./math";
import { wideness } from "./view";
import { FULLSCREEN_VERT } from "./shaders/common";
import { LAYER_FRAG, LAYER_VERT } from "./shaders/layer";
import { RAIN_FRAG, RAIN_VERT, SPLASH_FRAG, SPLASH_VERT } from "./shaders/rain";
import { CLEAR_FRAG, DOF_GATHER_FRAG, DOF_PREFILTER_FRAG, DROP_FRAG, DROP_VERT, FINAL_FRAG, RIPPLE_FRAG, TRANSITION_FRAG } from "./shaders/post";

export interface FrameUniforms {
  time: number; dt: number;
  rain: number; wet: number; lens: number; hazeBeta: number;
  stormLand: number; stormSky: number; landWB: [number, number, number];
  golden: number; flash: number; cloudShadow: number; veil: number; rainTime: number; flashPos: { u: number; v: number };
  skyDriftT: number;
  focusM: number; cocDiamPxPerUnit: number; // CoC diameter (full-res px) = K·(1 − s/z)
  dofRadiusHalfPx: number; dofMaxHalfPx: number;
  win: THREE.Vector4; fpx: number;          // tan window of the view; px per unit tan
  gain: [number, number, number]; sat: number; contrast: number; shoulder: number;
  camPos: THREE.Vector3;
  lensDrops: Float32Array; lensDropCount: number;
  lensSegments: Float32Array; lensSegmentCount: number;
  aspect: number; frame: number;
  debugView: number;
  /** chapter effects (all optional; 0 = off) */
  sway?: number; part?: number; riceWind?: number; rippleAmt?: number; swayTime?: number;
  lead?: { x: number; y: number; r: number; a: number; vx: number; vy: number; soft: number } | null;
  /** M5 warp of the photographed drop: centre (image uv, y up), radius (image heights), scale; slide (uv), heal (0..1 release fill) */
  dropWarp?: { x: number; y: number; r: number; scale: number; sx: number; sy: number; heal?: number } | null;
}

export type TransitionKind = "cut" | "drop-follow" | "ripple" | "lens-wipe";
const KIND_ID: Record<TransitionKind, number> = { cut: 0, "drop-follow": 1, ripple: 2, "lens-wipe": 3 };

function sharedUniforms() {
  return {
    uSkyCalm: u<THREE.Texture | null>(null), uSkyStorm: u<THREE.Texture | null>(null),
    uHasCalm: u(0), uHasStorm: u(0), uStormSky: u(0), uTime: u(0),
    uCalmXf: u(new THREE.Vector4(1, 1, 0, 0)), uStormXf: u(new THREE.Vector4(1, 1, 0, 0)),
    uWind: u(new THREE.Vector2(0.0004, 0.0001)), uStormTexel: u(new THREE.Vector2(1 / 2560, 1 / 1670)),
    uStormLand: u(0), uCloudShadow: u(0), uVeil: u(0), uRainTime: u(0), uHorizonV: u(0.5), uFogStorm: u(new THREE.Vector3(0.4, 0.45, 0.5)), uGolden: u(0), uWet: u(0), uHaze: u(0), uFlash: u(0), uEdgeKill: u(0.11),
    uLandWB: u(new THREE.Vector3(1, 1, 1)), uFogColor: u(new THREE.Vector3(0.5, 0.5, 0.5)), uSkyAvg: u(new THREE.Vector3(0.5, 0.5, 0.5)),
    uCamPos: u(new THREE.Vector3()), uFlashColor: u(new THREE.Vector3(0.82, 0.9, 1.08)),
    uFlashDir: u(new THREE.Vector3(0, 0.8, -0.6).normalize()), uSunDir: u(new THREE.Vector3(0.78, 0.3, -0.25).normalize()),
    uSunColor: u(new THREE.Vector3(1.0, 0.7, 0.42)), uFlashPos: u(new THREE.Vector2(0.3, 0.85)),
    uDebug: u(0), uEconomy: u(0), uNear: u(1), uLogRatio: u(1), uSkyDist: u(1e4), uTan: u(new THREE.Vector2(1, 1)),
    uSway: u(0), uSwayTime: u(0), uPart: u(0), uRiceWind: u(0), uRippleAmt: u(0),
    uRipple: u<THREE.Texture | null>(null), uRes: u(new THREE.Vector2(1, 1)),
    uDropWarp: u(new THREE.Vector4(0, 0, 0, 0)), uDropShift: u(new THREE.Vector2()), uDropHeal: u(0), uImgAspect: u(1),
  };
}
type Shared = ReturnType<typeof sharedUniforms>;

/** One resident scene: its layer meshes (in `group`), uniforms and splash sites. */
export class SceneSlot {
  readonly group = new THREE.Group();
  readonly shared: Shared = sharedUniforms();
  splash: THREE.Mesh<THREE.InstancedBufferGeometry, Mat> | null = null;
  rainNear = 0.5; rainFar = 30;
  constructor(readonly assets: SceneAssets, settings: TierSettings, splashMat: Mat) {
    const a = assets, j = a.json, an = a.analysis, S = this.shared;
    const tanY = Math.tan((j.fovYDeg * Math.PI) / 360), aspect = j.width / j.height;
    S.uNear.value = j.depth.nearM;
    S.uLogRatio.value = Math.log(j.depth.farM / j.depth.nearM);
    S.uSkyDist.value = skyDistance(j.depth.farM);
    S.uTan.value.set(tanY * aspect, tanY);
    S.uImgAspect.value = aspect;
    S.uSkyCalm.value = a.sky.calm; S.uSkyStorm.value = a.sky.storm;
    if (a.sky.storm) { const im = a.sky.storm.image as { width: number; height: number }; S.uStormTexel.value.set(1 / im.width, 1 / im.height); }
    S.uHasCalm.value = a.sky.calm ? 1 : 0; S.uHasStorm.value = a.sky.storm ? 1 : 0;
    S.uCalmXf.value.copy(a.sky.calmXf); S.uStormXf.value.copy(a.sky.stormXf);
    S.uSkyAvg.value.set(...an.skyAvg); S.uFogColor.value.set(...an.fogColor);
    S.uFogStorm.value.set(...(a.sky.stormFog ?? an.fogColor));
    S.uHorizonV.value = an.skyHorizonV;

    const segX = aspect >= 1 ? settings.meshSegments : Math.round(settings.meshSegments * aspect);
    const segY = aspect >= 1 ? Math.round(settings.meshSegments / aspect) : settings.meshSegments;
    const geo = new THREE.PlaneGeometry(1, 1, segX, segY);
    const mk = (mode: 0 | 1 | 2, color: THREE.Texture, normals: THREE.Texture, depth: THREE.DataTexture) => {
      const m = new THREE.ShaderMaterial({
        vertexShader: LAYER_VERT, fragmentShader: LAYER_FRAG,
        uniforms: {
          ...S, uMode: u(mode), uColor: u(color), uNormals: u(normals), uMasks: u(a.masks),
          uDepth: u(depth), uDepthSize: u(new THREE.Vector2(depth.image.width, depth.image.height)),
          uGridStep: u(new THREE.Vector2(1 / segX, 1 / segY)),
        },
        depthTest: true, depthWrite: mode !== 2, transparent: mode === 2,
        blending: mode === 0 ? THREE.NoBlending : THREE.CustomBlending,
        blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      });
      const mesh = new THREE.Mesh(geo, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = mode;
      this.group.add(mesh);
    };
    mk(0, a.color.bg, a.normals.bg, a.depth.bg);
    if (a.color.fg && a.normals.fg && a.depth.fg) {
      mk(1, a.color.fg, a.normals.fg, a.depth.fg);
      mk(2, a.color.fg, a.normals.fg, a.depth.fg);
    }
    if (an.splash.count > 0 && wideness(an.z95) < 0.5) { // splashes only read in close shots
      const sg = quadInstanced([-1, -1, 1, -1, -1, 1, 1, 1]);
      sg.setAttribute("aPos", new THREE.InstancedBufferAttribute(an.splash.pos, 3));
      sg.setAttribute("aNrm", new THREE.InstancedBufferAttribute(an.splash.nrm, 3));
      sg.setAttribute("aScale", new THREE.InstancedBufferAttribute(an.splash.scale, 1));
      sg.instanceCount = an.splash.count;
      this.splash = new THREE.Mesh(sg, splashMat);
      this.splash.frustumCulled = false;
    }
    // wide shots: no streaks right in front of the lens (they read as scratches); rain lives further out
    this.rainNear = wideness(an.z95) > 0.5 ? 4 : Math.max(0.35, Math.min(1.2, an.z1 * 0.4));
    this.rainFar = Math.min(45, Math.max(8, (Number.isFinite(an.z95) ? an.z95 : 40) * 1.1));
  }
  dispose(): void {
    const geos = new Set<THREE.BufferGeometry>();
    this.group.children.forEach((c) => { const m = c as THREE.Mesh<THREE.BufferGeometry, Mat>; m.material.dispose(); geos.add(m.geometry); });
    geos.forEach((g) => g.dispose());
    this.group.clear();
    this.splash?.geometry.dispose(); this.splash = null;
  }
}

type Mat = THREE.ShaderMaterial;
const u = <T>(value: T) => ({ value });

function rt(w: number, h: number, o: Partial<THREE.RenderTargetOptions> = {}) {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, ...o,
  });
}

function quadInstanced(corners: number[]): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(new Array((corners.length / 2) * 3).fill(0), 3));
  g.setAttribute("corner", new THREE.Float32BufferAttribute(corners, 2));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  return g;
}

export class DepthPipeline {
  readonly layers = new THREE.Group();
  /** number of live React owners (StrictMode-safe disposal) */
  attached = 0;
  private rainScene = new THREE.Scene();
  private postScene = new THREE.Scene();
  private dropScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh<THREE.PlaneGeometry, Mat>;

  private sceneRT!: THREE.WebGLRenderTarget;
  private rainRT!: THREE.WebGLRenderTarget;
  private halfA!: THREE.WebGLRenderTarget;
  private halfB!: THREE.WebGLRenderTarget;
  private dropRT!: THREE.WebGLRenderTarget;
  private clearA!: THREE.WebGLRenderTarget;
  private clearB!: THREE.WebGLRenderTarget;
  private size = new THREE.Vector2(1, 1);

  /** the lab's single scene (setScene); story mode manages its own slots */
  private slot: SceneSlot | null = null;
  /** global uniforms the post passes share with every slot */
  private flashU = u(0); private flashColorU = u(new THREE.Vector3(0.82, 0.9, 1.08)); private debugU = u(0); private skyAvgU = u(new THREE.Vector3(0.5, 0.5, 0.5));
  private rippleA!: THREE.WebGLRenderTarget; private rippleB!: THREE.WebGLRenderTarget; private rippleMat: Mat;
  private rippleImp: Array<[number, number, number, number]> = [];
  private transA!: THREE.WebGLRenderTarget; private transB!: THREE.WebGLRenderTarget; private transMat: Mat;

  private rainMat: Mat; private rain: THREE.Mesh<THREE.InstancedBufferGeometry, Mat>;
  private splashMat: Mat;
  private dropMat: Mat; private drops: THREE.Mesh<THREE.InstancedBufferGeometry, Mat>;
  private dropAttr: THREE.InstancedBufferAttribute;
  private prefilter: Mat; private gather: Mat; private clear: Mat; private final: Mat;
  private rainCleared = false;
  /** 0 = full; 1–2 = lighter (fewer DoF samples and rain streaks). StoryStage raises it when frames still run long at the lowest DPR. */
  economy: 0 | 1 | 2 = 0;
  private rippleInit = false;
  private clearFieldInit = false;

  constructor(private gl: THREE.WebGLRenderer, public settings: TierSettings) {
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), undefined as unknown as Mat);
    this.quad.frustumCulled = false;
    this.postScene.add(this.quad);
    const post = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });

    // ---- rain
    const rnd = mulberry32(99);
    const seeds = new Float32Array(Math.max(1, settings.rainCount) * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = rnd();
    const rg = quadInstanced([-1, 0, 1, 0, -1, 1, 1, 1]);
    rg.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4));
    rg.instanceCount = settings.rainCount;
    const occl = {
      tDepth: u<THREE.Texture | null>(null), tColor: u<THREE.Texture | null>(null), uRes: u(new THREE.Vector2(1, 1)),
      uNearC: u(0.1), uFarC: u(1e4), uFlash: this.flashU, uSkyAvg: u(new THREE.Vector3(0.5, 0.5, 0.5)), uFlashColor: this.flashColorU,
    };
    // DoubleSide: quads are expanded in screen space (y flips), so their winding is not fixed
    const premult = { side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const;
    this.rainMat = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, ...premult,
      uniforms: {
        ...occl, uTime: u(0), uIntensity: u(0), uShutter: u(1 / 35), uNearD: u(0.5), uFarD: u(30), uGain: u(0.68),
        uFpx: u(1000), uCocK: u(0), uFocus: u(10), uHaze: u(0), uWin: u(new THREE.Vector4(-1, 1, -1, 1)),
        uWind: u(new THREE.Vector3(2.2, 0, 0)),
      },
    });
    this.rain = new THREE.Mesh(rg, this.rainMat);
    this.rain.frustumCulled = false;
    this.rainScene.add(this.rain);
    this.splashMat = new THREE.ShaderMaterial({
      vertexShader: SPLASH_VERT, fragmentShader: SPLASH_FRAG, ...premult,
      uniforms: { ...occl, uTime: this.rainMat.uniforms.uTime!, uIntensity: u(0), uFpx: this.rainMat.uniforms.uFpx!, uCocK: this.rainMat.uniforms.uCocK!, uFocus: this.rainMat.uniforms.uFocus!, uHaze: this.rainMat.uniforms.uHaze!, uShutter: u(1 / 50), uGain: this.rainMat.uniforms.uGain! },
    });

    // ---- lens droplets
    const dg = quadInstanced([-1, -1, 1, -1, -1, 1, 1, 1]);
    this.dropAttr = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, settings.lensDrops * 2) * 4), 4);
    this.dropAttr.setUsage(THREE.DynamicDrawUsage);
    dg.setAttribute("aDrop", this.dropAttr);
    dg.instanceCount = 0;
    this.dropMat = new THREE.ShaderMaterial({
      vertexShader: DROP_VERT, fragmentShader: DROP_FRAG, uniforms: { uAspect: u(1) }, side: THREE.DoubleSide,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.drops = new THREE.Mesh(dg, this.dropMat);
    this.drops.frustumCulled = false;
    this.dropScene.add(this.drops);

    // ---- post
    this.prefilter = post(DOF_PREFILTER_FRAG, { tColor: u(null), tDepth: u(null), uTexel: u(new THREE.Vector2()), uCocK: u(0), uFocus: u(10), uMaxCoc: u(10), uNearC: occl.uNearC, uFarC: occl.uFarC });
    this.gather = post(DOF_GATHER_FRAG, { tHalf: u(null), uTexel: u(new THREE.Vector2()), uRadius: u(0), uSamples: u(settings.dofSamples) });
    this.clear = post(CLEAR_FRAG, { tPrev: u(null), uDecay: u(1), uAspect: u(1), uSegA: u(Array.from({ length: 48 }, () => new THREE.Vector4())), uSegR: u(new Array(48).fill(0)), uSegN: u(0) });
    this.final = post(FINAL_FRAG, {
      tScene: u(null), tDepth: u(null), tDof: u(null), tRain: u(null), tDrops: u(null), tClear: u(null), tHalf: u(null),
      uRes: u(new THREE.Vector2()), uHalfTexel: u(new THREE.Vector2()), uDropTexel: u(new THREE.Vector2()),
      uDofOn: u(0), uCocK: u(0), uFocus: u(10), uMaxCocFull: u(20), uNearC: occl.uNearC, uFarC: occl.uFarC,
      uLens: u(0), uMicro: u(0), uAspect: u(1), uFrame: u(0),
      uGain: u(new THREE.Vector3(1, 1, 1)), uSat: u(1), uContrast: u(0), uShoulder: u(0), uDebug: this.debugU, uFlash: this.flashU, uSkyAvg: this.skyAvgU,
      uLead: u(new THREE.Vector4(0, 0, 0, 0)), uLeadVel: u(new THREE.Vector2()), uLeadSoft: u(0),
    });
    this.rippleMat = post(RIPPLE_FRAG, { tPrev: u(null), uTexel: u(new THREE.Vector2()), uDamp: u(0.985), uAspect: u(1), uImp: u(Array.from({ length: 8 }, () => new THREE.Vector4())), uImpN: u(0) });
    this.transMat = post(TRANSITION_FRAG, { tA: u(null), tB: u(null), tRipple: u(null), uKind: u(0), uT: u(0), uBlur: u(0), uAspect: u(1), uCenter: u(new THREE.Vector2(0.5, 0.5)), uRippleTexel: u(new THREE.Vector2()) });
    this.setSize(2, 2);
  }

  /**
   * Compile every program a frame can use (the post passes, rain, drops, and the given scenes' layers) without
   * blocking: three's compileAsync issues the links and polls KHR_parallel_shader_compile, so the driver compiles
   * on its own threads. On Windows (ANGLE → Direct3D) a first draw with an uncompiled DoF/final program held the
   * browser's GPU thread for 2–4 s, which froze page scrolling as a new chapter came into view.
   */
  async warm(camera: THREE.Camera, objects: THREE.Object3D[] = []): Promise<void> {
    const s = new THREE.Scene();
    const geo = new THREE.PlaneGeometry(1, 1);
    for (const m of [this.prefilter, this.gather, this.clear, this.final, this.rippleMat, this.transMat]) {
      const q = new THREE.Mesh(geo, m); q.frustumCulled = false; s.add(q);
    }
    for (const m of [this.rain, this.drops]) { const c = m.clone(); c.frustumCulled = false; s.add(c); }
    objects.forEach((o) => (o instanceof THREE.Scene ? o.children : [o]).forEach((c) => { const k = c.clone(); k.frustumCulled = false; s.add(k); }));
    try { await this.gl.compileAsync(s, camera); } catch { /* a failed warm-up only means the first draw compiles */ }
    geo.dispose();
  }

  /** Make a resident slot for a scene (story mode keeps several). */
  createSlot(a: SceneAssets): SceneSlot { return new SceneSlot(a, this.settings, this.splashMat); }

  /** Lab: swap the single scene's textures/geometry. The canvas and all render targets stay. */
  setScene(a: SceneAssets): void {
    this.slot?.dispose();
    this.layers.clear();
    this.slot = this.createSlot(a);
    this.layers.add(this.slot.group);
  }

  setSize(w: number, h: number): void {
    w = Math.max(2, Math.floor(w)); h = Math.max(2, Math.floor(h));
    if (this.size.x === w && this.size.y === h && this.sceneRT) return;
    this.size.set(w, h);
    [this.sceneRT, this.rainRT, this.halfA, this.halfB, this.dropRT, this.clearA, this.clearB, this.rippleA, this.rippleB, this.transA, this.transB].forEach((t) => { t?.depthTexture?.dispose(); t?.dispose(); });
    this.sceneRT = rt(w, h, { depthBuffer: true });
    const rs = 0.25; // ripple simulation at quarter resolution
    this.rippleA = rt(Math.ceil(w * rs), Math.ceil(h * rs)); this.rippleB = rt(Math.ceil(w * rs), Math.ceil(h * rs));
    this.transA = rt(w, h, { type: THREE.HalfFloatType }); this.transB = rt(w, h, { type: THREE.HalfFloatType });
    this.rippleInit = false;
    this.sceneRT.depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType);
    this.rainRT = rt(w, h);
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.halfA = rt(hw, hh); this.halfB = rt(hw, hh);
    this.dropRT = rt(hw, hh, { minFilter: THREE.LinearFilter });
    const cs = Math.max(0.06, this.settings.lensSimScale);
    this.clearA = rt(Math.ceil(w * cs), Math.ceil(h * cs), { type: THREE.UnsignedByteType });
    this.clearB = rt(Math.ceil(w * cs), Math.ceil(h * cs), { type: THREE.UnsignedByteType });
    this.rainCleared = false; this.clearFieldInit = false;
  }

  /**
   * Free the frame-sized render targets (≈125 MB at 2160×1350) while the canvas is off screen; the next setSize
   * rebuilds them. Held after the reader scrolled past the film, they pushed a shared-memory laptop GPU over its
   * budget, and the page below then stalled for seconds while the browser evicted.
   */
  releaseTargets(): void {
    if (!this.sceneRT) return;
    [this.sceneRT, this.rainRT, this.halfA, this.halfB, this.dropRT, this.clearA, this.clearB, this.rippleA, this.rippleB, this.transA, this.transB].forEach((t) => { t?.depthTexture?.dispose(); t?.dispose(); });
    this.sceneRT = undefined as unknown as THREE.WebGLRenderTarget;
    this.size.set(0, 0);
  }

  /** Add a ripple impulse (uv y-up, radius in frame heights, signed strength). */
  rippleImpulse(x: number, y: number, r: number, strength: number): void {
    if (this.rippleImp.length < 8) this.rippleImp.push([x, y, r, strength]);
  }

  /** Advance the T4 height field (fixed 120 Hz steps). Call once per frame when ripples are in use. */
  stepRipple(dt: number, aspect: number): void {
    const gl = this.gl;
    if (!this.rippleInit) { for (const t of [this.rippleA, this.rippleB]) { gl.setRenderTarget(t); gl.clear(true, false, false); } this.rippleInit = true; }
    const steps = Math.max(1, Math.min(4, Math.round(dt * 120)));
    const R = this.rippleMat.uniforms;
    R.uTexel!.value.set(1 / this.rippleA.width, 1 / this.rippleA.height); R.uAspect!.value = aspect;
    for (let i = 0; i < steps; i++) {
      const imp = R.uImp!.value as THREE.Vector4[];
      const n = i === 0 ? this.rippleImp.length : 0;
      for (let k = 0; k < n; k++) imp[k]!.set(...this.rippleImp[k]!);
      R.uImpN!.value = n;
      R.tPrev!.value = this.rippleA.texture;
      this.pass(this.rippleMat, this.rippleB);
      [this.rippleA, this.rippleB] = [this.rippleB, this.rippleA];
    }
    this.rippleImp.length = 0;
  }
  get rippleTexture(): THREE.Texture { return this.rippleA.texture; }

  /**
   * Render one frame of a slot. `scene` must contain the slot's group (the lab passes the R3F scene,
   * which also holds the title). `target` = null → screen.
   */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, f: FrameUniforms, slot: SceneSlot | null = this.slot, target?: THREE.WebGLRenderTarget | null): void {
    if (!slot) return;
    const gl = this.gl, S = slot.shared;
    const prevTarget = target === undefined ? gl.getRenderTarget() : target;
    this.flashU.value = f.flash; this.debugU.value = f.debugView; this.skyAvgU.value.copy(S.uSkyAvg.value);
    S.uSway.value = f.sway ?? 0; S.uPart.value = f.part ?? 0; S.uRiceWind.value = f.riceWind ?? 0; S.uSwayTime.value = (f.swayTime ?? f.rainTime) % 1000;
    const dw = f.dropWarp;
    S.uDropWarp.value.set(dw?.x ?? 0, dw?.y ?? 0, dw?.r ?? 0, dw ? dw.scale : 0); S.uDropShift.value.set(dw?.sx ?? 0, dw?.sy ?? 0); S.uDropHeal.value = dw?.heal ?? 0;
    S.uRippleAmt.value = f.rippleAmt ?? 0; S.uRipple.value = this.rippleA.texture; S.uRes.value.set(this.size.x, this.size.y);
    if (slot.splash && slot.splash.parent !== this.rainScene) { this.rainScene.children.filter((c) => c !== this.rain).forEach((c) => this.rainScene.remove(c)); this.rainScene.add(slot.splash); }
    if (!slot.splash) this.rainScene.children.filter((c) => c !== this.rain).forEach((c) => this.rainScene.remove(c));
    gl.setClearColor(0x000000, 0);
    const w = this.size.x, h = this.size.y;

    // ---- shared layer uniforms
    S.uTime.value = f.skyDriftT;
    S.uStormSky.value = f.stormSky; S.uStormLand.value = f.stormLand; S.uLandWB.value.set(...f.landWB);
    S.uCloudShadow.value = f.cloudShadow; S.uVeil.value = f.veil; S.uRainTime.value = f.rainTime % 1000;
    S.uGolden.value = f.golden; S.uWet.value = f.wet; S.uHaze.value = f.hazeBeta; S.uFlash.value = f.flash;
    S.uFlashPos.value.set(f.flashPos.u, 1 - f.flashPos.v);
    S.uFlashDir.value.set(f.flashPos.u * 2 - 1, 0.9, -0.7).normalize();
    S.uCamPos.value.copy(f.camPos);
    S.uEconomy.value = this.economy;
    S.uDebug.value = f.debugView;

    // 1. scene
    gl.setRenderTarget(this.sceneRT);
    gl.clear(true, true, false);
    gl.render(scene, camera);

    // 2. rain + splashes
    const rainOn = f.rain > 0.002 && this.settings.rainCount > 0;
    gl.setRenderTarget(this.rainRT);
    if (rainOn) {
      const r = this.rainMat.uniforms;
      r.tDepth!.value = this.sceneRT.depthTexture; r.tColor!.value = this.sceneRT.texture;
      r.uRes!.value.set(w, h); r.uNearC!.value = camera.near; r.uFarC!.value = camera.far;
      r.uTime!.value = f.time; r.uIntensity!.value = f.rain; r.uFpx!.value = f.fpx;
      r.uNearD!.value = slot.rainNear; r.uFarD!.value = slot.rainFar;
      // drops refract the ambient sky light: under the storm that is the storm horizon light
      r.uSkyAvg!.value.copy(S.uSkyAvg.value).lerp(S.uFogStorm.value, f.stormLand);
      r.uCocK!.value = f.cocDiamPxPerUnit; r.uFocus!.value = f.focusM; r.uWin!.value.copy(f.win);
      this.splashMat.uniforms.uIntensity!.value = Math.min(1, f.rain * 1.1);
      this.rain.geometry.instanceCount = Math.round(this.settings.rainCount * [1, 0.6, 0.4][this.economy]!);
      gl.clear(true, false, false);
      gl.render(this.rainScene, camera);
      this.rainCleared = false;
    } else if (!this.rainCleared) { gl.clear(true, false, false); this.rainCleared = true; }

    // 3. depth of field (half resolution)
    const dofOn = f.dofRadiusHalfPx > 0.6 && this.settings.dofSamples > 0;
    const lensOn = f.lens > 0.001 && this.settings.lensDrops > 0;
    if (dofOn || lensOn) {
      const p = this.prefilter.uniforms;
      p.tColor!.value = this.sceneRT.texture; p.tDepth!.value = this.sceneRT.depthTexture;
      p.uTexel!.value.set(1 / w, 1 / h); p.uCocK!.value = f.cocDiamPxPerUnit / 4; p.uFocus!.value = f.focusM; p.uMaxCoc!.value = f.dofMaxHalfPx;
      this.pass(this.prefilter, this.halfA);
    }
    if (dofOn) {
      const g = this.gather.uniforms;
      g.tHalf!.value = this.halfA.texture; g.uTexel!.value.set(1 / this.halfA.width, 1 / this.halfA.height);
      g.uRadius!.value = f.dofRadiusHalfPx; g.uSamples!.value = Math.max(12, Math.round(this.settings.dofSamples * [1, 0.67, 0.5][this.economy]!));
      this.pass(this.gather, this.halfB);
    }

    // 4. lens: clear field (ping-pong) + droplet heights
    if (lensOn) {
      const c = this.clear.uniforms;
      if (!this.clearFieldInit) { gl.setRenderTarget(this.clearA); gl.clear(true, false, false); gl.setRenderTarget(this.clearB); gl.clear(true, false, false); this.clearFieldInit = true; }
      c.tPrev!.value = this.clearA.texture; c.uDecay!.value = Math.exp(-f.dt / 5); c.uAspect!.value = f.aspect;
      const segs = c.uSegA!.value as THREE.Vector4[], radii = c.uSegR!.value as number[];
      const n = Math.min(48, f.lensSegmentCount);
      for (let i = 0; i < n; i++) { const o = i * 5; segs[i]!.set(f.lensSegments[o]!, f.lensSegments[o + 1]!, f.lensSegments[o + 2]!, f.lensSegments[o + 3]!); radii[i] = f.lensSegments[o + 4]!; }
      c.uSegN!.value = n;
      this.pass(this.clear, this.clearB);
      [this.clearA, this.clearB] = [this.clearB, this.clearA];

      const cnt = Math.min(f.lensDropCount, this.dropAttr.count);
      (this.dropAttr.array as Float32Array).set(f.lensDrops.subarray(0, cnt * 4));
      this.dropAttr.addUpdateRange(0, cnt * 4);
      this.dropAttr.needsUpdate = true;
      this.drops.geometry.instanceCount = cnt;
      this.dropMat.uniforms.uAspect!.value = f.aspect;
      gl.setRenderTarget(this.dropRT);
      gl.clear(true, false, false);
      if (cnt > 0) gl.render(this.dropScene, this.postCam);
    } else this.clearFieldInit = false;

    // 5. final
    const F = this.final.uniforms;
    F.tScene!.value = this.sceneRT.texture; F.tDepth!.value = this.sceneRT.depthTexture; F.tDof!.value = this.halfB.texture;
    F.tRain!.value = this.rainRT.texture; F.tDrops!.value = this.dropRT.texture; F.tClear!.value = this.clearA.texture; F.tHalf!.value = this.halfA.texture;
    F.uRes!.value.set(w, h); F.uHalfTexel!.value.set(1 / this.halfA.width, 1 / this.halfA.height); F.uDropTexel!.value.set(1 / this.dropRT.width, 1 / this.dropRT.height);
    F.uDofOn!.value = dofOn ? 1 : 0; F.uCocK!.value = f.cocDiamPxPerUnit / 2; F.uFocus!.value = f.focusM; F.uMaxCocFull!.value = f.dofMaxHalfPx * 2;
    F.uLens!.value = lensOn ? f.lens : 0; F.uMicro!.value = 0; F.uAspect!.value = f.aspect; F.uFrame!.value = f.frame % 1024;
    F.uGain!.value.set(...f.gain); F.uSat!.value = f.sat; F.uContrast!.value = f.contrast; F.uShoulder!.value = f.shoulder;
    const L = f.lead;
    (F.uLead!.value as THREE.Vector4).set(L?.x ?? 0, L?.y ?? 0, L?.r ?? 0, L?.a ?? 0);
    (F.uLeadVel!.value as THREE.Vector2).set(L?.vx ?? 0, L?.vy ?? 0); F.uLeadSoft!.value = L?.soft ?? 0;
    if (L && L.a > 0.001 && !lensOn && !dofOn) { // the lead drop refracts the half-res copy
      const p = this.prefilter.uniforms;
      p.tColor!.value = this.sceneRT.texture; p.tDepth!.value = this.sceneRT.depthTexture;
      p.uTexel!.value.set(1 / w, 1 / h); p.uCocK!.value = 0; p.uFocus!.value = f.focusM; p.uMaxCoc!.value = 1;
      this.pass(this.prefilter, this.halfA);
    }
    this.pass(this.final, prevTarget);
  }

  /** Offscreen frame targets for a transition. */
  get transitionTargets(): [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] { return [this.transA, this.transB]; }

  /** Mix two finished frames (rendered into transitionTargets) to the screen. */
  composite(kind: TransitionKind, t: number, opts: { blur?: number; center?: [number, number]; aspect: number }): void {
    const T = this.transMat.uniforms;
    T.tA!.value = this.transA.texture; T.tB!.value = this.transB.texture; T.tRipple!.value = this.rippleA.texture;
    T.uKind!.value = KIND_ID[kind]; T.uT!.value = t; T.uBlur!.value = opts.blur ?? 0; T.uAspect!.value = opts.aspect;
    (T.uCenter!.value as THREE.Vector2).set(...(opts.center ?? [0.5, 0.5]));
    (T.uRippleTexel!.value as THREE.Vector2).set(1 / this.rippleA.width, 1 / this.rippleA.height);
    this.pass(this.transMat, null);
  }

  private pass(m: Mat, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.gl.setRenderTarget(target);
    this.gl.render(this.postScene, this.postCam);
  }

  dispose(): void {
    this.slot?.dispose(); this.slot = null; this.layers.clear();
    [this.sceneRT, this.rainRT, this.halfA, this.halfB, this.dropRT, this.clearA, this.clearB, this.rippleA, this.rippleB, this.transA, this.transB].forEach((t) => t?.dispose());
    [this.rainMat, this.splashMat, this.dropMat, this.prefilter, this.gather, this.clear, this.final, this.rippleMat, this.transMat].forEach((m) => m.dispose());
    this.rain.geometry.dispose(); this.drops.geometry.dispose(); this.quad.geometry.dispose();
  }
}

/** Sky sits on a far sphere well beyond the farthest finite depth (parallax there is sub-pixel). */
export function skyDistance(farM: number): number {
  return Math.max(farM * 6, 2000);
}
