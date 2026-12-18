"use client";
/**
 * The real Krishna delta as a white plaster relief model on the white page: Copernicus DEM heights (×5) cut
 * as a solid block with walls and a soft contact shadow. Scroll progress (0..1, written by the parent into
 * `progress.current`) tells it in four steps: the bare relief with contour lines, the Sentinel-2 pass of
 * 10 Dec 2026 laid on by a sweep, the same pass read as vegetation (NDVI, in the brand green), then the place
 * names. The land rises from flat when it first appears; the pointer adds a small parallax. Renders only while
 * on screen and only with full motion; otherwise a still frame. No WebGL → the satellite photo.
 */
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { useMotion } from "@/components/layout/Prefs";
import { useHydrated } from "@/lib/store";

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
varying vec2 vUv; varying float vH; varying float vSkirt; varying vec3 vView;
void main() {
  vUv = uv; vSkirt = aSkirt;
  float h = texture2D(uHeight, uv).r;
  vH = h;
  float z = mix(h * uExag * uRise, -uBase, aSkirt);
  vec4 mv = modelViewMatrix * vec4(position.xy, z, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uRgb; uniform sampler2D uNdvi; uniform sampler2D uHeight; uniform sampler2D uAo; uniform mat3 normalMatrix;
uniform float uSweep; uniform float uNdviMix; uniform float uContour; uniform float uRise; uniform vec2 uTexel;
varying vec2 vUv; varying float vH; varying float vSkirt; varying vec3 vView;
const vec3 PLASTER = vec3(0.972, 0.972, 0.964);
const vec3 PADDY = vec3(0.051, 0.478, 0.259);
void main() {
  vec3 L = normalize(vec3(-0.45, 0.75, 0.55));
  vec3 n;
  if (vSkirt > 0.0005) {
    n = normalize(cross(dFdx(vView), dFdy(vView)));
  } else {
    float hl = texture2D(uHeight, vUv - vec2(uTexel.x, 0.0)).r, hr = texture2D(uHeight, vUv + vec2(uTexel.x, 0.0)).r;
    float hd = texture2D(uHeight, vUv - vec2(0.0, uTexel.y)).r, hu = texture2D(uHeight, vUv + vec2(0.0, uTexel.y)).r;
    n = normalize(normalMatrix * normalize(vec3((hl - hr) * 7.0 * uRise, (hd - hu) * 7.0 * uRise, 1.0)));
  }
  float diff = max(dot(n, L), 0.0);
  // matte plaster: a broad soft key, a sky fill, a touch of rim so the walls separate from the page
  float shade = 0.6 + 0.44 * diff + 0.06 * pow(1.0 - max(dot(n, normalize(-vView)), 0.0), 3.0);
  // baked sky visibility (scripts/build-relief-ao.mjs): soft shadow pooled in the valleys, as on a real plaster cast
  float ao = texture2D(uAo, vUv).r;
  shade *= mix(0.66, 1.0, ao);
  vec3 col = PLASTER * shade;
  if (vSkirt > 0.0005) {
    col = PLASTER * (0.78 + 0.2 * diff);
    gl_FragColor = vec4(col, 1.0);
    return;
  }
  // contour lines every ~15 m, ink at low strength, on the hills only (the flat delta's DEM noise would scribble)
  float c = fract(vH * 16.0);
  float line = 1.0 - smoothstep(0.0, fwidth(vH * 16.0) * 1.2, min(c, 1.0 - c));
  col = mix(col, vec3(0.04), line * uContour * smoothstep(0.06, 0.11, vH) * 0.22);
  // the satellite pass, laid on by a sweep from west to east
  float lit = (0.74 + 0.36 * diff) * mix(0.8, 1.0, ao);
  vec3 sat = texture2D(uRgb, vUv).rgb * lit;
  float t = smoothstep(0.93, 0.32, texture2D(uNdvi, vUv).r);
  vec3 veg = mix(vec3(0.975), PADDY, t) * lit;
  vec3 laid = mix(sat, veg, uNdviMix);
  float m = smoothstep(uSweep + 0.002, uSweep - 0.03, vUv.x);
  col = mix(col, laid, m);
  float front = (1.0 - smoothstep(0.0, 0.004, abs(vUv.x - uSweep))) * step(0.001, uSweep) * step(uSweep, 0.999);
  col = mix(col, PADDY, front);
  gl_FragColor = vec4(col, 1.0);
}`;

const SHADOW_FRAG = /* glsl */ `
varying vec2 vUv; uniform float uOpacity;
void main() {
  vec2 p = (vUv - 0.5) * vec2(1.0, 1.08);
  float d = length(p);
  float a = (1.0 - smoothstep(0.22, 0.5, d)) * 0.26 * uOpacity;
  gl_FragColor = vec4(0.02, 0.03, 0.02, a);
}`;
const SHADOW_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const RELIEF_LABELS: [string, number, number][] = [["Vijayawada", 80.635, 16.522], ["Krishna River", 80.575, 16.478], ["Mangalagiri hill", 80.565, 16.432], ["Prakasam Barrage", 80.6045, 16.507]];

function Land({ progress, live, labels }: { progress: MutableRefObject<number>; live: boolean; labels: boolean }) {
  const [rgb, ndvi, height, ao] = useLoader(THREE.TextureLoader, ["/story/v2/sentinel-rgb.webp", "/story/v2/sentinel-ndvi.webp", "/story/v2/delta-height.png", "/story/v2/delta-ao.webp"]);
  const group = useRef<THREE.Group>(null);
  const pointer = useRef<[number, number]>([0, 0]);
  const born = useRef<number | null>(null);
  const { gl, invalidate } = useThree();
  const mat = useRef<THREE.ShaderMaterial>(null);
  const shadow = useRef<THREE.ShaderMaterial>(null);
  const geom = useMemo(() => slab(), []);
  const labelRoot = useRef<HTMLDivElement | null>(null);
  const uniforms = useMemo(() => {
    for (const t of [rgb, ndvi, height, ao]) { if (!t) continue; t.anisotropy = 8; t.needsUpdate = true; }
    return {
      uRgb: { value: rgb }, uNdvi: { value: ndvi }, uHeight: { value: height }, uAo: { value: ao }, uExag: { value: 0.2 }, uBase: { value: 0.09 }, uRise: { value: live ? 0 : 1 },
      uSweep: { value: 0 }, uNdviMix: { value: 0 }, uContour: { value: 1 }, uTexel: { value: new THREE.Vector2(1 / 512, 1 / 427) },
    };
  }, [rgb, ndvi, height, ao, live]);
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

  const smooth = useRef({ p: 0, x: 0, y: 0 });
  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const k = live ? Math.min(1, dt * 4) : 1;
    const s = smooth.current;
    s.p += (progress.current - s.p) * k;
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
    g.scale.setScalar((0.94 + rise * 0.06) * (1 - ease(p / 0.6) * 0.08));
    const u = mat.current?.uniforms;
    if (u) {
      u.uRise!.value = rise;
      u.uContour!.value = 1 - clamp01((p - 0.3) / 0.15);
      u.uSweep!.value = p < 0.22 ? 0 : p > 0.5 ? 1.05 : ((p - 0.22) / 0.28) * 1.05;
      u.uNdviMix!.value = clamp01((p - 0.52) / 0.18);
    }
    if (shadow.current) shadow.current.uniforms.uOpacity!.value = rise;
    if (labelRoot.current) labelRoot.current.style.setProperty("--l", String(labels ? clamp01((p - 0.74) / 0.1) : 0));
    if (live && (Math.abs(progress.current - s.p) + Math.abs(pointer.current[0] - s.x) + Math.abs(pointer.current[1] - s.y) > 0.0004 || rise < 1)) invalidate();
  });

  return (
    <group ref={group}>
      <mesh geometry={geom}>
        <shaderMaterial ref={mat} vertexShader={VERT} fragmentShader={FRAG} uniforms={uniforms} extensions={{ derivatives: true } as never} />
      </mesh>
      <mesh position={[0.06, -0.08, -0.095]}>
        <planeGeometry args={[W * 1.22, H * 1.26]} />
        <shaderMaterial ref={shadow} vertexShader={SHADOW_VERT} fragmentShader={SHADOW_FRAG} uniforms={shadowUniforms} transparent depthWrite={false} />
      </mesh>
      {labels && RELIEF_LABELS.map(([name, lon, lat], i) => {
        const [x, y] = at(lon, lat);
        return (
          <Html key={name} position={[x, y, 0.16]} center zIndexRange={[2, 0]} className="dt-label" aria-hidden>
            <span ref={i === 0 ? (n) => { labelRoot.current = n?.closest(".dt") as HTMLDivElement | null; } : undefined}>{name}</span>
          </Html>
        );
      })}
    </group>
  );
}

function hasWebGL(): boolean {
  if (new URLSearchParams(location.search).get("nowebgl") === "1") return false;
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

export function DeltaTerrain({ progress, className = "", fallbackAlt, labels = true }: { progress: MutableRefObject<number>; className?: string; fallbackAlt: string; labels?: boolean }) {
  const pref = useMotion();
  const hydrated = useHydrated();
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const gl = hydrated && pref !== "off" && hasWebGL();
  const live = pref === "full" && visible;
  return (
    <div ref={host} className={`dt ${className}`}>
      {gl ? (
        <Canvas dpr={[1, window.matchMedia("(pointer: coarse)").matches ? 1.5 : 2]} camera={{ position: [0, 0, 8.6], fov: 30 }} frameloop={live ? "always" : "demand"} gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}>
          <Land progress={progress} live={live} labels={labels} />
        </Canvas>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/story/v2/sentinel-rgb.webp" alt={fallbackAlt} className="dt-fallback" />
      )}
    </div>
  );
}
