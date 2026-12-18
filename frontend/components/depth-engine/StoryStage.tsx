"use client";
/**
 * <StoryStage>: the persistent canvas for several chapters. Every chapter's scene is resident in its own
 * SceneSlot (loaded in story order, ch01 first); the frame shows the active chapter, and around each
 * boundary both chapters are rendered offscreen and mixed by the chapter's transition (drop-follow,
 * ripple, lens-wipe). Per-frame state comes from the transient store; React never re-renders per frame.
 */
/* eslint-disable react-hooks/immutability -- three.js cameras/uniforms are mutable GPU state by design;
   R3F's documented pattern is to mutate them inside useFrame (no React state per frame). */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Store, EngineState, Channels } from "./store";
import type { TierSettings } from "./tiers";
import { stepDpr } from "./tiers";
import { loadScene, quiet, type SceneAssets } from "./loadScene";
import { DepthPipeline, type FrameUniforms, type SceneSlot } from "./pipeline";
import { ChapterRuntime } from "./chapterRuntime";
import { OVERSCAN, imageToViewport, viewportToImage } from "./view";
import { depthAt } from "./analysis";
import { TitlePlane } from "./title";
import { DEFAULT_DROP_R, chapterChannels, followDropState, leadDropState, storyAt, storyLayout, type ChapterConfig, type DropState, type Hint } from "./story";
import { lerp, mulberry32, smoothstep } from "./math";

export interface StoryChapter extends ChapterConfig { fNumber?: number; title?: string; cropX?: number }
export interface StoryStageProps { chapters: StoryChapter[]; store: Store<EngineState>; settings: TierSettings }
/** shared with the engine: how far the pipeline has been lightened after the DPR reached its floor */
interface Economy { level: 0 | 1 | 2 }

