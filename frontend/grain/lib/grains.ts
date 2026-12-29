/**
 * Paddy in real time, for scenes that sit beside the rendered film. Import it dynamically: it pulls in three.
 *
 * - `loadGrain` reads the meshes and maps exported from the same model the film uses.
 * - `Lens` is a camera, not a post-processing chain: it averages several exposures of the scene inside one shutter, each with its
 *   own moment, lens point and sub-pixel offset. That one step gives motion blur, depth of field, soft sun shadows and clean edges.
 * - `grainMaterial` and `huskMaterial` are lit by one low warm sun and an open sky, then graded like the film (AgX).
 * Colours leave the shaders display-encoded and premultiplied, so a canvas lies over a photograph or a page colour without a seam.
 */
import {
  AddEquation, AlwaysDepth, BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, CustomBlending, DepthTexture, DoubleSide, DynamicDrawUsage, FileLoader, FrontSide, GLSL3, HalfFloatType, InstancedBufferAttribute, InstancedMesh,
  LessEqualCompare, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, Matrix4, Mesh, NearestFilter, NoBlending, NoColorSpace, NoToneMapping, OneFactor, OrthographicCamera, PerspectiveCamera, RepeatWrapping,
  Scene, ShaderMaterial, SRGBColorSpace, TextureLoader, UnsignedByteType, UnsignedIntType, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, type Camera, type IUniform, type Object3D, Texture,
} from "three";

import { flipped } from "./frames";
import { chip, learnChip, quietContext, turnstile } from "./gl";
export * as THREE from "three";

/** Sun direction in screen space (right, up, toward the reader). It is the film's own sun: 33 degrees high, from the upper left. */
export const SUN = new Vector3(-0.754, 0.368, 0.545).normalize();

export { random } from "./random";
/** Low-discrepancy points: every exposure adds something new, so eight already look like many. */
export const halton = (i: number, b: number) => { let f = 1, r = 0; for (let k = i + 1; k > 0; k = Math.floor(k / b)) { f /= b; r += f * (k % b); } return r; };

export interface GrainAssets { near: BufferGeometry; far: BufferGeometry; /** 112 faces, for grains under a hundred pixels long. */ small: BufferGeometry; color: Texture; normal: Texture; dispose: () => void }

function mesh(buf: ArrayBuffer) {
  const [n = 0, m = 0] = new Uint32Array(buf, 0, 2); const g = new BufferGeometry(); let o = 8;
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) { g.setAttribute(name, new BufferAttribute(new Float32Array(buf, o, n * size), size)); o += n * size * 4; }
  g.setIndex(new BufferAttribute(new Uint16Array(buf, o, m), 1)); return g;
}

/** A lighter weave over the points of the near mesh, every other meridian and ring: a quarter of the work, for grain on the move. The surface keeps its fine normals; at rest the full mesh returns. */
export function lighter(g: BufferGeometry) {
  const idx: number[] = [], flip = g.getIndex()!.array[0]! !== 0;
  for (let r = 0; r < 34; r += 2) for (let c = 0; c < 28; c += 2) { const i = r * 29 + c, d = i + 58, q = [i, i + 2, d + 2, i, d + 2, d]; idx.push(...(flip ? q.reverse() : q)); }
  return new BufferAttribute(new Uint16Array(idx), 1);
}

/** Every fourth meridian of the near mesh and nine of its rings. */
function thin(g: BufferGeometry) {
  const rows = [0, 3, 7, 12, 17, 22, 27, 31, 34], cols = [0, 4, 8, 12, 16, 20, 24, 28], out = new BufferGeometry(), idx: number[] = [];
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) { const a = g.getAttribute(name).array, d: number[] = []; for (const r of rows) for (const c of cols) for (let k = 0; k < size; k++) d.push(a[(r * 29 + c) * size + k]!); out.setAttribute(name, new BufferAttribute(new Float32Array(d), size)); }
  const old = g.getIndex()!.array; const flip = old[0]! !== 0; // keep the winding of the source
  for (let r = 0; r < 8; r++) for (let c = 0; c < 7; c++) { const i = r * 8 + c, q = [i, i + 1, i + 9, i, i + 9, i + 8]; idx.push(...(flip ? q.reverse() : q)); }
  out.setIndex(idx); return out;
}

