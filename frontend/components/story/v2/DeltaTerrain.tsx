"use client";
/**
 * The real Krishna delta as a piece of land cut out of the ground: Copernicus DEM heights (×5), a low warm
 * sun that really casts the hills' shadows, banks of earth, and a soft contact shadow. Scroll progress (0..1, written by the parent into
 * `progress.current`) tells it in four steps: the bare relief with contour lines, the Sentinel-2 pass of
 * 10 Dec 2026 laid on by a sweep, the same pass read as vegetation (NDVI, in the brand green), then the place
 * names. The land rises from flat when it first appears; the pointer adds a small parallax. Renders only while
 * on screen and only with full motion; otherwise a still frame. No WebGL → the satellite photo.
 */
import { useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { useMotion } from "@/components/layout/Prefs";
import { chip, learnChip } from "@/grain/lib/gl";

/** The two pictures laid on the land: as fine as it is drawn, and no finer. */
const SIZE = typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches ? 900 : 1500;
const BBOX = [80.52, 16.4, 80.72, 16.56] as const;
const W = 4;
const H = (W * 427) / 512;
const SX = 256, SY = 214;
const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
/** lon/lat → plane coordinates (plane centred on the origin, north = +y). */
function at(lon: number, lat: number): [number, number] {
  const u = (lon - BBOX[0]) / (BBOX[2] - BBOX[0]);
  const v = (mercY(lat) - mercY(BBOX[1])) / (mercY(BBOX[3]) - mercY(BBOX[1]));
  return [(u - 0.5) * W, (v - 0.5) * H];
}
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => 1 - (1 - clamp01(t)) ** 3;

/** A grid whose outer ring is pulled straight down (aSkirt = 1): the relief becomes a solid block with walls. */
function slab(): THREE.BufferGeometry {
  const cols = SX + 3, rows = SY + 3;
  const pos = new Float32Array(cols * rows * 3), uv = new Float32Array(cols * rows * 2), skirt = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = j * cols + i;
    const ci = Math.min(Math.max(i, 1), cols - 2) - 1, cj = Math.min(Math.max(j, 1), rows - 2) - 1;
    const u = ci / SX, v = 1 - cj / SY;
    pos[k * 3] = (u - 0.5) * W; pos[k * 3 + 1] = (v - 0.5) * H; pos[k * 3 + 2] = 0;
    uv[k * 2] = u; uv[k * 2 + 1] = v;
    skirt[k] = ci + 1 !== i || cj + 1 !== j ? 1 : 0;
  }
  const idx: number[] = [];
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("aSkirt", new THREE.BufferAttribute(skirt, 1));
  g.setIndex(idx);
  return g;
}

