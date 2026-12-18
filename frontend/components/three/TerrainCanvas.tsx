"use client";
/**
 * Custom R3F / WebGL Three.js shader scenes built natively for KAIROS:
 * 1. TopographicFieldCanvas — procedural watershed contour ridge plane for /features
 * 2. DecisionLoopCanvas — 3D spatial orbital loop (Observe -> Decide -> Act -> Verify) for /about
 * 3. FieldElevation3D — extruded interactive 3D farm plots colored by NDVI / NDMI / Stage
 * All GPU-paused when scrolled offscreen or motion !== "full", with clean fallback surfaces.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { useMotion } from "@/components/layout/Prefs";
import { useHydrated } from "@/lib/store";
export interface FieldPolygon {
  id: string;
  ring: ReadonlyArray<readonly [number, number]>;
}

function hasWebGL(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ 1. Topographic Field Shader */
const TOPO_VERT = /* glsl */ `
uniform float uTime;
uniform vec2 uPointer;
varying float vElev;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float a = 0.5, v = 0.0;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.04; a *= 0.5; }
  return v;
}

void main() {
  vUv = uv;
  vec3 pos = position;
  float wave = fbm(uv * 3.8 + vec2(uTime * 0.045, -uTime * 0.028) + uPointer * 0.14);
  float terrace = floor(wave * 11.0) / 11.0 * 0.45 + wave * 0.55;
  pos.z += terrace * 1.45;
  vElev = terrace;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

const TOPO_FRAG = /* glsl */ `
varying float vElev;
varying vec2 vUv;

