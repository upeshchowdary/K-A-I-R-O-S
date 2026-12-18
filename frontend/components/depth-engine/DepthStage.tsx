"use client";
/**
 * <DepthStage>: ONE persistent WebGL2 canvas for 2.5D scenes. Changing `sceneId` swaps textures and
 * geometry inside the same canvas (never remounted). frameloop="demand": frames are requested only while
 * something moves (scroll, springs, rain, lens, lightning) and stop when the canvas is off-screen or the
 * tab is hidden. All per-frame state is read from the transient store — no React render per frame.
 */
/* eslint-disable react-hooks/immutability -- three.js cameras/uniforms are mutable GPU state by design;
   R3F's documented pattern is to mutate them inside useFrame (no React state per frame). */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Store, EngineState } from "./store";
import type { TierSettings } from "./tiers";
import { stepDpr } from "./tiers";
import { loadScene, type SceneAssets } from "./loadScene";
import { DepthPipeline } from "./pipeline";
import { OVERSCAN, viewWindow, viewportToImage, type ViewWindow } from "./view";
import { depthAt } from "./analysis";
import { ChapterRuntime } from "./chapterRuntime";


export interface DepthStageProps {
  sceneId: string;
  store: Store<EngineState>;
  settings: TierSettings;
  /** crop centre in image uv (top-left), used when the viewport aspect differs from the photo */
  crop?: { cx: number; cy: number };
  /** aperture; default f/8 for wide landscapes, f/4 for close scenes */
  fNumber?: number;
  title?: string;
  onReady?: (a: SceneAssets) => void;
  onError?: (e: Error) => void;
}

