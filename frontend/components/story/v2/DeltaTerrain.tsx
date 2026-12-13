"use client";
/**
 * The real Krishna delta in 3D: Copernicus DEM heights (×5) draped with the Sentinel-2 pass of 10 Dec 2026.
 * Scroll progress (0..1, written by the parent into `progress.current`) tilts the camera down, draws contour
 * lines and cross-fades true colour into the NDVI vegetation reading. The pointer adds a small parallax.
 * Renders only while on screen and only with full motion; otherwise a still frame. No WebGL → the photo.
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
const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
/** lon/lat → plane coordinates (plane centred on the origin, north = +y). */
function at(lon: number, lat: number): [number, number] {
  const u = (lon - BBOX[0]) / (BBOX[2] - BBOX[0]);
  const v = (mercY(lat) - mercY(BBOX[1])) / (mercY(BBOX[3]) - mercY(BBOX[1]));
  return [(u - 0.5) * W, (v - 0.5) * H];
}

const VERT = /* glsl */ `
uniform sampler2D uHeight; uniform float uExag;
varying vec2 vUv; varying float vH;
void main() {
  vUv = uv;
  float h = texture2D(uHeight, uv).r;
  vH = h;
  vec3 p = position + vec3(0.0, 0.0, h * uExag);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D uRgb; uniform sampler2D uNdvi; uniform sampler2D uHeight;
uniform float uMix; uniform float uContour; uniform vec2 uTexel; uniform vec3 uFog;
varying vec2 vUv; varying float vH;
void main() {
  float hl = texture2D(uHeight, vUv - vec2(uTexel.x, 0.0)).r, hr = texture2D(uHeight, vUv + vec2(uTexel.x, 0.0)).r;
  float hd = texture2D(uHeight, vUv - vec2(0.0, uTexel.y)).r, hu = texture2D(uHeight, vUv + vec2(0.0, uTexel.y)).r;
  vec3 n = normalize(vec3((hl - hr) * 9.0, (hd - hu) * 9.0, 1.0));
  float light = clamp(dot(n, normalize(vec3(-0.55, 0.6, 0.7))), 0.0, 1.0);
  vec3 col = mix(texture2D(uRgb, vUv).rgb, texture2D(uNdvi, vUv).rgb, uMix);
  col *= 0.72 + 0.5 * light;
  // contour lines every ~15 m, brass, drawn in by scroll
  float c = fract(vH * 16.0);
  float line = 1.0 - smoothstep(0.0, fwidth(vH * 16.0) * 1.3, min(c, 1.0 - c));
  // hills only: on the flat delta the DEM noise would draw squiggles
  col = mix(col, vec3(0.85, 0.72, 0.45), line * uContour * smoothstep(0.07, 0.12, vH) * 0.85);
  // soft edge so the land floats on the page
  float edge = smoothstep(0.0, 0.07, vUv.x) * smoothstep(1.0, 0.93, vUv.x) * smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
  gl_FragColor = vec4(mix(uFog, col, edge), edge);
}`;

function Land({ progress, live }: { progress: MutableRefObject<number>; live: boolean }) {
  const [rgb, ndvi, height] = useLoader(THREE.TextureLoader, ["/story/v2/sentinel-rgb.webp", "/story/v2/sentinel-ndvi.webp", "/story/v2/delta-height.png"]);
  const group = useRef<THREE.Group>(null);
  const pointer = useRef<[number, number]>([0, 0]);
  const { gl, invalidate } = useThree();
  const mat = useRef<THREE.ShaderMaterial>(null);
  // Textures stay in their stored (sRGB) encoding: the shader writes them straight to the sRGB canvas.
  const uniforms = useMemo(() => {
    return {
      uRgb: { value: rgb }, uNdvi: { value: ndvi }, uHeight: { value: height }, uExag: { value: 0.24 },
      uMix: { value: 0 }, uContour: { value: 0 }, uTexel: { value: new THREE.Vector2(1 / 512, 1 / 427) },
      uFog: { value: new THREE.Color("#0e1a11") },
    };
  }, [rgb, ndvi, height]);

  useEffect(() => {
    const el = gl.domElement;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      // clamp: while the canvas is far down the page the raw value would tip the land edge-on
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
    const k = live ? Math.min(1, dt * 3.5) : 1;
    const s = smooth.current;
    s.p += (progress.current - s.p) * k;
    s.x += (pointer.current[0] - s.x) * k;
    s.y += (pointer.current[1] - s.y) * k;
    const t = live ? state.clock.elapsedTime : 0;
    g.rotation.x = -1.02 + s.p * 0.42 + s.y * 0.05;
    g.rotation.z = 0.32 - s.p * 0.5 + s.x * 0.08 + Math.sin(t * 0.08) * 0.03;
    g.position.y = -0.1 + s.p * 0.12;
    const u = mat.current?.uniforms;
    if (u) {
      u.uContour!.value = Math.min(1, s.p * 2.2);
      u.uMix!.value = Math.max(0, Math.min(1, (s.p - 0.45) * 2.4));
    }
    if (live && Math.abs(progress.current - s.p) + Math.abs(pointer.current[0] - s.x) > 0.0005) invalidate();
  });

  const labels: [string, number, number][] = [["Vijayawada", 80.635, 16.515], ["Krishna River", 80.585, 16.488], ["Mangalagiri hill", 80.565, 16.432], ["Prakasam Barrage", 80.6045, 16.507]];
  return (
    <group ref={group}>
      <mesh>
        <planeGeometry args={[W, H, 255, 213]} />
        <shaderMaterial ref={mat} vertexShader={VERT} fragmentShader={FRAG} uniforms={uniforms} transparent extensions={{ derivatives: true } as never} />
      </mesh>
      {labels.map(([name, lon, lat]) => {
        const [x, y] = at(lon, lat);
        return (
          <Html key={name} position={[x, y, 0.12]} center zIndexRange={[2, 0]} className="dt-label" aria-hidden>
            <span>{name}</span>
          </Html>
        );
      })}
    </group>
  );
}

function hasWebGL(): boolean {
  if (new URLSearchParams(location.search).get("nowebgl") === "1") return false;
  try {
    const c = document.createElement("canvas");
    return !!c.getContext("webgl2");
  } catch {
    return false;
  }
}

export function DeltaTerrain({ progress, className = "", fallbackAlt }: { progress: MutableRefObject<number>; className?: string; fallbackAlt: string }) {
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
        <Canvas dpr={[1, window.matchMedia("(pointer: coarse)").matches ? 1.5 : 1.75]} camera={{ position: [0, 0, 5.4], fov: 34 }} frameloop={live ? "always" : "demand"} gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}>
          <Land progress={progress} live={live} />
        </Canvas>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/story/v2/sentinel-rgb.webp" alt={fallbackAlt} className="dt-fallback" />
      )}
    </div>
  );
}
