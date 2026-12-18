"use client";
/**
 * KAIROS story world — ONE lazily mounted WebGL canvas (R3F) behind the story.
 * Pre-rendered native Blender plates are composited with depth-based parallax and crossfades; runtime
 * layers add instanced rice blades with coherent wind, pollen, tumbling leaves, irrigation shimmer,
 * horizon mist, cloud shadows and sun shafts. All state comes from `world` (mutated by the GSAP master
 * timeline) and is read in useFrame — no React re-renders per frame. Text never enters the canvas.
 */
/* eslint-disable react-hooks/immutability -- three.js uniforms/materials are mutable GPU state by design;
   R3F's documented pattern is to mutate them inside useFrame (no React state per frame). */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { STORY_ASSETS } from "./assets.generated";
import { world, PLATES, PLATE_META } from "./worldState";

const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const PLATE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tA, tB, dA, dB;
uniform float aspA, aspB, viewAsp, mixAB, dolly, time, water, mist, cloud, shafts, grade;
uniform vec2 sunA, sunB, focus;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ return 0.6*noise(p) + 0.3*noise(p*2.1+7.0) + 0.1*noise(p*4.3+3.0); }
vec2 cover(vec2 uv, float texAsp){
  vec2 s = viewAsp > texAsp ? vec2(1.0, texAsp/viewAsp) : vec2(viewAsp/texAsp, 1.0);
  return (uv - 0.5) * s + 0.5;
}
vec3 samplePlate(sampler2D t, sampler2D dt, float asp, vec2 sun, out float disp){
  vec2 uv = cover(vUv, asp);
  disp = texture2D(dt, uv).r;
  // depth-weighted dolly: near pixels (high disparity) move more than the horizon → parallax, not a flat zoom
  float k = dolly * (0.018 + 0.05 * disp);
  uv = focus + (uv - focus) / (1.0 + k);
  disp = texture2D(dt, uv).r;
  // irrigation water shimmer: bright, low-saturation pixels below the horizon (sky reflections in water)
  vec3 c0 = texture2D(t, uv).rgb;
  float l = dot(c0, vec3(0.299, 0.587, 0.114));
  float sat = max(c0.r, max(c0.g, c0.b)) - min(c0.r, min(c0.g, c0.b));
  float wm = water * step(0.02, disp) * smoothstep(0.45, 0.75, l) * (1.0 - smoothstep(0.08, 0.2, sat));
  uv.x += wm * (sin(uv.y * 260.0 + time * 1.7 + sin(uv.x * 40.0 + time)) * 0.0016);
  vec3 c = texture2D(t, uv).rgb;
  float spark = wm * pow(max(0.0, sin(uv.y * 520.0 - time * 2.3 + noise(uv * 80.0) * 6.0)), 18.0);
  c += spark * vec3(0.10, 0.09, 0.07);
  // sun shafts (cheap radial march toward the sun, bright samples only)
  if (shafts > 0.0 && sun.x > 0.0) {
    vec2 d = (sun - uv) / 10.0; vec2 p = uv; float acc = 0.0;
    for (int i = 0; i < 10; i++) { p += d; vec3 s = texture2D(t, p).rgb; acc += smoothstep(0.82, 1.0, dot(s, vec3(0.333))); }
    c += shafts * acc * 0.035 * vec3(1.0, 0.86, 0.66);
  }
  return c;
}
void main(){
  float dA0, dB0;
  vec3 a = samplePlate(tA, dA, aspA, sunA, dA0);
  vec3 b = samplePlate(tB, dB, aspB, sunB, dB0);
  vec3 c = mix(a, b, mixAB);
  float disp = mix(dA0, dB0, mixAB);
  // drifting cloud shadows on the ground only
  float cs = fbm(vUv * vec2(2.2, 3.0) + vec2(time * 0.012, time * 0.004));
  c *= 1.0 - cloud * step(0.004, disp) * smoothstep(0.45, 0.85, cs) * 0.16;
  // ground mist band near the horizon (far ground, not sky, not foreground)
  float band = smoothstep(0.004, 0.03, disp) * (1.0 - smoothstep(0.05, 0.22, disp));
  float m = mist * band * (0.55 + 0.45 * fbm(vUv * vec2(3.0, 9.0) + vec2(time * 0.02, 0.0)));
  c = mix(c, vec3(0.93, 0.89, 0.84), m * 0.42);
  // harvest-light grade
  c = mix(c, c * vec3(1.06, 0.98, 0.86) + vec3(0.02, 0.012, 0.0), grade);
  gl_FragColor = vec4(c, 1.0);
}`;

const BLADE_VERT = /* glsl */ `
attribute vec3 offset; attribute vec4 params; // params: height, lean, phase, width
uniform float time, presence, gust; uniform vec2 wind;
varying float vT; varying float vShade;
float hash(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  float t = position.y; vT = t;
  float h = params.x * presence;
  // coherent wind: gust wave travels along the wind direction across the field (phase from world x)
  float wave = sin(time * 1.35 - offset.x * 0.9 + params.z) * 0.55 + sin(time * 2.7 - offset.x * 1.7 + params.z * 2.0) * 0.18;
  float g = gust * (0.6 + 0.4 * sin(time * 0.31 - offset.x * 0.25));
  float bend = (params.y + wave * 0.22 * g + 0.18 * g) * t * t;
  vec3 p = vec3(position.x * params.w * (1.0 - t * 0.85), t * h, 0.0);
  p.xz += wind * bend * h;
  p.y -= abs(bend) * 0.32 * h;
  vShade = 0.65 + 0.35 * hash(params.z * 13.1);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p + offset, 1.0);
}`;
const BLADE_FRAG = /* glsl */ `
precision highp float; varying float vT; varying float vShade;
uniform float tone, presence; uniform vec3 back;
void main(){
  vec3 green = mix(vec3(0.14, 0.27, 0.07), vec3(0.47, 0.64, 0.20), vT);
  vec3 gold = mix(vec3(0.36, 0.27, 0.09), vec3(0.90, 0.72, 0.30), vT);
  vec3 c = mix(green, gold, tone) * vShade;
  c += back * pow(vT, 2.5) * 0.30; // backlit tips glow toward the low sun
  float a = presence * (1.0 - smoothstep(0.86, 1.0, vT) * 0.6);
  gl_FragColor = vec4(c, a);
}`;
const DUST_VERT = /* glsl */ `
attribute vec4 seed; uniform float time, size; uniform vec2 wind; varying float vA;
void main(){
  vec3 p = vec3(seed.x * 7.0 - 3.5, seed.y * 2.4, -1.0 - seed.z * 6.0);
  p.x += mod(time * (0.08 + seed.w * 0.1) * wind.x + seed.w * 7.0, 7.0) - 3.5 - (seed.x * 7.0 - 3.5);
  p.y += sin(time * 0.6 + seed.w * 10.0) * 0.08;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = size * (0.6 + seed.w) / -mv.z;
  vA = 0.25 + 0.5 * seed.w;
  gl_Position = projectionMatrix * mv;
}`;
const DUST_FRAG = /* glsl */ `precision highp float; uniform vec3 color; uniform float presence; varying float vA;
void main(){ float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard; gl_FragColor = vec4(color, vA * presence * smoothstep(0.5, 0.0, r)); }`;
const LEAF_VERT = /* glsl */ `
attribute vec4 seed; uniform float time; varying float vS;
mat3 rot(vec3 a){ float cx=cos(a.x),sx=sin(a.x),cy=cos(a.y),sy=sin(a.y),cz=cos(a.z),sz=sin(a.z);
  return mat3(cy*cz, cy*sz, -sy, sx*sy*cz-cx*sz, sx*sy*sz+cx*cz, sx*cy, cx*sy*cz+sx*sz, cx*sy*sz-sx*cz, cx*cy); }