export default function DepthStage(props: DepthStageProps) {
  const camera = useMemo(() => {
    const c = new THREE.PerspectiveCamera(50, 1.5, 0.1, 1e5) as THREE.PerspectiveCamera & { manual?: boolean };
    c.manual = true; // the engine owns aspect/projection (off-axis view window)
    return c;
  }, []);
  const max = props.settings.dprMax;
  const scale = props.settings.renderScale, floor = Math.min(1, scale);
  const [dpr, setDpr] = useState(() => Math.min(max, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1) * scale);
  return (
    <Canvas
      camera={camera}
      dpr={dpr}
      frameloop="demand"
      flat
      linear
      gl={{ antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" }}
      style={{ position: "absolute", inset: 0 }}
      aria-hidden="true"
      tabIndex={-1}
    >
      <PerformanceMonitor
        onDecline={() => setDpr((d) => stepDpr(d, max, -1, floor))}
        onIncline={() => setDpr((d) => stepDpr(d, Math.min(max, window.devicePixelRatio || 1) * scale, 1, floor))}
        flipflops={4}
      />
      <Engine {...props} />
    </Canvas>
  );
}


function Engine({ sceneId, store, settings, crop = { cx: 0.5, cy: 0.5 }, fNumber, title, onReady, onError }: DepthStageProps) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const viewportDpr = useThree((s) => s.viewport.dpr);
  const invalidate = useThree((s) => s.invalidate);
  const setFrameloop = useThree((s) => s.setFrameloop);
  const pipeline = useMemo(() => new DepthPipeline(gl, settings), [gl, settings]);
  const [assets, setAssets] = useState<SceneAssets | null>(null);
  const assetsRef = useRef<SceneAssets | null>(null);

  // Dispose is deferred one task: React StrictMode re-runs effects (unmount → mount) on the same
  // memoised pipeline, and GPU objects must not be freed in between.
  useEffect(() => {
    scene.add(pipeline.layers);
    pipeline.attached++;
    return () => {
      scene.remove(pipeline.layers);
      pipeline.attached--;
      setTimeout(() => { if (pipeline.attached === 0) pipeline.dispose(); }, 0);
    };
  }, [scene, pipeline]);

  // ---- load / swap scene (same canvas)
  useEffect(() => {
    let dead = false;
    const dpr = Math.max(viewportDpr, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1, 1.65);
    const needed = Math.max(size.width, size.height * 1.5) * dpr * OVERSCAN;
    loadScene(sceneId, { neededWidthPx: needed, splashCount: settings.splashCount, renderer: gl })
      .then((a) => {
        if (dead) { a.dispose(); return; }
        pipeline.setScene(a);
        assetsRef.current?.dispose();
        assetsRef.current = a;
        setAssets(a);
        onReady?.(a);
        invalidate();
      })
      .catch((e: unknown) => {
        if (dead) return;
        const err = e instanceof Error ? e : new Error(String(e));
        store.state.error = err.message; store.emit();
        onError?.(err);
      });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the scene or pipeline changes
  }, [sceneId, pipeline]);
  useEffect(() => () => { assetsRef.current?.dispose(); assetsRef.current = null; }, []);

  // ---- view window + projection
  const win: ViewWindow | null = useMemo(() => {
    if (!assets) return null;
    const j = assets.json;
    return viewWindow(j.width / j.height, j.fovYDeg, size.width / Math.max(1, size.height), crop.cx, crop.cy);
  }, [assets, size.width, size.height, crop.cx, crop.cy]);
  useEffect(() => { invalidate(); }, [win, invalidate]);

  // ---- off-screen / hidden → stop the loop entirely
  useEffect(() => {
    const el = gl.domElement;
    let visible = true;
    const apply = () => setFrameloop(visible && !document.hidden ? "demand" : "never");
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; apply(); if (visible) invalidate(); });
    io.observe(el);
    const onVis = () => { apply(); if (!document.hidden) invalidate(); };
    document.addEventListener("visibilitychange", onVis);
    const unsub = store.subscribe(() => invalidate());
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", onVis); unsub(); };
  }, [gl, setFrameloop, invalidate, store]);

  // ---- pointer: look-around, tap-to-focus, wipe
  useEffect(() => {
    const el = gl.domElement;
    let down: { x: number; y: number; t: number; id: number } | null = null;
    const uvOf = (e: PointerEvent) => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] as const; };
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
      if (store.state.ch.lens > 0.05) { store.state.wipeActive = true; store.state.wipe.push([...uvOf(e)]); el.setPointerCapture(e.pointerId); }
      invalidate();
    };
    const onMove = (e: PointerEvent) => {
      const [u, v] = uvOf(e);
      if (e.pointerType === "mouse") { store.state.pointer.x = u * 2 - 1; store.state.pointer.y = 1 - v * 2; store.state.pointer.inside = true; }
      if (down && store.state.wipeActive) store.state.wipe.push([u, v]);
      invalidate();
    };
    const onUp = (e: PointerEvent) => {
      const d = down; down = null;
      store.state.wipeActive = false;
      if (!d) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8 && performance.now() - d.t < 450) {
        const [u, v] = uvOf(e);
        store.state.tap = { u, v };
      }
      invalidate();
    };
    const onLeave = () => { store.state.pointer.inside = false; invalidate(); };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointerdown", onDown); el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp); el.removeEventListener("pointercancel", onUp); el.removeEventListener("pointerleave", onLeave);
    };
  }, [gl, store, invalidate]);

  // ---- per-frame state that never touches React
  const runtime = useMemo(() => (assets ? new ChapterRuntime(assets, settings) : null), [assets, settings]);
  const size2 = useMemo(() => new THREE.Vector2(), []);

  useFrame((_, delta) => {
    const a = assetsRef.current;
    if (!a || !win || !runtime || runtime.assets !== a) return;
    const t0 = performance.now();
    const s = store.state, ch = s.ch, an = a.analysis, j = a.json;
    if (s.snap) { runtime.snap(); s.snap = false; }
    const full = s.motion === "full";
    const dt = Math.min(delta, 1 / 20);
    const animDt = s.playing && full ? dt : 0;
    s.time += animDt;

    // focus: tap overrides the scripted pull until the story moves on
    if (s.tap) {
      const img = viewportToImage(win, s.tap.u, s.tap.v);
      const z = depthAt(an.grid, img.u, img.v);
      s.tapFocusM = Number.isFinite(z) ? Math.max(z, j.depth.nearM) : Math.max(an.z95, an.zMed * 4);
      s.tapProgress = s.progress; s.tap = null;
    }
    if (s.tapFocusM !== null && Math.abs(s.progress - s.tapProgress) > 0.08) s.tapFocusM = null;

    gl.getDrawingBufferSize(size2);
    pipeline.setSize(size2.x, size2.y);
    runtime.setView(size.width / Math.max(1, size.height), crop);
    const out = runtime.frameUniforms(camera, size2, {
      ch, time: s.time, dt, animDt, full, playing: s.playing, progress: s.progress,
      look: s.gyro ?? (s.pointer.inside && full ? s.pointer : { x: 0, y: 0 }),
      focusOverrideM: s.tapFocusM, focusEnds: [an.title.z, an.rockM], fNumber,
      wipe: s.wipe, debugView: s.debugView,
    });
    s.wipe.length = 0;
    s.flash = out.f.flash;
    const dbg = s.debug;
    dbg.focusM = out.focusM; dbg.cocInfPx = out.kPx; dbg.dofRadiusHalf = out.radiusHalf; dbg.titleZ = an.title.z; dbg.rockM = an.rockM; dbg.zMed = an.zMed; dbg.z5 = an.z5; dbg.z1 = an.z1; dbg.flash = out.f.flash; dbg.drops = out.drops;
    pipeline.render(scene, camera, out.f);
    s.frames++;
    if (!s.ready) { s.ready = true; store.emit(); }

    // keep frames coming only while something moves
    if (out.moving || out.animated) invalidate();
    const cpu = performance.now() - t0;
    s.cpuMs.push(cpu); if (s.cpuMs.length > 600) s.cpuMs.shift();
  }, 1);

  if (!assets || !win || !title) return null;
  return <Title assets={assets} win={win} store={store} text={title} />;
}