void main() {
  float cBand = abs(fract(vElev * 14.0) - 0.5);
  float contour = 1.0 - smoothstep(0.0, 0.075, cBand);
  vec3 low = vec3(0.035, 0.145, 0.086);
  vec3 mid = vec3(0.095, 0.285, 0.165);
  vec3 gold = vec3(0.768, 0.545, 0.157);
  vec3 base = mix(low, mid, smoothstep(0.2, 0.85, vElev));
  vec3 col = mix(base, mix(vec3(0.45, 0.72, 0.42), gold, smoothstep(0.55, 0.9, vElev)), contour * 0.52);
  float edgeFade = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x)
                 * smoothstep(0.0, 0.20, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
  gl_FragColor = vec4(col, 0.92 * edgeFade + 0.08);
}
`;

function TopoPlane({ pointer, active }: { pointer: React.MutableRefObject<[number, number]>; active: boolean }) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPointer: { value: new THREE.Vector2(0, 0) } }), []);
  useFrame((state) => {
    if (!matRef.current || !active) return;
    matRef.current.uniforms.uTime!.value = state.clock.elapsedTime;
    matRef.current.uniforms.uPointer!.value.lerp(new THREE.Vector2(pointer.current[0], pointer.current[1]), 0.06);
  });
  return (
    <mesh rotation={[-1.08, 0, 0.22]} position={[0, -0.45, 0]}>
      <planeGeometry args={[10, 8, 96, 96]} />
      <shaderMaterial ref={matRef} vertexShader={TOPO_VERT} fragmentShader={TOPO_FRAG} uniforms={uniforms} transparent />
    </mesh>
  );
}

export function TopographicFieldCanvas({ className = "" }: { className?: string }) {
  const pref = useMotion();
  const hydrated = useHydrated();
  const ok = hydrated && hasWebGL();
  const [visible, setVisible] = useState(true);
  const hostRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<[number, number]>([0, 0]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { rootMargin: "100px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const live = ok && pref === "full" && visible;

  return (
    <div
      ref={hostRef}
      className={className}
      aria-hidden
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        pointer.current = [((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)];
      }}
    >
      {ok && pref !== "off" ? (
        <Canvas dpr={[1, 1.75]} camera={{ position: [0, 1.4, 4.4], fov: 42 }} frameloop={live ? "always" : "demand"} gl={{ alpha: true, antialias: true }}>
          <TopoPlane pointer={pointer} active={live} />
        </Canvas>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ 2. Spatial Decision Loop 3D */
function OrbitalLoop({ activeStage, animated }: { activeStage: number; animated: boolean }) {
  const group = useRef<THREE.Group>(null);
  const colors = ["#114b2b", "#19647e", "#c48b28", "#266d45"];
  useFrame((state) => {
    if (!group.current || !animated) return;
    group.current.rotation.y = state.clock.elapsedTime * 0.22;
    group.current.rotation.x = Math.sin(state.clock.elapsedTime * 0.35) * 0.08 + 0.38;
  });
  return (
    <group ref={group} rotation={[0.38, 0.3, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.65, 0.025, 16, 96]} />
        <meshStandardMaterial color="#c48b28" metalness={0.55} roughness={0.35} />
      </mesh>
      <mesh rotation={[Math.PI / 2.25, 0.4, 0]}>
        <torusGeometry args={[1.98, 0.012, 12, 96]} />
        <meshStandardMaterial color="#22643f" metalness={0.3} roughness={0.5} transparent opacity={0.45} />
      </mesh>
      {[0, 1, 2, 3].map((idx) => {
        const a = (idx / 4) * Math.PI * 2;
        const isSel = activeStage === idx;
        return (
          <mesh key={idx} position={[Math.cos(a) * 1.65, 0, Math.sin(a) * 1.65]} scale={isSel ? 1.32 : 1}>
            <icosahedronGeometry args={[0.24, 1]} />
            <meshStandardMaterial
              color={colors[idx]}
              emissive={isSel ? colors[idx] : "#000000"}
              emissiveIntensity={isSel ? 0.45 : 0}
              metalness={0.25}
              roughness={0.28}
            />
          </mesh>
        );
      })}
      <mesh>
        <octahedronGeometry args={[0.42, 0]} />
        <meshStandardMaterial color="#0b2e1b" metalness={0.65} roughness={0.22} />
      </mesh>
    </group>
  );
}

export function DecisionLoopCanvas({ activeStage = 0, className = "" }: { activeStage?: number; className?: string }) {
  const pref = useMotion();
  const hydrated = useHydrated();
  const ok = hydrated && hasWebGL();
  if (!ok || pref === "off") return null;
  return (
    <div className={className} aria-hidden>
      <Canvas dpr={[1, 1.75]} camera={{ position: [0, 0.4, 4.9], fov: 38 }} frameloop={pref === "full" ? "always" : "demand"} gl={{ alpha: true, antialias: true }}>
        <ambientLight intensity={1.1} />
        <directionalLight position={[4, 6, 4]} intensity={1.8} color="#fff7e6" />
        <directionalLight position={[-4, -2, -2]} intensity={0.7} color="#7bd0a2" />
        <OrbitalLoop activeStage={activeStage} animated={pref === "full"} />
      </Canvas>
    </div>
  );
}

/* ------------------------------------------------------------------ 3. Extruded 3D Field Parcels */
function ExtrudedFields({
  fields,
  selectedId,
  onSelect,
  colorFor,
}: {
  fields: FieldPolygon[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  colorFor: (id: string) => string;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const { centerX, centerY, shapes } = useMemo(() => {
    const pts = fields.flatMap((f) => f.ring);
    const lons = pts.map((p) => p[0]);
    const lats = pts.map((p) => p[1]);
    const cx = (Math.min(...lons) + Math.max(...lons)) / 2;
    const cy = (Math.min(...lats) + Math.max(...lats)) / 2;
    const sc = 3800;
    const list = fields.map((f) => {
      const sh = new THREE.Shape();
      f.ring.forEach(([lo, la], idx) => {
        const x = (lo - cx) * sc;
        const y = (la - cy) * sc;
        if (idx === 0) sh.moveTo(x, y);
        else sh.lineTo(x, y);
      });
      sh.closePath();
      return { id: f.id, shape: sh };
    });
    return { centerX: cx, centerY: cy, shapes: list };
  }, [fields]);

  useFrame((state) => {
    if (!groupRef.current) return;
    groupRef.current.rotation.z = Math.sin(state.clock.elapsedTime * 0.25) * 0.04;
  });

  void centerX;
  void centerY;

  return (
    <group ref={groupRef} rotation={[-0.78, 0, 0.14]} position={[0, 0.2, 0]}>
      <gridHelper args={[10, 20, "#4c6d56", "#cfd8ce"]} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -0.02]} />
      {shapes.map(({ id, shape }) => {
        const sel = selectedId === id;
        const depth = sel ? 0.34 : 0.16;
        return (
          <mesh
            key={id}
            position={[0, 0, sel ? 0.05 : 0]}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(id);
            }}
          >
            <extrudeGeometry args={[shape, { depth, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 }]} />
            <meshStandardMaterial
              color={colorFor(id)}
              emissive={sel ? "#114b2b" : "#000000"}
              emissiveIntensity={sel ? 0.35 : 0}
              roughness={0.42}
              metalness={0.12}
            />
          </mesh>
        );
      })}
    </group>
  );
}

export function FieldElevation3D({
  fields,
  selectedId,
  onSelect,
  colorFor,
}: {
  fields: FieldPolygon[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  colorFor: (id: string) => string;
}) {
  const hydrated = useHydrated();
  const ok = hydrated && hasWebGL();
  if (!ok) {
    return (
      <div className="empty" style={{ margin: 16 }}>
        <p className="empty-t">3D WebGL unavailable on this browser context</p>
        <p className="meta">Switch back to 2D Map view to inspect fields.</p>
      </div>
    );
  }
  return (
    <div style={{ width: "100%", height: "100%", minHeight: 380 }}>
      <Canvas dpr={[1, 1.75]} camera={{ position: [0, -2.5, 5.6], fov: 40 }} gl={{ alpha: true, antialias: true }}>
        <ambientLight intensity={1.15} />
        <directionalLight position={[4, 6, 6]} intensity={1.6} color="#fff7e2" />
        <ExtrudedFields fields={fields} selectedId={selectedId} onSelect={onSelect} colorFor={colorFor} />
      </Canvas>
    </div>
  );
}