export async function loadGrain(): Promise<GrainAssets> {
  const bin = new FileLoader(); bin.setResponseType("arraybuffer"); const base = "/grain/mesh/";
  // decoded in a worker: an <img> is decoded on the page at the moment it goes to the graphics chip, a tenth of a second and more on a phone
  const tex = async (url: string) => { const b = await flipped(url).catch(() => null); if (!b) return new TextureLoader().loadAsync(url); const t = new Texture(b); t.flipY = false; t.needsUpdate = true; t.addEventListener("dispose", () => b.close()); return t; };
  const [a, b, color, normal] = await Promise.all([bin.loadAsync(`${base}grain-near.bin`), bin.loadAsync(`${base}grain-far.bin`), tex(`${base}grain-color.webp`), tex(`${base}grain-normal.webp`)]);
  color.colorSpace = SRGBColorSpace; normal.colorSpace = NoColorSpace;
  for (const t of [color, normal]) { t.wrapS = RepeatWrapping; t.wrapT = ClampToEdgeWrapping; t.anisotropy = 4; t.minFilter = LinearMipmapLinearFilter; }
  const near = mesh(a as ArrayBuffer), far = mesh(b as ArrayBuffer), small = thin(near);
  return { near, far, small, color, normal, dispose: () => { near.dispose(); far.dispose(); small.dispose(); color.dispose(); normal.dispose(); } };
}

/** An empty husk: one thin open shell, dished and a little twisted, as it leaves the grain. Same length and axis as the grain. */
export function huskGeometry(nu = 8, nv = 14) {
  const p: number[] = [], uv: number[] = [], idx: number[] = []; const prof = (v: number) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(v, 0.86) * 0.985 + 0.012)), 0.72);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = (i / nu) * 2 - 1, v = j / nv, w = prof(v), a = u * 1.72, tw = (v - 0.5) * 0.35, x = Math.sin(a) * w * 0.135, y = (Math.cos(a) - 0.55) * w * 0.15 + 0.10 * (v - 0.5) ** 2 + 0.006 * Math.cos(u * 14) * w;
    p.push(x * Math.cos(tw) - y * Math.sin(tw), x * Math.sin(tw) + y * Math.cos(tw), v - 0.5); uv.push(u, v);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * (nu + 1) + i; idx.push(k, k + 1, k + nu + 2, k, k + nu + 2, k + nu + 1); }
  const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3)); g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/** A broken awn or a splinter of straw: a bent, tapering bristle. */
export function awnGeometry(n = 9) {
  const p: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i < 4; i++) { const v = j / n, a = (i / 3) * Math.PI * 2, r = 0.0085 * (1 - v * 0.75), b = 0.16 * (v - 0.5) ** 2 + 0.03 * Math.sin(v * 5); p.push(Math.cos(a) * r + b, Math.sin(a) * r, v - 0.5); uv.push((i / 3) * 2 - 1, v); }
  for (let j = 0; j < n; j++) for (let i = 0; i < 3; i++) { const k = j * 4 + i; idx.push(k, k + 1, k + 5, k, k + 5, k + 4); }
  const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3)); g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/** Per-instance tint, in the proportions of the rendered heap: mostly gold and straw, some still green, a few rubbed brown. */
export function tints(n: number, rnd: () => number) {
  const stops: [number, number, number, number][] = [[0, 0.84, 0.93, 0.6], [0.22, 0.98, 1, 0.92], [0.55, 1.04, 1, 0.96], [0.8, 1.06, 1.0, 1.02], [0.94, 0.88, 0.76, 0.66], [1, 0.58, 0.45, 0.34]];
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = rnd(); let k = 1; while (k < stops.length - 1 && r > stops[k]![0]) k++;
    const a = stops[k - 1]!, b = stops[k]!, t = (r - a[0]) / (b[0] - a[0]), l = 0.9 + rnd() * 0.2;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = (a[c + 1]! + (b[c + 1]! - a[c + 1]!) * t) * l;
  }
  return out;
}