export default function StoryStage(props: StoryStageProps) {
  const camera = useMemo(() => {
    const c = new THREE.PerspectiveCamera(50, 1.5, 0.1, 1e5) as THREE.PerspectiveCamera & { manual?: boolean };
    c.manual = true;
    return c;
  }, []);
  // when frames run long the DPR may step down to 0.75 (a softer picture beats a stuttering one; ch02 is
  // mostly bokeh, where it does not show) and climbs back as soon as the frame rate recovers
  const max = props.settings.dprMax, scale = props.settings.renderScale, floor = Math.max(0.75, Math.min(1, scale) - 0.25);
  const [dpr, setDpr] = useState(() => Math.min(max, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1) * scale);
  // past the DPR floor, lighten the pipeline instead (fewer DoF samples and rain streaks); recover in the reverse order
  const econ = useMemo<Economy>(() => ({ level: 0 }), []);
  const dprNow = useRef(dpr);
  const decline = () => {
    const n = stepDpr(dprNow.current, max, -1, floor);
    if (n < dprNow.current) { dprNow.current = n; setDpr(n); } else if (econ.level < 2) econ.level = (econ.level + 1) as Economy["level"];
  };
  const incline = () => {
    if (econ.level > 0) { econ.level = (econ.level - 1) as Economy["level"]; return; }
    const n = stepDpr(dprNow.current, Math.min(max, window.devicePixelRatio || 1) * scale, 1, floor);
    dprNow.current = n; setDpr(n);
  };
  return (
    <Canvas camera={camera} dpr={dpr} frameloop="demand" flat linear
      gl={{ antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" }}
      style={{ position: "absolute", inset: 0 }} aria-hidden="true" tabIndex={-1}>
      <PerformanceMonitor
        onDecline={decline} onIncline={incline} flipflops={4} />
      <StoryEngine {...props} econ={econ} />
    </Canvas>
  );
}

interface Resident {
  assets: SceneAssets; slot: SceneSlot; runtime: ChapterRuntime; scene: THREE.Scene;
  title: TitlePlane | null; drop: Hint | null; tip: Hint | null;
}

function hint(a: SceneAssets, id: string): Hint | null {
  const h = a.json.focusHints.find((x) => x.id === id);
  return h ? { u: h.u, v: h.v, r: h.r } : null;
}

function StoryEngine({ chapters, store, settings, econ }: StoryStageProps & { econ: Economy }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const viewportDpr = useThree((s) => s.viewport.dpr);
  const invalidate = useThree((s) => s.invalidate);
  const setFrameloop = useThree((s) => s.setFrameloop);
  const pipeline = useMemo(() => new DepthPipeline(gl, settings), [gl, settings]);
  const lay = useMemo(() => storyLayout(chapters), [chapters]);
  const res = useRef<Array<Resident | null>>([]);

  // StrictMode-safe disposal (see DepthStage)
  useEffect(() => {
    pipeline.attached++;
    const resident = res;
    return () => {
      pipeline.attached--;
      setTimeout(() => {
        if (pipeline.attached !== 0) return;
        resident.current.forEach((r) => { r?.slot.dispose(); r?.title?.dispose(); r?.assets.dispose(); });
        resident.current = [];
        pipeline.dispose();
      }, 0);
    };
  }, [pipeline]);

  // ---- load chapters in story order (ch01 first so it paints soonest)
  useEffect(() => {
    let dead = false;
    const dpr = Math.max(viewportDpr, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1, 1.65);
    // phones are capped: 4K plates for three chapters stall mobile data and can exhaust GPU memory
    const needed = Math.min(settings.sceneMaxPx ?? Infinity, Math.max(size.width, size.height * 1.5) * dpr * OVERSCAN);
    const loadOne = async (i: number) => {
      if (res.current[i] || dead) return;
      const c = chapters[i]!;
      try {
        const a = await loadScene(c.sceneId, { neededWidthPx: needed, splashCount: settings.splashCount, renderer: gl, deferToQuiet: i > 0 });
        if (dead) { a.dispose(); return; }
        const slot = pipeline.createSlot(a);
        const scene = new THREE.Scene();
        scene.add(slot.group);
        const title = c.title3d && c.title ? new TitlePlane(a, c.title, Math.min(8, gl.capabilities.getMaxAnisotropy())) : null;
        if (title) scene.add(title.mesh);
        // compile this chapter's programs (and, with the first, the post passes) off the GPU thread before it can draw
        if (i > 0) await quiet(); // a later chapter compiles only while the reader is not scrolling
        if (dead) { slot.dispose(); title?.dispose(); a.dispose(); return; }
        performance.mark(`scene ${c.sceneId} warm`);
        await pipeline.warm(camera, slot.splash ? [scene, slot.splash] : [scene]);
        performance.mark(`scene ${c.sceneId} warmed`);
        if (dead) { slot.dispose(); title?.dispose(); a.dispose(); return; }
        res.current[i] = { assets: a, slot, runtime: new ChapterRuntime(a, settings), scene, title, drop: hint(a, "drop"), tip: hint(a, "tip") };
        store.state.debug[`loaded_${c.id}`] = 1;
        if (i === 0 && !store.state.ready) { store.state.ready = true; }
        store.emit();
        invalidate();
      } catch (e) {
        // a chapter whose scene is not built yet keeps its poster (DOM); the story still runs
        store.state.debug[`missing_${c.id}`] = 1;
        store.emit();
        if (i === 0) { store.state.error = e instanceof Error ? e.message : String(e); store.emit(); }
      }
    };
    (async () => {
      if (chapters.length > 0) await loadOne(0);
      if (chapters.length > 1 && !dead) {
        await Promise.all(chapters.slice(1).map((_, idx) => loadOne(idx + 1)));
      }
    })();
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per pipeline / chapter list
  }, [pipeline, chapters]);

  // ---- off-screen / hidden → stop the loop
  useEffect(() => {
    const el = gl.domElement;
    let visible = true;
    const apply = () => setFrameloop(visible && !document.hidden ? "demand" : "never");
    // off screen by more than a screen: give the frame-sized targets back to the GPU (rebuilt on the next frame)
    let freeT: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting; apply(); clearTimeout(freeT);
      if (visible) invalidate(); else freeT = setTimeout(() => { if (!visible) pipeline.releaseTargets(); }, 1200);
    });
    io.observe(el);
    const onVis = () => { apply(); if (!document.hidden) invalidate(); };
    document.addEventListener("visibilitychange", onVis);
    const unsub = store.subscribe(() => invalidate());
    return () => { clearTimeout(freeT); io.disconnect(); document.removeEventListener("visibilitychange", onVis); unsub(); };
  }, [gl, setFrameloop, invalidate, store, pipeline]);

  // ---- pointer: look-around, tap-to-focus (T2), ripples on the water (T4)
  const ripplePointer = useRef<Array<[number, number, number]>>([]);
  useEffect(() => {
    const el = gl.domElement;
    let down: { x: number; y: number; t: number } | null = null;
    let last: { u: number; v: number; t: number } | null = null;
    const uvOf = (e: PointerEvent) => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] as const; };
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; invalidate(); };
    const onMove = (e: PointerEvent) => {
      const [u, v] = uvOf(e), now = performance.now();
      if (e.pointerType === "mouse") { store.state.pointer.x = u * 2 - 1; store.state.pointer.y = 1 - v * 2; store.state.pointer.inside = true; }
      // touch: a sideways swipe looks around (vertical swipes stay the page's scroll: touch-action pan-y)
      else if (down) { store.state.pointer.x = Math.max(-1, Math.min(1, (e.clientX - down.x) / (el.clientWidth * 0.35))); store.state.pointer.y = 0; store.state.pointer.inside = true; }
      if (last) {
        const sp = Math.hypot(u - last.u, v - last.v) / Math.max(1, now - last.t) * 1000; // uv / s
        if (sp > 0.15) ripplePointer.current.push([u, 1 - v, Math.min(1, sp / 2)]);
      }
      last = { u, v, t: now };
      invalidate();
    };
    const onUp = (e: PointerEvent) => {
      const d = down; down = null; if (e.pointerType !== "mouse") store.state.pointer.inside = false; if (!d) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8 && performance.now() - d.t < 450) {
        const [u, v] = uvOf(e);
        store.state.tap = { u, v };
        ripplePointer.current.push([u, 1 - v, 1.4]);
      }
      invalidate();
    };
    // the browser took the gesture for scrolling: not a tap
    const onCancel = () => { down = null; last = null; store.state.pointer.inside = false; invalidate(); };
    const onLeave = () => { store.state.pointer.inside = false; last = null; invalidate(); };
    el.addEventListener("pointerdown", onDown); el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp); el.addEventListener("pointercancel", onCancel); el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointerdown", onDown); el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp); el.removeEventListener("pointercancel", onCancel); el.removeEventListener("pointerleave", onLeave);
    };
  }, [gl, store, invalidate]);

  const size2 = useMemo(() => new THREE.Vector2(), []);
  const rnd = useMemo(() => mulberry32(5), []);
  const rippleArmed = useRef(true);

  useFrame((_, delta) => {
    pipeline.economy = econ.level;
    const s = store.state;
    const t0 = performance.now();
    const full = s.motion === "full";
    const dt = Math.min(delta, 1 / 20);
    const animDt = s.playing && full ? dt : 0;
    s.time += animDt;
    if (s.snap) { res.current.forEach((r) => r?.runtime.snap()); s.snap = false; }
    gl.getDrawingBufferSize(size2);
    pipeline.setSize(size2.x, size2.y);
    const viewAspect = size.width / Math.max(1, size.height);
    const st = storyAt(s.progress, chapters, lay);
    if (s.debug.chapter !== st.index) { s.debug.chapter = st.index; store.emit(); }

    /** viewport-space lead drop of a resident chapter at lead phase `lead` (uv y-up for the shader) */
    const leadFor = (r: Resident, lead: number): DropState | null => {
      if (!r.drop || !r.runtime.win) return null;
      const w = r.runtime.win;
      const ds = leadDropState(lead, r.drop, r.tip);
      const p = imageToViewport(w, ds.u, ds.v);
      const k = w.fullH / w.h; // image-height fraction → frame heights
      return { u: p.u, v: p.v, r: ds.r * k, vu: (ds.vu * w.fullW) / w.w, vv: (ds.vv * w.fullH) / w.h };
    };

    const frame = (i: number, mod: (ch: Channels) => void, lead: { d: DropState; a: number; soft: number } | null, warp: FrameUniforms["dropWarp"] = null) => {
      const r = res.current[i]; if (!r) return null;
      const c = chapters[i]!;
      const win = r.runtime.setView(viewAspect, { cx: c.cropX ?? 0.5, cy: c.cropY ?? 0.5, zoom: c.zoom ?? 1 });
      const ch = chapterChannels(i, s.progress, chapters, lay);
      mod(ch);
      const an = r.assets.analysis;
      // tap-to-focus (T2) in close chapters (offset slightly for forward camera dolly on near objects)
      if (s.tap && i === st.index) {
        const img = viewportToImage(win, s.tap.u, s.tap.v);
        const z = depthAt(an.grid, img.u, img.v);
        const nearAdj = Number.isFinite(z) && z < 1.5 ? Math.max(r.assets.json.depth.nearM * 0.85, z - 0.014) : z;
        s.tapFocusM = Number.isFinite(nearAdj) ? Math.max(nearAdj, r.assets.json.depth.nearM * 0.85) : an.z95;
        s.tapProgress = s.progress; s.tap = null;
      }
      if (s.tapFocusM !== null && Math.abs(s.progress - s.tapProgress) > 0.03) s.tapFocusM = null;
      const dropZ = r.drop ? depthAt(an.grid, r.drop.u, r.drop.v) : an.z5;
      const dropSharpZ = Number.isFinite(dropZ) ? Math.max(r.assets.json.depth.nearM * 0.85, dropZ - 0.014) : an.z5;
      const midAirRain = i === 0 && ch.rain > 0.7 && ch.tilt < -0.22 && ch.focusRock < 0.7;
      const ends: [number, number] =
        c.focus === "title-rock" ? [midAirRain ? 0.46 : an.title.z, an.rockM]
        : c.focus === "far-drop" ? [Math.max(an.z95, dropSharpZ * 3.5), dropSharpZ]
        : [an.z5 * 1.15, an.zMed * 0.85];
      r.title?.layout(win, size2.y);
      r.title?.update(ch.title, ch.haze);
      const out = r.runtime.frameUniforms(camera, size2, {
        ch, time: s.time, dt, animDt, full, playing: s.playing, progress: s.progress,
        look: s.gyro ?? (s.pointer.inside && full ? s.pointer : { x: 0, y: 0 }),
        focusOverrideM: i === st.index ? s.tapFocusM : null, focusEnds: ends, fNumber: midAirRain ? 0.90 : c.focus === "mid-near" ? 6.4 : c.fNumber,
        wipe: [], debugView: s.debugView,
        extra: { lead: lead ? { x: lead.d.u, y: 1 - lead.d.v, r: lead.d.r, a: lead.a, vx: lead.d.vu, vy: -lead.d.vv, soft: lead.soft } : null, dropWarp: warp },
      });
      return { r, out, ch };
    };

    // ch02's own lead drop (M5): swells, slides along blade, then heals the leaf spot cleanly before/during release
    const warpOf = (i: number, ch: Channels): FrameUniforms["dropWarp"] => {
      const r = res.current[i];
      if (!r || !chapters[i]!.leadDrop || !r.drop) return null;
      const r0 = r.drop.r ?? DEFAULT_DROP_R;
      const ds = leadDropState(ch.lead, r.drop, r.tip);
      const released = smoothstep(0.76, 0.90, ch.lead);
      return {
        x: r.drop.u, y: 1 - r.drop.v, r: r0,
        scale: ds.r / r0 + (1 - ds.r / r0) * released,
        sx: (ds.u - r.drop.u) * (1 - released) * 0.55,
        sy: -(ds.v - r.drop.v) * (1 - released) * 0.55,
        heal: released,
      };
    };

    // Falling refractive droplet once ch02's drop detaches from the leaf tip (ch.lead >= 0.82)
    const fallDropOf = (i: number, ch: Channels): { d: DropState; a: number; soft: number } | null => {
      const r = res.current[i];
      if (!r || !chapters[i]!.leadDrop || !r.drop || ch.lead < 0.82) return null;
      const base = leadFor(r, 0.82);
      if (!base) return null;
      const t = smoothstep(0.82, 1, ch.lead);
      const y = base.v + 0.04 + t * t * 0.30;
      return { d: { u: base.u, v: y, r: base.r * lerp(0.55, 0.38, t), vu: 0, vv: lerp(0.018, 0.042, t) }, a: smoothstep(0.82, 0.89, ch.lead), soft: 0 };
    };

    // Hero falling raindrop in ch01 once camera tilts up into the storm rain
    const ch01DropOf = (i: number, ch: Channels): { d: DropState; a: number; soft: number } | null => {
      if (i !== 0 || ch.rain < 0.75) return null;
      const b = res.current[1];
      const target = b ? leadFor(b, 0.05) : null;
      const tu = target?.u ?? 0.45, tr = target?.r ?? 0.04;
      const k = smoothstep(-0.32, -0.82, ch.tilt);
      const dive = smoothstep(0.68, 0.99, ch.dolly);
      const a = Math.max(k, dive);
      if (a <= 0.01) return null;
      const u = lerp(0.5, tu, dive * 0.45);
      const v = lerp(0.12, 0.44, dive);
      const r = tr * lerp(0.18, 0.34, Math.max(k * 0.45, dive));
      return { d: { u, v, r, vu: 0, vv: lerp(0.024, 0.036, dive) }, a, soft: 0 };
    };

    let moving = false, animated = false, rippleOn = false;
    const tr = st.transition;
    const syncStore = (ch: Channels) => {
      Object.assign(s.ch, ch);
      s.phase = ch.golden > 0.4 ? "golden" : ch.rain > 0.65 ? "heavy" : ch.wet > 0.2 || ch.rain > 0.1 ? "drops" : ch.storm > 0.15 ? "approach" : "calm";
    };
    if (!tr) {
      const i = st.index;
      const ch0 = chapterChannels(i, s.progress, chapters, lay);
      syncStore(ch0);
      const res0 = frame(i, () => {}, i === 0 ? ch01DropOf(i, ch0) : fallDropOf(i, ch0), warpOf(i, ch0));
      if (!res0) { gl.setRenderTarget(null); gl.setClearColor(0x0b0f0c, 1); gl.clear(); }
      else {
        if (res0.ch.ripple > 0.001) rippleOn = true;
        if (rippleOn) stepRipples(res0.ch.rain, res0.out.f.aspect);
        pipeline.render(res0.r.scene, camera, res0.out.f, res0.r.slot, null);
        moving = res0.out.moving; animated = res0.out.animated;
      }
    } else {
      const A = res.current[tr.from], B = res.current[tr.to];
      const kind = full ? tr.kind : "cut";
      if (!A || !B) {
        const only = A ? tr.from : tr.to;
        const r = frame(only, () => {}, null);
        if (r) { syncStore(r.ch); pipeline.render(r.r.scene, camera, r.out.f, r.r.slot, null); }
      } else {
        const [ta, tb] = pipeline.transitionTargets;
        let blur = 0, center: [number, number] = [0.5, 0.5];
        let leadA: { d: DropState; a: number; soft: number } | null = null;
        const chA = chapterChannels(tr.from, s.progress, chapters, lay);
        const chB = chapterChannels(tr.to, s.progress, chapters, lay);
        syncStore(tr.t < 0.5 ? chA : chB);
        if (tr.kind === "drop-follow") {
          // B's lead drop is the target: the hero raindrop zooms & falls from sky onto ch02's leaf drop at t = 0.5
          const target = leadFor(B, chB.lead);
          if (target) {
            center = [target.u, 1 - target.v];
            const fd = followDropState(tr.t, target);
            // Smoothly continue from ch01's falling drop height & keep drop compact while cross-fading onto ch02 leaf
            const uStart = lerp(0.5, target.u, 0.45);
            const vStart = 0.44;
            const k = smoothstep(0, 0.45, tr.t);
            const v = lerp(vStart, target.v, k);
            const u = lerp(uStart, target.u, k);
            const r = target.r * lerp(0.18, 0.38, k);
            const dropFade = 1 - smoothstep(0.24, 0.44, tr.t);
            leadA = tr.t < 0.46 ? { d: { ...fd, u, v, r, vv: lerp(0.036, 0.012, k) }, a: dropFade, soft: 0 } : null;
          }
          blur = Math.sin(Math.PI * tr.t) * 0.007;
        } else if (tr.kind === "ripple") {
          center = [0.54, 0.30];
          const fall = fallDropOf(tr.from, chA);
          if (fall && tr.t < 0.45) {
            const k = smoothstep(0, 0.45, tr.t);
            leadA = { d: { ...fall.d, v: fall.d.v + k * 0.25 }, a: 1 - smoothstep(0.32, 0.45, tr.t), soft: 0 };
          }
          if (tr.t > 0.28 && rippleArmed.current) {
            pipeline.rippleImpulse(center[0], center[1], 0.022, 1.8);
            pipeline.rippleImpulse(center[0] + 0.03, center[1] - 0.02, 0.014, 1.1);
            rippleArmed.current = false;
          }
          blur = Math.sin(Math.PI * tr.t) * 0.015;
          rippleOn = true;
        }
        if (tr.t <= 0.02) rippleArmed.current = true;
        const ra = frame(tr.from, (ch) => {
          if (tr.kind === "drop-follow") ch.tilt = Math.min(1, ch.tilt + tr.t * 0.85);
          if (tr.kind === "ripple") ch.tilt = Math.min(1, ch.tilt + tr.t * 0.75);
        }, leadA, warpOf(tr.from, chA));
        if (rippleOn) stepRipples(0, ra?.out.f.aspect ?? viewAspect);
        if (ra) pipeline.render(ra.r.scene, camera, ra.out.f, ra.r.slot, ta);
        const rb = frame(tr.to, (ch) => {
          if (tr.kind === "drop-follow") {
            ch.tilt = Math.max(0, 1 - tr.t * 2) * 0.35;
            ch.sway += Math.sin(Math.PI * Math.max(0, tr.t - 0.4) / 0.6) * 0.0028;
          }
          if (tr.kind === "ripple") ch.tilt = Math.max(0, 1 - tr.t * 1.8) * 0.3;
        }, null, warpOf(tr.to, chB));
        if (rb) pipeline.render(rb.r.scene, camera, rb.out.f, rb.r.slot, tb);
        pipeline.composite(kind, tr.t, { blur, center, aspect: viewAspect });
        moving = true; animated = true;
      }
    }
    s.frames++;
    if (moving || animated || rippleOn) invalidate();
    const cpu = performance.now() - t0;
    s.cpuMs.push(cpu); if (s.cpuMs.length > 600) s.cpuMs.shift();

    function stepRipples(rain: number, aspect: number) {
      // pointer drags and taps, plus a few raindrops landing on the water
      for (const [u, v, k] of ripplePointer.current.splice(0)) pipeline.rippleImpulse(u, v, 0.008, 0.35 * k);
      // a light drizzle on the water (impulses only: streaks would read as overlay lines this close)
      if (full && s.playing && rnd() < dt * 22 * Math.max(rain, 0.45)) pipeline.rippleImpulse(rnd(), rnd() * 0.48, 0.0045, 0.3);
      pipeline.stepRipple(animDt || dt, aspect);
    }
  }, 1);

  return null;
}