const VERT = /* glsl */ `
attribute float aSkirt;
uniform sampler2D uHeight; uniform float uExag; uniform float uBase; uniform float uRise;
varying vec2 vUv; varying float vH; varying float vSkirt; varying vec3 vView; varying vec3 vPos;
void main() {
  vUv = uv; vSkirt = aSkirt;
  float h = texture2D(uHeight, uv).r;
  vH = h;
  float z = mix(h * uExag * uRise, -uBase, aSkirt);
  vPos = vec3(position.xy, z);
  vec4 mv = modelViewMatrix * vec4(position.xy, z, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uRgb; uniform sampler2D uNdvi; uniform sampler2D uHeight; uniform sampler2D uAo;
uniform float uSweep; uniform float uNdviMix; uniform float uContour; uniform float uRise; uniform float uExag; uniform vec2 uTexel; uniform vec3 uSun; uniform vec3 uKey; uniform vec3 uFill; uniform vec2 uSize;
varying vec2 vUv; varying float vH; varying float vSkirt; varying vec3 vView; varying vec3 vPos;
const vec3 CLAY = vec3(0.86, 0.83, 0.775);
const vec3 PADDY = vec3(0.051, 0.478, 0.259);
float ground(vec2 uv) { return texture2D(uHeight, uv).r * uExag * uRise; }
// how much of the sun reaches this spot: a walk over the land towards it, soft where the hill only just stands in the way
float sunlit(vec3 p, vec2 uv) {
  float flatLen = max(length(uSun.xy), 1e-3), climb = uSun.z / flatLen, open = 1.0; vec2 dir = uSun.xy / flatLen / uSize;
  for (int i = 1; i < 34; i++) {
    float t = 0.008 + float(i) * float(i) * 0.00105; vec2 q = uv + dir * t;
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) break;
    if (p.z + 0.006 + t * climb - uExag * uRise > 0.5 * (t * 0.09 + 0.004)) break; // above the highest hill nothing further on can stand in the way
    open = min(open, 0.5 + (p.z + 0.006 + t * climb - ground(q)) / (t * 0.09 + 0.004));
  }
  return smoothstep(0.0, 1.0, clamp(open, 0.0, 1.0));
}
void main() {
  if (vSkirt > 0.0005) {
    // the cut edge: topsoil over silt and clay, in bands as a riverbank shows them
    vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos))); float d = vSkirt + 0.05 * sin(vUv.x * 38.0 + vUv.y * 31.0) + 0.02 * sin(vUv.x * 151.0 - vUv.y * 97.0);
    vec3 earth = mix(vec3(0.30, 0.225, 0.15), vec3(0.62, 0.50, 0.36), smoothstep(0.10, 0.22, d)); earth = mix(earth, vec3(0.50, 0.385, 0.27), smoothstep(0.48, 0.56, d)); earth = mix(earth, vec3(0.38, 0.31, 0.245), smoothstep(0.76, 0.86, d));
    gl_FragColor = vec4(earth * (uFill * 0.95 + uKey * 0.75 * max(dot(n, uSun), 0.0)), 1.0); return;
  }
  float hl = texture2D(uHeight, vUv - vec2(uTexel.x, 0.0)).r, hr = texture2D(uHeight, vUv + vec2(uTexel.x, 0.0)).r;
  float hd = texture2D(uHeight, vUv - vec2(0.0, uTexel.y)).r, hu = texture2D(uHeight, vUv + vec2(0.0, uTexel.y)).r;
  vec3 n = normalize(vec3((hl - hr) * 10.0 * uRise, (hd - hu) * 10.0 * uRise, 1.0));
  // one warm low sun, a cool sky that reaches less into the valleys, and the light that sunny ground throws back
  float ao = texture2D(uAo, vUv).r, sun = max(dot(n, uSun), 0.0) * sunlit(vPos, vUv);
  vec3 light = uFill * mix(0.55, 1.0, ao) * (0.72 + 0.28 * n.z) + uKey * sun + vec3(0.10, 0.075, 0.05) * (1.0 - n.z);
  vec3 col = CLAY * light;
  // contour lines every ~15 m, on the hills only (the flat delta's own noise would scribble)
  float c = fract(vH * 16.0), line = 1.0 - smoothstep(0.0, fwidth(vH * 16.0) * 1.2, min(c, 1.0 - c));
  col = mix(col, vec3(0.16, 0.12, 0.09), line * uContour * smoothstep(0.06, 0.11, vH) * 0.42);
  // the satellite pass, laid on by a sweep from west to east
  vec3 photo = texture2D(uRgb, vUv).rgb; photo = pow(photo, vec3(0.90)) * 1.26; photo = mix(vec3(dot(photo, vec3(0.3, 0.59, 0.11))), photo, 1.06);
  float t = smoothstep(0.93, 0.32, texture2D(uNdvi, vUv).r);
  vec3 veg = mix(vec3(0.95, 0.94, 0.90), PADDY * 1.1, t);
  float m = smoothstep(uSweep + 0.002, uSweep - 0.03, vUv.x);
  col = mix(col, mix(photo, veg, uNdviMix) * light, m);
  col = mix(col, vec3(1.0, 0.93, 0.78), (1.0 - smoothstep(0.0, 0.004, abs(vUv.x - uSweep))) * step(0.001, uSweep) * step(uSweep, 0.999));
  // morning air thickens towards the far edge
  col = mix(col, vec3(0.90, 0.905, 0.90), smoothstep(8.2, 11.4, -vView.z) * 0.42);
  gl_FragColor = vec4(col / (1.0 + max(col - 0.68, 0.0) * 0.95), 1.0);
}`;

const SHADOW_FRAG = /* glsl */ `
varying vec2 vUv; uniform float uOpacity;
void main() {
  vec2 p = (vUv - 0.5) * vec2(1.0, 1.08);
  float d = length(p);
  float a = (1.0 - smoothstep(0.22, 0.5, d)) * 0.42 * uOpacity;
  gl_FragColor = vec4(0.02, 0.03, 0.02, a);
}`;
const SHADOW_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const RELIEF_LABELS: [string, number, number][] = [["Vijayawada", 80.635, 16.522], ["Krishna River", 80.575, 16.478], ["Mangalagiri hill", 80.565, 16.432], ["Prakasam Barrage", 80.6045, 16.507]];

