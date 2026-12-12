"use client";
/**
 * /lab/depth — ch01 proof of the 2.5D engine. A 400vh track drives one GSAP ScrollTrigger master
 * timeline (Lenis smooth scroll) that writes into the transient engine store. The AVIF poster paints
 * first; the canvas fades in once its first full frame is ready.
 */
/* eslint-disable react-hooks/immutability -- the engine store is a transient mutable object by design (no React
   state per frame); GSAP and pointer handlers write into it, the render loop reads it. */
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { useMotion } from "@/components/layout/Prefs";
import { createEngineStore, type EngineState } from "./store";
import { CH01_KEYS, PHASE_PROGRESS, completeKeys, phaseAt, sampleChannels } from "./timeline";
import { resolveTier, tierSettings, clampTier, type Tier } from "./tiers";
import { detectTier } from "./detectTier";
import styles from "./depth-lab.module.css";

const DepthStage = dynamic(() => import("./DepthStage"), { ssr: false });
gsap.registerPlugin(ScrollTrigger);

export interface DepthLabProps {
  sceneId: string;
  posterUrl: string;
  credit: string;
  copy: { kicker: string; headline: string };
  cropX?: number;
}

declare global {
  interface Window { __depthLab?: { state: EngineState; seek: (p: number) => void; tier: number } }
}

const noop = () => () => {};
function webgl2(): boolean {
  if (new URLSearchParams(location.search).get("nowebgl") === "1") return false;
  try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; }
}