void main(){
  float life = mod(time * (0.045 + seed.w * 0.03) + seed.x, 1.0);
  vec3 base = vec3(mix(-4.0, 4.0, life), 2.6 - life * 2.9 + sin(life * 12.0 + seed.y * 6.0) * 0.18, -2.0 - seed.z * 4.0);
  vec3 p = rot(vec3(time * 0.9 + seed.y * 6.0, time * 0.7 + seed.z * 6.0, time * 0.4)) * (position * 0.09);
  vS = seed.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(base + p, 1.0);
}`;
const LEAF_FRAG = /* glsl */ `precision highp float; varying float vS; uniform float presence, tone;
void main(){ vec3 c = mix(vec3(0.16, 0.32, 0.07), vec3(0.62, 0.45, 0.14), clamp(tone + vS * 0.3, 0.0, 1.0)); gl_FragColor = vec4(c, presence * 0.9); }`;

/** Deterministic Park–Miller generator (no closure reassignment). */
function seeded(seed: number) {
  const st = { s: seed };
  return () => { st.s = (st.s * 16807) % 2147483647; return st.s / 2147483647; };
}

function useTextures(level: number) {
  const [tex, setTex] = useState<Record<string, { c: THREE.Texture; d: THREE.Texture } | undefined>>({});
  useEffect(() => {
    let alive = true;
    const loader = new THREE.TextureLoader();
    const w = level >= 2 && window.innerWidth * devicePixelRatio > 2560 ? 2560 : window.innerWidth * Math.min(devicePixelRatio, 1.5) > 1440 ? 1920 : 1440;
    const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;
    const load = (key: (typeof PLATES)[number]) => new Promise<void>((res) => {
      const a = STORY_ASSETS[key];
      const width = (a.widths as readonly number[]).includes(w) ? w : 1920;
      loader.load(`/story/${key}-${width}.avif`, (c) => {
        c.colorSpace = THREE.NoColorSpace; c.minFilter = THREE.LinearFilter; c.generateMipmaps = false;
        const depthUrl = (a as { depth?: string }).depth;
        if (!depthUrl) { if (alive) setTex((t) => ({ ...t, [key]: { c, d: black } })); res(); return; }
        loader.load(depthUrl, (d) => { d.minFilter = THREE.LinearFilter; d.generateMipmaps = false; if (alive) setTex((t) => ({ ...t, [key]: { c, d } })); res(); }, undefined, () => res());
      }, undefined, () => res());
    });
    (async () => {
      await load("hero"); // first paint of the world
      const idle = (cb: () => void) => ("requestIdleCallback" in window ? (window as unknown as { requestIdleCallback: (f: () => void) => void }).requestIdleCallback(cb) : setTimeout(cb, 200));
      idle(async () => { for (const k of PLATES.slice(1)) { if (!alive) return; await load(k); } });
    })();
    return () => { alive = false; };
  }, [level]);
  return tex;
}

function PlateLayer({ tex }: { tex: ReturnType<typeof useTextures> }) {
  const { size } = useThree();
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: PLATE_FRAG, depthWrite: false, depthTest: false,
    uniforms: {
      tA: { value: null }, tB: { value: null }, dA: { value: null }, dB: { value: null }, aspA: { value: 16 / 9 }, aspB: { value: 16 / 9 }, viewAsp: { value: 1 },
      mixAB: { value: 0 }, dolly: { value: 0 }, time: { value: 0 }, water: { value: 0 }, mist: { value: 0 }, cloud: { value: 0 }, shafts: { value: 0 }, grade: { value: 0 },
      sunA: { value: new THREE.Vector2(-1, -1) }, sunB: { value: new THREE.Vector2(-1, -1) }, focus: { value: new THREE.Vector2(0.5, 0.45) },
    },
  }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame((_, dt) => {
    const u = mat.uniforms;
    const a = PLATES[world.a]!, b = PLATES[world.b]!;
    const ta = tex[a] ?? tex.hero, tb = tex[b] ?? ta;
    if (!ta || !tb) return;
    u.tA!.value = ta.c; u.dA!.value = ta.d; u.tB!.value = tb.c; u.dB!.value = tb.d;
    u.aspA!.value = STORY_ASSETS[a].w / STORY_ASSETS[a].h; u.aspB!.value = STORY_ASSETS[b].w / STORY_ASSETS[b].h;
    u.viewAsp!.value = size.width / size.height;
    u.mixAB!.value = world.mix; u.dolly!.value = world.dolly; u.water!.value = world.water; u.mist!.value = world.mist;
    u.cloud!.value = world.cloud; u.shafts!.value = world.quality >= 2 ? world.sun : 0; u.grade!.value = world.grade;
    (u.sunA!.value as THREE.Vector2).fromArray(PLATE_META[a].sun); (u.sunB!.value as THREE.Vector2).fromArray(PLATE_META[b].sun);
    (u.focus!.value as THREE.Vector2).fromArray(PLATE_META[a].focus);
    if (world.animate) u.time!.value += Math.min(dt, 0.05);
  });
  return <mesh frustumCulled={false} renderOrder={-1} material={mat}><planeGeometry args={[2, 2]} /></mesh>;
}

function Rice({ count }: { count: number }) {
  const { geo, mat } = useMemo(() => {
    const seg = 7;
    const g = new THREE.InstancedBufferGeometry();
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= seg; i++) { const t = i / seg; pos.push(-0.5, t, 0, 0.5, t, 0); }
    for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const off = new Float32Array(count * 3), par = new Float32Array(count * 4);
    const rnd = seeded(7);
    for (let i = 0; i < count; i++) {
      // concentrate in the lower corners, leave the centre (canal / row line) open
      const side = rnd() < 0.5 ? -1 : 1;
      const x = side * (0.55 + Math.pow(rnd(), 0.7) * 2.9);
      const z = -1.1 - rnd() * 3.4;
      off.set([x, -0.02, z], i * 3);
      par.set([0.5 + rnd() * 0.6, (rnd() - 0.3) * 0.55, rnd() * 6.283, 0.010 + rnd() * 0.012], i * 4);
    }
    g.setAttribute("offset", new THREE.InstancedBufferAttribute(off, 3));
    g.setAttribute("params", new THREE.InstancedBufferAttribute(par, 4));
    g.instanceCount = count;
    const m = new THREE.ShaderMaterial({
      vertexShader: BLADE_VERT, fragmentShader: BLADE_FRAG, transparent: true, side: THREE.DoubleSide,
      uniforms: { time: { value: 0 }, presence: { value: 1 }, gust: { value: 1 }, wind: { value: new THREE.Vector2(0.9, -0.2) }, tone: { value: 0 }, back: { value: new THREE.Color(1.0, 0.78, 0.48) } },
    });
    return { geo: g, mat: m };
  }, [count]);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  useFrame((_, dt) => {
    const u = mat.uniforms;
    if (world.animate) u.time!.value += Math.min(dt, 0.05);
    u.presence!.value = world.rice; u.tone!.value = world.tone; u.gust!.value = world.animate ? 1 : 0;
  });
  return <mesh geometry={geo} material={mat} frustumCulled={false} />;
}

function Dust({ count }: { count: number }) {
  const { geo, mat } = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const seed = new Float32Array(count * 4);
    const rnd = seeded(11);
    for (let i = 0; i < count * 4; i++) seed[i] = rnd();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("seed", new THREE.Float32BufferAttribute(seed, 4));
    const m = new THREE.ShaderMaterial({ vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, size: { value: 26 }, wind: { value: new THREE.Vector2(1, 0) }, color: { value: new THREE.Color(1.0, 0.9, 0.7) }, presence: { value: 1 } } });
    return { geo: g, mat: m };
  }, [count]);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  useFrame((_, dt) => { if (world.animate) mat.uniforms.time!.value += Math.min(dt, 0.05); mat.uniforms.presence!.value = world.pollen; });
  return <points geometry={geo} material={mat} frustumCulled={false} />;
}

function Leaves({ count }: { count: number }) {
  const { geo, mat } = useMemo(() => {
    const g = new THREE.InstancedBufferGeometry();
    // simple leaf: pointed ellipse (fan of triangles)
    const pts: number[] = [0, -1, 0]; const idx: number[] = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8; const y = -1 + 2 * t; const w = Math.sin(Math.PI * t) * 0.38; pts.push(-w, y, 0, w, y, 0); }
    for (let i = 0; i < 8; i++) { const a = 1 + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); g.setIndex(idx);
    const seed = new Float32Array(count * 4);
    const rnd = seeded(23);
    for (let i = 0; i < count * 4; i++) seed[i] = rnd();
    g.setAttribute("seed", new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = count;
    const m = new THREE.ShaderMaterial({ vertexShader: LEAF_VERT, fragmentShader: LEAF_FRAG, transparent: true, side: THREE.DoubleSide, uniforms: { time: { value: 0 }, presence: { value: 1 }, tone: { value: 0 } } });
    return { geo: g, mat: m };
  }, [count]);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  useFrame((_, dt) => { if (world.animate) mat.uniforms.time!.value += Math.min(dt, 0.05); mat.uniforms.presence!.value = world.leaves; mat.uniforms.tone!.value = world.tone; });
  return <mesh geometry={geo} material={mat} frustumCulled={false} />;
}

function Frame({ fps }: { fps: (v: number) => void }) {
  const acc = useRef({ n: 0, t: 0 });
  useFrame((_, dt) => { const a = acc.current; a.n++; a.t += dt; if (a.t > 1) { fps(a.n / a.t); a.n = 0; a.t = 0; } });
  return null;
}

/** The single story canvas. `active` false → frameloop "never" (offscreen / covered / tab hidden). */
export default function StoryWorld({ active, onFail, onReady }: { active: boolean; onFail: () => void; onReady: () => void }) {
  const [level, setLevel] = useState(2); // 2 high · 1 medium · 0 low
  const [dpr, setDpr] = useState(1.5);
  const tex = useTextures(level);
  const ready = !!tex.hero;
  useEffect(() => { if (ready) onReady(); }, [ready, onReady]);
  useEffect(() => { world.quality = level; }, [level]);
  const counts = level >= 2 ? { rice: 1500, dust: 90, leaves: 7 } : level === 1 ? { rice: 800, dust: 50, leaves: 4 } : { rice: 350, dust: 20, leaves: 2 };
  return (
    <Canvas
      frameloop={active ? "always" : "never"} dpr={dpr} flat
      gl={{ antialias: true, powerPreference: "high-performance", alpha: false, preserveDrawingBuffer: false }}
      camera={{ position: [0, 0.95, 0.4], fov: 46, near: 0.05, far: 60, rotation: [-0.09, 0, 0] }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); onFail(); }, { once: true });
        gl.domElement.setAttribute("aria-hidden", "true");
        (window as unknown as { __kairosFps?: number[] }).__kairosFps = [];
      }}>
      <PerformanceMonitor bounds={() => [45, 58]} flipflops={3}
        onIncline={() => { setDpr((v) => Math.min(1.75, v + 0.25)); }}
        onDecline={() => { setDpr((v) => Math.max(0.75, v - 0.25)); setLevel((l) => Math.max(0, l - 1)); }}
        onFallback={() => setLevel(0)} />
      {ready && (<>
        <PlateLayer tex={tex} />
        <Rice count={counts.rice} />
        <Dust count={counts.dust} />
        <Leaves count={counts.leaves} />
      </>)}
      <Frame fps={(v) => { const w = window as unknown as { __kairosFps?: number[] }; w.__kairosFps?.push(Math.round(v)); }} />
    </Canvas>
  );
}