/* ---- light ------------------------------------------------------------------------------------------------------- */
const LIGHT = /* glsl */ `
uniform vec3 uSun, uUp, uSunCol, uSky, uBounce; uniform float uExposure;
/* The film's grade: AgX with its medium-high contrast look. The last colour matrix is fitted to straw and husk colours (mean error
   under one step in 255 against the full transform), which saves two power functions a channel. */
const mat3 IN = mat3(.54481, .14042, .08882, .37380, .75411, .17886, .08138, .10540, .73232), OUT = mat3(1.8854, -.3861, -.2284, -.7968, 1.4220, -.4798, -.0744, -.0326, 1.7569);
vec3 grade(vec3 c) {
  c = clamp((log2(max(IN * (c * uExposure), 1e-6)) + 12.47393) / 16.5, 0., 1.); vec3 a = c * c, b = a * a;
  c = 15.5 * b * a - 40.14 * b * c + 31.96 * b - 6.868 * a * c + .4298 * a + .1191 * c - .00232; c = clamp(OUT * pow(max(c, 0.), vec3(1.16)) - vec3(.002, .001, .0068), 0., 1.);
  // the print grade of the shipped film (asset-pipeline/grain/pack-film.mjs): warm shadows, contrast 1.06, saturation 1.10, gamma .86
  c = clamp(c + (vec3(.034, .004, -.028) * (1. - c) + vec3(.012, 0., -.010)) * (1. - c), 0., 1.); float y = dot(c, vec3(.299, .587, .114)); c = (y - .5) * 1.06 + .5 + (c - y) * 1.17;
  return pow(clamp(c, 0., 1.), vec3(1.163));
}
/* Sun, open sky, light thrown back by the ground, and sun that has passed through the husk; the mirror part comes out as glint. */
vec3 lit(vec3 n, vec3 v, vec3 alb, float rough, float sun, float ao, float thin, out vec3 glint) {
  float nl = dot(n, uSun), nv = max(dot(n, v), .04); vec3 h = normalize(uSun + v); float nh = max(dot(n, h), 0.), vh = max(dot(v, h), 0.);
  float a = rough * rough, a2 = a * a, q = nh * nh * (a2 - 1.) + 1., d = a2 / (3.1416 * q * q), k = a * .5, l = max(nl, 0.);
  float g = .25 / ((l * (1. - k) + k) * (nv * (1. - k) + k) + 1e-4), f = .036 + .964 * pow(1. - vh, 5.), fe = .036 + (1. - rough) * pow(1. - nv, 5.);
  vec3 sky = mix(uBounce, uSky, .5 + .5 * dot(n, uUp)) * ao;
  float wrap = max((nl + .22) / 1.22, 0.); wrap = mix(l, wrap * wrap, .4);
  vec3 back = alb * vec3(1.25, .95, .55) * thin * pow(max(dot(-n, uSun) * .5 + .5, 0.), 2.) * (.35 + .65 * pow(max(dot(-v, uSun) * .5 + .5, 0.), 2.));
  glint = uSunCol * sun * (min(d * g * f, 6.) * l) + mix(uBounce, uSky, .5 + .5 * dot(reflect(-v, n), uUp)) * fe * ao; return uSunCol * sun * (wrap / 3.1416 + back) + sky;
}`;

/** Default placement: the instance matrix. A scene may replace it with its own motion, computed on the GPU from `uT`. */
const PLACE = /* glsl */ `void place(out vec3 P, out mat3 R, out float S, out float ao) { mat4 m = instanceMatrix; S = length(m[0].xyz); P = m[3].xyz; R = mat3(m) / S; ao = 1.; }`;

export interface LightSet { sun: Vector3; up: Vector3; sunCol: Color; sky: Color; bounce: Color; exposure: number }
/** Evening on the drying sheet, seen from above: one low warm sun, and a little blue back from the tarpaulin. */
export const onSheet = (): LightSet => ({ sun: SUN.clone(), up: new Vector3(0, 0, 1), sunCol: new Color().setRGB(9.6, 7.3, 4.6), sky: new Color().setRGB(0.10, 0.14, 0.24), bounce: new Color().setRGB(0.02, 0.055, 0.14), exposure: 0.66 });
/** Light in open air on a hazy morning: pale from every side, still one sun. */
export const inAir = (): LightSet => ({ sun: SUN.clone(), up: new Vector3(0, 1, 0), sunCol: new Color().setRGB(11, 8.8, 6.2), sky: new Color().setRGB(0.42, 0.48, 0.57), bounce: new Color().setRGB(0.3, 0.28, 0.24), exposure: 0.66 });
/** Grain thrown at the lens out of the evening pour: one warm sun, the rest nearly dark. */
export const atDusk = (): LightSet => ({ ...inAir(), sunCol: new Color().setRGB(9.4, 6.9, 4.2), sky: new Color().setRGB(0.085, 0.115, 0.19), bounce: new Color().setRGB(0.05, 0.05, 0.06), exposure: 0.62 });
/** The same air for things that hang in it: haze is bright from below as well, so shadows stay open. */
export const inHaze = (): LightSet => ({ ...inAir(), sunCol: new Color().setRGB(10, 8.1, 5.6), sky: new Color().setRGB(0.96, 0.95, 0.94), bounce: new Color().setRGB(0.8, 0.72, 0.58) });
const lightUniforms = (l: LightSet): Record<string, IUniform> => ({ uSun: { value: l.sun }, uUp: { value: l.up }, uSunCol: { value: l.sunCol }, uSky: { value: l.sky }, uBounce: { value: l.bounce }, uExposure: { value: l.exposure } });

export interface GrainOptions { light: LightSet; place?: string; uniforms?: Record<string, IUniform>; fine?: boolean; shadow?: SunMap; ground?: number; /** Placement returns how much sun and sky reach the grain through the ones around it. */ crowd?: boolean; /** Stains of its own for every grain, for still, close views. */ stains?: boolean }