export default function DepthLab({ sceneId, posterUrl, credit, copy, cropX = 0.5 }: DepthLabProps) {
  const { d } = useI18n();
  const motion = useMotion();
  const setPref = useDemo((s) => s.set);
  const quality = useDemo((s) => s.quality);
  const store = useMemo(() => createEngineStore(), []);
  const track = useRef<HTMLDivElement>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const hasGL = useSyncExternalStore(noop, webgl2, () => false);
  const [detected, setDetected] = useState<{ tier: Tier; mobile: boolean } | null>(null);
  const forcedTier = useSyncExternalStore(noop, () => new URLSearchParams(location.search).get("tier"), () => null);
  const gpu = forcedTier !== null ? { tier: clampTier(Number(forcedTier)), mobile: false } : detected;
  const [playing, setPlaying] = useState(true);
  const ready = useSyncExternalStore(store.subscribe, () => store.state.ready, () => false);
  const error = useSyncExternalStore(store.subscribe, () => store.state.error, () => null);
  const phase = useSyncExternalStore(store.subscribe, () => store.state.phase, () => "calm");
  const lensOn = phase === "heavy";
  const hud = useSyncExternalStore(noop, () => new URLSearchParams(location.search).get("hud") === "1", () => false);

  useEffect(() => {
    let dead = false;
    detectTier().then((r) => { if (!dead) setDetected({ tier: r.tier, mobile: r.mobile }); });
    return () => { dead = true; };
  }, []);
  const gpuTier = gpu?.tier ?? null, gpuMobile = gpu?.mobile ?? false;
  const settings = useMemo(() => (gpuTier !== null ? tierSettings(resolveTier(gpuTier, quality), { mobile: gpuMobile, devicePixelRatio: window.devicePixelRatio }) : null), [gpuTier, gpuMobile, quality]);

  useEffect(() => { store.state.motion = motion; store.state.snap = true; store.emit(); }, [motion, store]);
  useEffect(() => { store.state.playing = playing; store.emit(); }, [playing, store]);
  useEffect(() => { const v = Number(new URLSearchParams(location.search).get("view") ?? 0); store.state.debugView = Number.isFinite(v) ? v : 0; }, [store]);

  // ---- Lenis: one smooth-scroll owner, full motion + fine pointer only
  useEffect(() => {
    if (motion !== "full" || !matchMedia("(pointer: fine)").matches) return;
    const lenis = new Lenis({ autoRaf: false });
    lenisRef.current = lenis;
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    return () => { gsap.ticker.remove(tick); gsap.ticker.lagSmoothing(500, 33); lenis.destroy(); lenisRef.current = null; };
  }, [motion]);

  // ---- the master timeline: scroll → store channels (scrubbed, exactly reversible)
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const keys = completeKeys(CH01_KEYS);
    const s = store.state;
    const setPhase = (p: number) => {
      s.progress = p;
      const ph = phaseAt(p);
      if (ph !== s.phase) { s.phase = ph; store.emit(); }
    };
    const ctx = gsap.context(() => {
      if (motion === "full") {
        Object.assign(s.ch, keys[0]!.ch);
        const tl = gsap.timeline({
          defaults: { ease: "sine.inOut" },
          scrollTrigger: { trigger: el, start: "top top", end: "bottom bottom", scrub: true, onUpdate: (st) => { setPhase(st.progress); store.emit(); } },
        });
        for (let i = 1; i < keys.length; i++) tl.to(s.ch, { ...keys[i]!.ch, duration: keys[i]!.at - keys[i - 1]!.at }, keys[i - 1]!.at);
      } else {
        // reduced / off: no scrubbed camera; each phase is a graded still, changes crossfade
        let shown = "";
        ScrollTrigger.create({
          trigger: el, start: "top top", end: "bottom bottom",
          onUpdate: (st) => {
            setPhase(st.progress);
            if (s.phase === shown) return;
            shown = s.phase;
            const target = sampleChannels(keys, PHASE_PROGRESS[s.phase]);
            gsap.to(s.ch, { ...target, dolly: 0, rise: 0, drift: 0, rain: 0, lens: 0, lightning: 0, duration: 0.6, ease: "none", onUpdate: () => store.emit() });
          },
        });
        Object.assign(s.ch, { ...sampleChannels(keys, PHASE_PROGRESS.calm), dolly: 0, rise: 0, drift: 0 });
      }
    }, el);
    store.state.snap = true;
    ScrollTrigger.refresh();
    store.emit();
    return () => ctx.revert();
  }, [motion, store]);

  // ---- capture/test hook (lab route only)
  useEffect(() => {
    window.__depthLab = {
      state: store.state,
      tier: settings?.tier ?? -1,
      seek: (p: number) => {
        const el = track.current; if (!el) return;
        lenisRef.current?.resize(); ScrollTrigger.refresh();
        const top = el.getBoundingClientRect().top + window.scrollY;
        const y = top + p * (el.offsetHeight - window.innerHeight);
        if (lenisRef.current) lenisRef.current.scrollTo(y, { immediate: true, force: true });
        else window.scrollTo(0, y);
        ScrollTrigger.update();
        store.state.snap = true; store.emit();
      },
    };
    return () => { delete window.__depthLab; };
  }, [store, settings]);

  // ---- gyro look-around on touch devices, only after an explicit tap (iOS permission prompt)
  useEffect(() => {
    if (motion !== "full" || !matchMedia("(pointer: coarse)").matches) return;
    let base: { b: number; g: number } | null = null;
    const onOri = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      base ??= { b: e.beta, g: e.gamma };
      const x = Math.max(-1, Math.min(1, (e.gamma - base.g) / 15)), y = Math.max(-1, Math.min(1, (base.b - e.beta) / 15));
      store.state.gyro = { x, y }; store.emit();
    };
    const arm = async () => {
      window.removeEventListener("pointerup", arm);
      const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
      try { if (D.requestPermission && (await D.requestPermission()) !== "granted") return; } catch { return; }
      window.addEventListener("deviceorientation", onOri);
    };
    window.addEventListener("pointerup", arm);
    return () => { window.removeEventListener("pointerup", arm); window.removeEventListener("deviceorientation", onOri); store.state.gyro = null; };
  }, [motion, store]);

  const showCanvas = hasGL && settings !== null && settings.tier > 0 && !error;
  const domHeadlineVisible = !showCanvas || !ready;
  const style = { ["--crop-x" as string]: `${cropX * 100}%` } as React.CSSProperties;

  return (
    <main className={styles.lab} style={style}>
      <div ref={track} className={styles.track}>
        <section className={styles.stage} aria-labelledby="lab-headline">
          {/* eslint-disable-next-line @next/next/no-img-element -- the AVIF poster must paint before WebGL, unoptimised by design */}
          <img className={styles.poster} src={posterUrl} alt="" fetchPriority="high" decoding="async" />
          {showCanvas && (
            <div className={styles.canvas} data-ready={ready} data-lens={lensOn && motion === "full"}>
              <DepthStage sceneId={sceneId} store={store} settings={settings} crop={{ cx: cropX, cy: 0.5 }} title={copy.headline} />
            </div>
          )}
          <p className={styles.kicker}>{copy.kicker}</p>
          <h1 id="lab-headline" className={styles.headline} data-visible={domHeadlineVisible} lang="en">{copy.headline}</h1>
          <div className={styles.controls}>
            {motion === "full" && (
              <button type="button" className={styles.btn} onClick={() => setPlaying((p) => !p)} aria-pressed={!playing}>
                {playing ? d.prefs.pause : d.prefs.play}
              </button>
            )}
            <button type="button" className={styles.btn} aria-pressed={motion === "off"} onClick={() => setPref("motion", motion === "off" ? null : "off")}>
              {d.prefs.motion}: {motion === "off" ? d.prefs.motionOff : motion === "reduced" ? d.prefs.motionReduced : d.prefs.motionFull}
            </button>
          </div>
          <p className={styles.credit}>{credit}</p>
          {hud && <Hud store={store} />}
        </section>
      </div>
    </main>
  );
}

function Hud({ store }: { store: ReturnType<typeof createEngineStore> }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const id = setInterval(() => {
      const s = store.state, c = s.cpuMs.slice(-60);
      const avg = c.length ? c.reduce((a, b) => a + b, 0) / c.length : 0;
      setText(`p ${s.progress.toFixed(3)} ${s.phase}\nrain ${s.ch.rain.toFixed(2)} wet ${s.ch.wet.toFixed(2)} lens ${s.ch.lens.toFixed(2)}\ncpu ${avg.toFixed(2)} ms  frames ${s.frames}`);
    }, 250);
    return () => clearInterval(id);
  }, [store]);
  return <p className={styles.hud} aria-hidden="true">{text}</p>;
}