/** Where each name stands on the land. */
const NAMED = RELIEF_LABELS.map(([, lon, lat]) => { const [x, y] = at(lon, lat); return new THREE.Vector3(x, y, 0.16); });
const spot = new THREE.Vector3();

function Land({ progress, live, names }: { progress: MutableRefObject<number>; live: boolean; names: RefObject<HTMLDivElement | null> }) {
  const [rgb, ndvi, height, ao] = useLoader(THREE.TextureLoader, [`/story/v2/land-rgb-${SIZE}.avif`, `/story/v2/land-ndvi-${SIZE}.avif`, "/story/v2/delta-height.png", "/story/v2/delta-ao.webp"]);
  const group = useRef<THREE.Group>(null);
  const pointer = useRef<[number, number]>([0, 0]);
  const born = useRef<number | null>(null);
  const { gl, invalidate } = useThree();
  const mat = useRef<THREE.ShaderMaterial>(null);
  const shadow = useRef<THREE.ShaderMaterial>(null);
  const geom = useMemo(() => slab(), []);
  const [begun] = useState(live); // the land rises once, when it is first seen; leaving the screen and coming back must not build it anew
  const uniforms = useMemo(() => {
    // the heights are read some forty times for every point of the picture, and always larger than they are: fine filtering would show nothing and cost most of the frame
    for (const t of [rgb, ndvi, height, ao]) { if (!t) continue; const plain = t === height; t.anisotropy = plain ? 1 : 8; if (plain) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; } t.needsUpdate = true; }
    return {
      uRgb: { value: rgb }, uNdvi: { value: ndvi }, uHeight: { value: height }, uAo: { value: ao }, uExag: { value: 0.2 }, uBase: { value: 0.09 }, uRise: { value: begun ? 0 : 1 },
      uSweep: { value: 0 }, uNdviMix: { value: 0 }, uContour: { value: 1 }, uTexel: { value: new THREE.Vector2(1 / 512, 1 / 427) },
      uSun: { value: new THREE.Vector3(-0.8, -0.36, 0.28).normalize() }, uKey: { value: new THREE.Vector3() }, uFill: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2(W, H) },
    };
  }, [rgb, ndvi, height, ao, begun]);
  const shadowUniforms = useMemo(() => ({ uOpacity: { value: 1 } }), []);

  useEffect(() => {
    const el = gl.domElement;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const c = (v: number) => Math.max(-1, Math.min(1, v));
      pointer.current = [c(((e.clientX - r.left) / r.width) * 2 - 1), c(((e.clientY - r.top) / r.height) * 2 - 1)];
      invalidate();
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [gl, invalidate]);

  // Drawn when something moves: the scroll, the hand, the land rising. At rest it sways so slowly that twenty pictures a second show all of it.
  useEffect(() => {
    if (!live) return; const wake = () => invalidate(); wake(); addEventListener("scroll", wake, { passive: true }); const sway = setInterval(() => { if (!document.hidden) invalidate(); }, 50);
    return () => { removeEventListener("scroll", wake); clearInterval(sway); };
  }, [live, invalidate]);

  const smooth = useRef({ p: 0, x: 0, y: 0, l: -1 });
  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const k = live ? 1 - Math.exp(-dt * 4) : 1;
    const s = smooth.current;
    s.p += (progress.current - s.p) * (live ? 1 - Math.exp(-dt * 13) : 1); // the scroll is smooth already; the land comes to rest with it, not after it
    s.x += (pointer.current[0] - s.x) * k;
    s.y += (pointer.current[1] - s.y) * k;
    const t = live ? state.clock.elapsedTime : 0;
    born.current ??= t;
    const rise = live ? ease((t - born.current - 0.15) / 1.8) : 1;
    const p = s.p;
    // camera choreography: a low three-quarter view that turns and lifts as the story moves on
    g.rotation.x = -1.0 + ease(p / 0.8) * 0.36 + s.y * 0.04;
    g.rotation.z = 0.55 - ease(p) * 0.62 + s.x * 0.07 + Math.sin(t * 0.07) * 0.025;
    // the copy owns the left of the window: the model eases right as it turns to face the reader
    g.position.x = state.size.width < 700 ? 0 : -0.3 + ease(p / 0.6) * 0.42;
    g.position.y = -0.12 + ease(p) * 0.1;
    // on a narrow canvas beside the words the whole piece still fits
    const fit = state.size.width < 700 && state.size.height < 620 ? 1 : Math.min(1, state.size.width / state.size.height / 1.18);
    g.scale.setScalar(fit * (0.94 + rise * 0.06) * (1 - ease(p / 0.6) * 0.08));
    const u = mat.current?.uniforms;
    if (u) {
      u.uRise!.value = rise;
      u.uContour!.value = 1 - clamp01((p - 0.3) / 0.15);
      // it opens as the eye would see it, the photograph draws back to show the bare model, then is laid on again
      u.uSweep!.value = p < 0.14 ? 1.05 * (1 - clamp01((p - 0.02) / 0.1)) : p < 0.24 ? 0 : clamp01((p - 0.24) / 0.26) * 1.05;
      // the sun starts low in the west-south-west, as on that December evening, and is high by the time the colours have to be read
      const high = ease(clamp01((p - 0.28) / 0.34)); (u.uSun!.value as THREE.Vector3).set(-0.8 + high * 0.3, -0.36, 0.25 + high * 0.75).normalize();
      (u.uKey!.value as THREE.Vector3).set(2.35 - high * 1.52, 1.72 - high * 0.92, 1.05 - high * 0.29); (u.uFill!.value as THREE.Vector3).set(0.40 + high * 0.02, 0.45 - high * 0.02, 0.53 - high * 0.08);
      u.uNdviMix!.value = clamp01((p - 0.52) / 0.18);
    }
    if (shadow.current) shadow.current.uniforms.uOpacity!.value = rise;
    // the names are ordinary words above the picture, moved to their places on the land
    const l = +clamp01((p - 0.74) / 0.1).toFixed(3), root = names.current;
    if (root && l !== s.l) { s.l = l; root.style.setProperty("--l", String(l)); }
    if (root && (l > 0 || !live)) {
      g.updateWorldMatrix(true, false); state.camera.updateMatrixWorld();
      NAMED.forEach((v, i) => { spot.copy(v).applyMatrix4(g.matrixWorld).project(state.camera); (root.children[i] as HTMLElement).style.transform = `translate3d(${(((spot.x + 1) / 2) * state.size.width).toFixed(1)}px, ${(((1 - spot.y) / 2) * state.size.height).toFixed(1)}px, 0) translate(-50%, -50%)`; });
    }
    if (live && (Math.abs(progress.current - s.p) + Math.abs(pointer.current[0] - s.x) + Math.abs(pointer.current[1] - s.y) > 0.0004 || rise < 1)) invalidate();
  });

  return (
    <group ref={group}>
      <mesh geometry={geom}>
        <shaderMaterial ref={mat} vertexShader={VERT} fragmentShader={FRAG} uniforms={uniforms} extensions={{ derivatives: true } as never} />
      </mesh>
      <mesh position={[0.24, 0.02, -0.095]}>
        <planeGeometry args={[W * 1.22, H * 1.26]} />
        <shaderMaterial ref={shadow} vertexShader={SHADOW_VERT} fragmentShader={SHADOW_FRAG} uniforms={shadowUniforms} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}