/** Husk of a ripe grain. `fine` adds the pebbled surface and stains, lit in every pixel (near mesh). Small grains are lit at their corners. */
export function grainMaterial(a: GrainAssets, o: GrainOptions) {
  return new ShaderMaterial({
    glslVersion: GLSL3, side: FrontSide, blending: NoBlending,
    defines: { ...(o.fine ? { FINE: 1 } : {}), ...(o.shadow ? { SHADOW: 1 } : {}), ...(o.crowd ? { CROWD: 1 } : {}), ...(o.stains ? { STAINS: 1 } : {}), ...(o.ground !== undefined ? { GROUND: o.ground.toFixed(4) } : {}) },
    uniforms: { ...lightUniforms(o.light), uMap: { value: a.color }, uNrm: { value: a.normal }, ...(o.shadow?.uniforms ?? {}), ...(o.uniforms ?? {}) },
    vertexShader: /* glsl */ `
      in vec3 aTint; out vec3 vN, vT, vB, vW, vTint; out vec2 vUv; out float vAo; flat out vec3 vOwn; ${o.fine ? "" : `out vec3 vLit, vGlint; ${LIGHT} ${o.shadow ? SunMap.glsl : ""}`} ${o.place ?? PLACE}
      void main() {
        vec3 P; mat3 R; float S, ao; place(P, R, S, ao); vOwn = fract(vec3(gl_InstanceID) * vec3(.6180, .7549, .5698) + .31);
        vN = R * normal; vT = R * normalize(vec3(normal.y, -normal.x, 1e-4)); vB = R[2]; vUv = uv; vTint = aTint; vAo = ao;
        vec4 w = vec4(P + R * (position * S), 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
        #ifndef FINE
          float sun = 1.; vec3 n = normalize(vN), v = normalize(cameraPosition - vW), g;
          #ifdef CROWD
            sun = ao;
          #endif
          #ifdef SHADOW
            sun *= sunlight(vW + n * .05);
          #endif
          vLit = lit(n, v, vec3(1.), .5, sun, ao, .10, g); vGlint = g;
        #endif
      }`,
    fragmentShader: o.fine ? /* glsl */ `
      precision highp float; in vec3 vN, vT, vB, vW, vTint; in vec2 vUv; in float vAo; flat in vec3 vOwn; out vec4 o; uniform sampler2D uMap, uNrm; ${LIGHT} ${o.shadow ? SunMap.glsl : ""}
      void main() {
        vec3 n = normalize(vN), alb = texture(uMap, vUv).rgb * vTint;
        #ifdef FINE
          #ifdef STAINS
          // every grain wears its own stains: the map's fine detail over broad marks read from another part of it
          vec2 q = vec2(vUv.x + vOwn.x, .25 + .5 * (.5 + .5 * sin(vUv.y * (2. + 2.4 * vOwn.z) + vOwn.y * 6.283)));
          alb *= mix(vec3(1.), clamp(textureLod(uMap, q, 4.2).rgb / textureLod(uMap, vec2(vUv.x, clamp(vUv.y, .22, .86)), 4.2).rgb, .45, 1.7), .9);
          #endif
          vec3 m = texture(uNrm, vUv).xyz * 2. - 1.; n = normalize(m.z * n - m.x * 1.5 * normalize(vT) - m.y * 1.5 * normalize(vB));
        #endif
        vec3 v = normalize(cameraPosition - vW); float sun = 1., ao = vAo;
        #ifdef SHADOW
          sun = sunlight(vW + n * .012);
        #endif
        #ifdef CROWD
          sun *= vAo;
        #endif
        #ifdef GROUND
          ao *= mix(.36, 1., smoothstep(-.05, .24, vW.z - GROUND + n.z * .10));
        #endif
        vec3 g; o = vec4(grade(alb * lit(n, v, alb, .46, sun, ao, .16, g) + g), 1.);
      }` : /* glsl */ `
      precision highp float; in vec3 vLit, vGlint, vTint; in vec2 vUv; out vec4 o; uniform sampler2D uMap; ${LIGHT}
      void main() { o = vec4(grade(texture(uMap, vUv).rgb * vTint * vLit + vGlint), 1.); }`,
  });
}