/**
 * The ch01 headline as an object in the world, between the foreground and the far field. It is
 * rasterised once by the browser's own text engine (the self-hosted Bodoni Moda already loaded by the root
 * layout) into a mipmapped texture on a plane, so it is depth-tested (occluded by the rock), defocused by
 * the DOF and hazed like everything at its depth. No troika worker: the production CSP blocks its blob
 * importScripts.
 */
function Title({ assets, win, store, text }: { assets: SceneAssets; win: ViewWindow; store: Store<EngineState>; text: string }) {
  const gl = useThree((s) => s.gl);
  const rtH = useThree((s) => s.size.height * s.viewport.dpr);
  const { title, fogColor } = assets.analysis;
  const j = assets.json;
  const tanY = Math.tan((j.fovYDeg * Math.PI) / 360), tanX = tanY * (j.width / j.height);
  const z = title.z;
  const dn = Math.min(1, Math.max(0, Math.log(z / j.depth.nearM) / Math.log(j.depth.farM / j.depth.nearM)));
  const uC = (win.x + win.w / 2) / win.fullW;
  const winTanH = win.tan.yMax - win.tan.yMin, winTanW = win.tan.xMax - win.tan.xMin;
  const emTan = Math.min(0.085 * winTanH, 0.11 * winTanW); // font size as a fraction of tan space
  const maxWTan = 0.86 * winTanW;
  const [tex, setTex] = useState<{ t: THREE.CanvasTexture; wTan: number; hTan: number } | null>(null);

  useEffect(() => {
    let dead = false;
    const emPx = Math.min(320, Math.max(96, Math.round((emTan / winTanH) * Math.max(rtH, 1080) * 1.4)));
    const font = `500 ${emPx}px "Host Grotesk Variable", "Host Grotesk", system-ui, sans-serif`;
    const draw = () => {
      if (dead) return;
      const c = document.createElement("canvas"), ctx = c.getContext("2d")!;
      ctx.font = font;
      const maxW = (maxWTan / emTan) * emPx;
      const lines: string[] = [];
      for (const word of text.split(/\s+/)) {
        const cur = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
        if (lines.length && ctx.measureText(cur).width <= maxW) lines[lines.length - 1] = cur; else lines.push(word);
      }
      const lh = emPx * 1.04, pad = Math.ceil(emPx * 0.25);
      const w = Math.min(4096, Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2));
      const h = Math.ceil(lines.length * lh + pad * 2);
      c.width = w; c.height = h;
      ctx.font = font; ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      if ("letterSpacing" in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${(-0.015 * emPx).toFixed(1)}px`;
      lines.forEach((l, i) => ctx.fillText(l, w / 2, pad + lh * (i + 0.5)));
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      t.minFilter = THREE.LinearMipmapLinearFilter;
      setTex((prev) => { prev?.t.dispose(); return { t, wTan: (w / emPx) * emTan, hTan: (h / emPx) * emTan }; });
    };
    document.fonts.load(font, text).then(draw, draw);
    return () => { dead = true; };
  }, [text, emTan, maxWTan, winTanH, rtH, gl]);
  useEffect(() => () => tex?.t.dispose(), [tex]);

  const base = useMemo(() => new THREE.Color().setRGB(0.93, 0.91, 0.87, THREE.LinearSRGBColorSpace), []);
  const fog = useMemo(() => new THREE.Color().setRGB(fogColor[0], fogColor[1], fogColor[2], THREE.LinearSRGBColorSpace), [fogColor]);
  const material = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: true, toneMapped: false, color: base.clone() }), [base]);
  useEffect(() => () => material.dispose(), [material]);
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const m = mesh.current; if (!m) return;
    const o = store.state.ch.title;
    m.visible = o > 0.004;
    material.opacity = o;
    material.map = tex?.t ?? null;
    const T = Math.exp(-store.state.ch.haze * 0.75 * dn ** 3);
    material.color.copy(base).lerp(fog, 1 - T);
  }, 0);
  if (!tex) return null;
  return (
    <mesh ref={mesh} position={[(uC * 2 - 1) * tanX * z, (1 - title.v * 2) * tanY * z, -z]} scale={[tex.wTan * z, tex.hTan * z, 1]} material={material} renderOrder={3} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}