let able: boolean | null = null;
function hasWebGL(): boolean {
  if (new URLSearchParams(location.search).get("nowebgl") === "1") return false;
  if (able !== null) return able; // asked once: every question opens a graphics context
  try {
    const c = document.createElement("canvas").getContext("webgl2"); able = !!c; c?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    able = false;
  }
  return able;
}

export function DeltaTerrain({ progress, className = "", fallbackAlt, labels = true }: { progress: MutableRefObject<number>; className?: string; fallbackAlt: string; labels?: boolean }) {
  const pref = useMotion();
  const host = useRef<HTMLDivElement>(null), names = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const gl = pref !== "off" && hasWebGL();
  const live = pref === "full" && visible;
  return (
    <div ref={host} className={`dt ${className}`}>
      {gl ? <>
        <Canvas dpr={[1, window.matchMedia("(pointer: coarse)").matches ? 1.5 : 2]} camera={{ position: [0, 0, 8.6], fov: 30 }} frameloop="demand" onCreated={({ setDpr }) => { void learnChip().then(() => { if (chip.level >= 2) setDpr(Math.min(devicePixelRatio || 1, 1.25)); }); }} gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}>
          <Land progress={progress} live={live} names={names} />
        </Canvas>
        {labels && <div ref={names} className="dt-names" aria-hidden="true">{RELIEF_LABELS.map(([name]) => <div key={name} className="dt-label"><span>{name}</span></div>)}</div>}
      </> : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/story/v2/land-rgb-900.avif" alt={fallbackAlt} className="dt-fallback" />
      )}
    </div>
  );
}