/** Empty husks and awns: thin enough that most of the light goes through them. */
export function huskMaterial(o: { light: LightSet; place?: string; uniforms?: Record<string, IUniform>; awn?: boolean }) {
  return new ShaderMaterial({
    glslVersion: GLSL3, side: DoubleSide, blending: NoBlending, defines: o.awn ? { AWN: 1 } : {}, uniforms: { ...lightUniforms(o.light), ...(o.uniforms ?? {}) },
    vertexShader: /* glsl */ `
      in vec3 aTint; out vec3 vN, vW, vTint; out vec2 vUv; out float vAo; ${o.place ?? PLACE}
      void main() { vec3 P; mat3 R; float S, ao; place(P, R, S, ao); vN = R * normal; vUv = uv; vTint = aTint; vAo = ao; vec4 w = vec4(P + R * (position * S), 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      precision highp float; in vec3 vN, vW, vTint; in vec2 vUv; in float vAo; out vec4 o; ${LIGHT}
      void main() {
        vec3 v = normalize(cameraPosition - vW), n = normalize(vN); if (dot(n, v) < 0.) n = -n;
        float vein = pow(.5 + .5 * cos(vUv.x * 12.6), 6.), rim = smoothstep(.80, 1., abs(vUv.x)), base = smoothstep(.16, 0., vUv.y);
        #ifdef AWN
          vec3 alb = vec3(.70, .52, .24) * vTint;
        #else
          vec3 alb = mix(vec3(.80, .63, .31), vec3(.90, .78, .50), vein * .7 + rim * .4) * vTint; alb = mix(alb, vec3(.50, .33, .16), base * .5 + .3 * smoothstep(.93, 1., vUv.y));
        #endif
        float nl = dot(n, uSun), front = max(nl, 0.), through = max(-nl, 0.);
        vec3 sky = mix(uBounce, uSky, .5 + .5 * dot(n, uUp)) * .62 + mix(uBounce, uSky, .5 - .5 * dot(n, uUp)) * .38;
        vec3 h = normalize(uSun + v); float s = pow(max(dot(n, h), 0.), 26.) * .16;
        vec3 c = alb * (uSunCol * (front * .74 + through * .62 * vec3(1., .86, .62)) / 3.1416 + sky * vAo) + uSunCol * s * front;
        o = vec4(grade(c), 1.);
      }`,
  });
}

/** Instanced mesh on a private copy of the geometry's attribute list, so scenes can add their own per-instance data. */
export function instances(geo: BufferGeometry, mat: ShaderMaterial, n: number, data: Record<string, [Float32Array, number]>) {
  const g = new BufferGeometry(); g.setIndex(geo.getIndex()); for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.getAttribute(k));
  for (const [k, [a, size]] of Object.entries(data)) g.setAttribute(k, new InstancedBufferAttribute(a, size));
  const m = new InstancedMesh(g, mat, n); m.frustumCulled = false; return m;
}

/** Many free bodies, each known at the opening and the closing of the shutter. The processor writes both, the card moves between them. */
const MOMENTS = /* glsl */ `uniform float uShut; in vec4 aP, aV, aQ, aR;
void place(out vec3 P, out mat3 R, out float S, out float ao) {
  P = aP.xyz + aV.xyz * uShut; S = aP.w; ao = aV.w; vec4 q = normalize(mix(aQ, aR, uShut)); vec3 a = q.xyz * 2.; float x = q.x * a.x, y = q.y * a.y, z = q.z * a.z, xy = q.x * a.y, xz = q.x * a.z, yz = q.y * a.z, wx = q.w * a.x, wy = q.w * a.y, wz = q.w * a.z;
  R = mat3(1. - y - z, xy + wz, xz - wy, xy - wz, 1. - x - z, yz + wx, xz + wy, yz - wx, 1. - x - y);
}`;
export class Flock {
  static shut: IUniform = { value: 0 };
  static place = MOMENTS;
  readonly mesh: InstancedMesh; private data: Record<"aP" | "aV" | "aQ" | "aR" | "aTint", InstancedBufferAttribute>; count = 0;
  constructor(geo: BufferGeometry, mat: ShaderMaterial, readonly max: number) {
    const f = (k: number) => [new Float32Array(max * k), k] as [Float32Array, number]; this.mesh = instances(geo, mat, max, { aP: f(4), aV: f(4), aQ: f(4), aR: f(4), aTint: f(3) });
    const at = (k: string) => this.mesh.geometry.getAttribute(k) as InstancedBufferAttribute; this.data = { aP: at("aP"), aV: at("aV"), aQ: at("aQ"), aR: at("aR"), aTint: at("aTint") }; for (const a of Object.values(this.data)) a.setUsage(DynamicDrawUsage);
  }
  begin() { this.count = 0; }
  /** Position, size and light at opening; position at closing; the two attitudes; tint `t` read from `tint` at `i`. */
  add(x: number, y: number, z: number, size: number, light: number, x1: number, y1: number, z1: number, q: Quat, r: Quat, tint: Float32Array, i: number) {
    if (this.count >= this.max) return; const k = this.count++, o = k * 4, d = this.data, P = d.aP.array, V = d.aV.array, Q = d.aQ.array, R = d.aR.array, T = d.aTint.array; const s = q.x * r.x + q.y * r.y + q.z * r.z + q.w * r.w < 0 ? -1 : 1;
    P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = size; V[o] = x1 - x; V[o + 1] = y1 - y; V[o + 2] = z1 - z; V[o + 3] = light; Q[o] = q.x; Q[o + 1] = q.y; Q[o + 2] = q.z; Q[o + 3] = q.w; R[o] = r.x * s; R[o + 1] = r.y * s; R[o + 2] = r.z * s; R[o + 3] = r.w * s; T[k * 3] = tint[i * 3]!; T[k * 3 + 1] = tint[i * 3 + 1]!; T[k * 3 + 2] = tint[i * 3 + 2]!;
  }
  end() { this.mesh.count = this.count; this.mesh.visible = this.count > 0; for (const a of Object.values(this.data)) { a.clearUpdateRanges(); a.addUpdateRange(0, this.count * a.itemSize); a.needsUpdate = true; } }
}
export interface Quat { x: number; y: number; z: number; w: number }
/** a then b, written into out. */
export const qmul = (a: Quat, b: Quat, o: Quat) => { const { x, y, z, w } = a; o.x = b.w * x + b.x * w + b.y * z - b.z * y; o.y = b.w * y - b.x * z + b.y * w + b.z * x; o.z = b.w * z + b.x * y - b.y * x + b.z * w; o.w = b.w * w - b.x * x - b.y * y - b.z * z; return o; };
export const qset = (o: Quat, ax: number, ay: number, az: number, t: number) => { const s = Math.sin(t / 2); o.x = ax * s; o.y = ay * s; o.z = az * s; o.w = Math.cos(t / 2); return o; };

/* ---- sun shadows -------------------------------------------------------------------------------------------------- */
/** One depth map from the sun. The Lens moves the sun inside its own disc between exposures, which is what softens the edge. */
export class SunMap {
  static glsl = /* glsl */ `
    uniform mediump sampler2DShadow uSunMap; uniform mat4 uSunMat;
    float sunlight(vec3 w) {
      vec3 q = (uSunMat * vec4(w, 1.)).xyz; if (min(q.x, q.y) < 0. || max(q.x, q.y) > 1.) return 1.; q.z -= .0012;
      const float e = .00075; return .25 * (texture(uSunMap, q + vec3(-e, -e * .4, 0.)) + texture(uSunMap, q + vec3(e * .4, -e, 0.)) + texture(uSunMap, q + vec3(e, e * .4, 0.)) + texture(uSunMap, q + vec3(-e * .4, e, 0.)));
    }`;
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1); readonly target: WebGLRenderTarget; readonly uniforms: Record<string, IUniform>;
  private bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1); private dir = new Vector3(); private side = new Vector3(); private lift = new Vector3();
  constructor(size: number) {
    this.target = new WebGLRenderTarget(size, size, { minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false });
    const d = new DepthTexture(size, size, UnsignedIntType); d.compareFunction = LessEqualCompare; d.minFilter = d.magFilter = LinearFilter; this.target.depthTexture = d;
    this.uniforms = { uSunMap: { value: d }, uSunMat: { value: new Matrix4() } };
  }
  /** Frame a box of half sizes (hx, hy) around `c`, depth `h`, from a sun moved by (a, b) radians. */
  aim(sun: Vector3, c: Vector3, hx: number, hy: number, h: number, a = 0, b = 0) {
    this.side.set(-sun.y, sun.x, 0).normalize(); this.lift.crossVectors(sun, this.side); this.dir.copy(sun).addScaledVector(this.side, a).addScaledVector(this.lift, b).normalize();
    const k = this.camera, r = Math.hypot(hx, hy) + h; k.up.copy(this.lift); k.position.copy(c).addScaledVector(this.dir, r * 1.5); k.lookAt(c); k.left = -r; k.right = r; k.top = r; k.bottom = -r; k.near = 0; k.far = r * 3; k.updateProjectionMatrix(); k.updateMatrixWorld();
    (this.uniforms.uSunMat!.value as Matrix4).multiplyMatrices(this.bias, k.projectionMatrix).multiply(k.matrixWorldInverse);
  }
  render(r: WebGLRenderer, scene: Scene) { r.setRenderTarget(this.target); r.clear(true, true, false); r.render(scene, this.camera); r.setRenderTarget(null); }
  dispose() { this.target.depthTexture?.dispose(); this.target.dispose(); }
}
/** Writes depth only, for the sun's view. */
export const depthMaterial = (place?: string, uniforms: Record<string, IUniform> = {}) => new ShaderMaterial({
  glslVersion: GLSL3, side: DoubleSide, uniforms, vertexShader: `${place ?? PLACE} void main() { vec3 P; mat3 R; float S, ao; place(P, R, S, ao); gl_Position = projectionMatrix * viewMatrix * vec4(P + R * (position * S), 1.); }`, fragmentShader: "precision lowp float; out vec4 o; void main() { o = vec4(1.); }",
});

/* ---- the camera --------------------------------------------------------------------------------------------------- */
const screenQuad = () => { const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); return g; };
const QUAD_VS = "out vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }";

export interface Exposure { samples: number; /** The picture rests: all the pixels there are, whatever the chip. */ still?: boolean; /** Shutter as a fraction handed to `each`. */ shutter?: number; /** Lens radius in world units and the distance held sharp. */ aperture?: number; focus?: number; each?: (moment: number, k: number) => void; /** Fraction of the canvas resolution, for pictures that are all movement. */ part?: number }

export class Lens {
  readonly renderer: WebGLRenderer; readonly canvas: HTMLCanvasElement; readonly camera = new PerspectiveCamera(35, 1, 0.1, 2000);
  width = 1; height = 1; ratio = 1;
  /** 0 is full quality. Rises when frames run late; each step costs a little sharpness, never the picture. */
  level = chip.level;
  /** Back to the best this chip can keep up with. */
  settle() { this.level = Math.max(0, chip.level - 1); }
  private pass: WebGLRenderTarget; private sum: WebGLRenderTarget; private quad: Mesh; private quadScene = new Scene(); private add: ShaderMaterial; private show: ShaderMaterial; private ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** Nothing is drawn: an empty sheet over the whole screen still costs the graphics chip as much as a full one, so it is taken away. */
  private blank = true;
  private gate: ReturnType<typeof turnstile>;
  /** The last picture is done: ask before drawing another. */
  get free() { return this.gate.free(); }
  /** Stops listening for a phone that takes the graphics back: closing the picture oneself looks the same. */
  private deaf = () => {};
  private deep: boolean; private late = 0; private seen = 0; private last = 0;
  private constructor(canvas: HTMLCanvasElement, renderer: WebGLRenderer, private maxRatio: number) {
    this.canvas = canvas; this.renderer = renderer; this.gate = turnstile(renderer.getContext() as WebGL2RenderingContext); renderer.outputColorSpace = LinearSRGBColorSpace; renderer.toneMapping = NoToneMapping; renderer.autoClear = false; renderer.setClearColor(0, 0);
    const deep = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
    this.deep = deep; this.pass = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
    this.sum = new WebGLRenderTarget(1, 1, { type: deep ? HalfFloatType : UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: false });
    const fs = "precision highp float; uniform sampler2D uTex; uniform float uW; uniform float uPart; in vec2 vUv; out vec4 o; void main() { o = texture(uTex, vUv * uPart) * uW; }";
    const quad = (tex: Texture, blend: boolean) => new ShaderMaterial({ glslVersion: GLSL3, vertexShader: QUAD_VS, fragmentShader: fs, uniforms: { uTex: { value: tex }, uW: { value: 1 }, uPart: { value: 1 } }, depthTest: false, depthWrite: false, depthFunc: AlwaysDepth, ...(blend ? { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor } : { blending: NoBlending }) });
    this.add = quad(this.pass.texture, true); this.show = quad(this.sum.texture, false); this.quad = new Mesh(screenQuad(), this.add); this.quad.frustumCulled = false; this.quadScene.add(this.quad);
  }
  /** Null when the browser has no WebGL2: the page keeps its text and pictures. */
  static async open(host: HTMLElement, maxRatio = 1.25, onLost?: () => void): Promise<Lens | null> {
    const c = document.createElement("canvas"); c.setAttribute("aria-hidden", "true"); c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;visibility:hidden";
    try { const context = await quietContext(c, { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" }); if (!context) return null; await learnChip(); const r = new WebGLRenderer({ canvas: c, context, alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false }); r.debug.checkShaderErrors = process.env.NODE_ENV !== "production"; host.appendChild(c); const lens = new Lens(c, r, maxRatio); if (onLost) { const lost = () => { c.style.visibility = "hidden"; onLost(); }; c.addEventListener("webglcontextlost", lost, { once: true }); lens.deaf = () => c.removeEventListener("webglcontextlost", lost); } return lens; } catch { return null; }
  }
  /** Build the graphics programs while the scene is still off screen, without stopping the page; they would otherwise be built on the first frame. */
  async warm(scene: Scene) { const r = this.renderer; r.setRenderTarget(this.pass); const a = r.compileAsync(scene, this.camera); r.setRenderTarget(this.sum); const b = r.compileAsync(this.quadScene, this.ortho); r.setRenderTarget(null); await Promise.all([a, b]);
    // the pictures go to the graphics chip now, one a frame; left alone they would go on the first frame that shows them and hold up the scroll
    const all = new Set<Texture>(); scene.traverse((o) => { const m = (o as Mesh).material; for (const k of Array.isArray(m) ? m : m ? [m] : []) for (const v of [...Object.values(k as object), ...Object.values((k as ShaderMaterial).uniforms ?? {}).map((u) => (u as IUniform).value as unknown)]) { const t = v as Texture | null; if (t && typeof t === "object" && t.isTexture && !t.isRenderTargetTexture && t.image) all.add(t); } });
    for (const t of all) { r.initTexture(t); await new Promise((ok) => requestAnimationFrame(ok)); }
  }
  resize(w: number, h: number) {
    this.width = Math.max(1, w); this.height = Math.max(1, h); this.ratio = Math.min(this.maxRatio, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(1); const x = Math.round(this.width * this.ratio), y = Math.round(this.height * this.ratio); this.renderer.setSize(x, y, false); this.pass.setSize(x, y); this.sum.setSize(x, y);
    this.camera.aspect = this.width / this.height; this.camera.updateProjectionMatrix();
  }
  /** Tell the lens a frame began. Late frames lower the level; returns true when it changed. */
  pace(now: number) {
    now = performance.now(); const d = now - this.last; this.last = now; if (d > 1500 || d <= 0) return false; this.seen++; this.late += d > 21 ? 1 : 0; if (this.seen < 14) return false;
    const bad = this.late / this.seen > 0.3; this.seen = this.late = 0; if (!bad || this.level >= 4) return false; this.level++; chip.level = Math.max(chip.level, this.level); return true;
  }
  samples(best: number) { return Math.max(3, Math.round(best * [1, 0.8, 0.65, 0.5, 0.4][this.level]!)); }
  /** Average `samples` exposures of the scene and show them. `from` continues an earlier exposure of the same still picture. */
  expose(scene: Scene, o: Exposure, from = 0) {
    if (!this.deep) from = 0; if (this.blank) { this.blank = false; this.canvas.style.visibility = "visible"; }
    const r = this.renderer, cam = this.camera, n = o.samples, part = (o.still ? 1 : [1, 0.85, 0.7, 0.55, 0.45][this.level]!) * (o.part ?? 1), W = Math.round(this.pass.width * part), H = Math.round(this.pass.height * part), px = cam.position.x, py = cam.position.y; const perUnit = o.focus ? H / (2 * Math.tan((cam.fov * Math.PI) / 360) * o.focus) : 0;
    this.pass.viewport.set(0, 0, W, H); this.sum.viewport.set(0, 0, W, H); this.add.uniforms.uPart!.value = this.show.uniforms.uPart!.value = W / this.pass.width;
    r.setRenderTarget(this.sum); if (!from) r.clear(true, false, false);
    for (let k = from; k < from + n; k++) {
      const u = (halton(k, 2) + 0.5 / Math.max(8, n)) % 1, a = halton(k, 3) * Math.PI * 2, q = Math.sqrt(halton(k, 5)) * (o.aperture ?? 0), lx = Math.cos(a) * q, ly = Math.sin(a) * q;
      cam.position.x = px + lx; cam.position.y = py + ly; cam.setViewOffset(W, H, halton(k, 7) - 0.5 - lx * perUnit, halton(k, 11) - 0.5 + ly * perUnit, W, H); cam.updateMatrixWorld();
      o.each?.((u - 0.5) * (o.shutter ?? 0), k);
      r.setRenderTarget(this.pass); r.clear(true, true, false); r.render(scene, cam);
      this.add.uniforms.uW!.value = this.deep ? 1 : 1 / n; this.blit(this.add, this.sum);
    }
    cam.position.x = px; cam.position.y = py; cam.clearViewOffset(); this.show.uniforms.uW!.value = this.deep ? 1 / (from + n) : 1; this.blit(this.show, null); this.gate.given();
  }
  private blit(m: ShaderMaterial, to: WebGLRenderTarget | null) { this.quad.material = m; this.renderer.setRenderTarget(to); this.renderer.render(this.quadScene, this.ortho); }
  clear() { if (this.blank) return; this.blank = true; this.canvas.style.visibility = "hidden"; this.renderer.setRenderTarget(null); this.renderer.clear(true, false, false); }
  dispose() { this.deaf(); this.pass.dispose(); this.sum.dispose(); this.add.dispose(); this.show.dispose(); this.quad.geometry.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.canvas.remove(); }
}

/** Free everything a scene owns. Shared assets are disposed by their own handle. */
export function disposeScene(s: Object3D) { s.traverse((o) => { const m = o as Mesh; if (m.isMesh) { m.geometry.dispose(); for (const k of Array.isArray(m.material) ? m.material : [m.material]) k.dispose(); (o as InstancedMesh).isInstancedMesh && (o as InstancedMesh).dispose(); } }); }
export type { Camera }; export { Vector2 };
