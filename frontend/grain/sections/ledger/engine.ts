/** Draws the take from `table.ts` with real grains over the photograph of the sheet. */
import { Flock, THREE, type LightSet, Lens, SunMap, depthMaterial, disposeScene, grainMaterial, halton, instances, lighter, loadGrain, onSheet, random, tints } from "../../lib/grains";
import { clamp01, mix, ramp } from "../../lib/stage";
import { rehearse, type Plan, type Take } from "./table";

/** The take, worked out in a worker; on the page itself only where that fails. */
const work = (plan: Plan) => new Promise<Take>((ok) => {
  const here = () => ok(rehearse(plan, random(21)));
  try { const w = new Worker(new URL("./take.worker.ts", import.meta.url), { type: "module" }); w.onmessage = (e: MessageEvent<Take>) => { w.terminate(); ok(e.data); }; w.onerror = () => { w.terminate(); here(); }; w.postMessage(plan); } catch { here(); }
});

/** Scroll marks of the section. The words in Ledger.tsx use the same ones. */
export const MARK = { fall: [0, 0.15], take: [0.19, 0.9] } as const;
export interface Layout { plan: Plan; /** Pixels of one grain length before the camera moves in. */ unit: number; /** Zoom and pan at the end, in screen heights and pixels. */ zoom: number; pan: [number, number] }
export interface View { scale: number; x: number; y: number }

const FOV = 26;
const { Vector3, Quaternion, Matrix4 } = THREE;

interface Pose { x: number; y: number; z: number; yaw: number; size: number; air: boolean; q: InstanceType<typeof THREE.Quaternion> }
const pose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, size: 1, air: false, q: new Quaternion() });

export class Table {
  private light: LightSet = onSheet(); private scene = new THREE.Scene(); private shade = new THREE.Scene(); private sun = new SunMap(1536); private grains: Flock | null = null; private tint = new Float32Array(0); private touch: THREE.InstancedMesh | null = null; private fallen: THREE.InstancedMesh | null = null;
  /** The full weave of a grain, and the light one it wears while it moves on a small graphics chip. */
  private weave: { full: THREE.BufferAttribute; light: THREE.BufferAttribute } | null = null;
  private take: Take | null = null; private layout: Layout | null = null; private free: (() => void) | null = null; private lift = new Float32Array(16); private wantLift = -1; private key = ""; private refined = 0; private sharp = false; private last = 0; private was = 0; private gone = false;
  private start: { x: number; y: number; at: number; ax: THREE.Vector3; turn: number; wob: number }[] = []; private size = new Float32Array(0); private tilt = new Float32Array(0);
  constructor(private lens: Lens) { lens.camera.fov = FOV; }

  async load(n: number) {
    const a = await loadGrain(); if (this.gone) { a.dispose(); return; }
    const rnd = random(7); this.tint = tints(n, rnd); const uniforms = { uShut: Flock.shut }; this.size = Float32Array.from({ length: n }, () => 0.93 + rnd() * 0.15); this.tilt = Float32Array.from({ length: n }, () => (rnd() - 0.5) * 0.07);
    this.grains = new Flock(a.near, grainMaterial(a, { light: this.light, place: Flock.place, uniforms, fine: true, stains: true, shadow: this.sun, ground: 0 }), n); this.scene.add(this.grains.mesh); this.weave = { full: a.near.getIndex()!, light: lighter(a.near) };
    // the sun sees the same bodies in a lighter mesh
    const dark = instances(a.far, depthMaterial(Flock.place, uniforms), n, {}); for (const k of ["aP", "aV", "aQ", "aR"]) dark.geometry.setAttribute(k, this.grains.mesh.geometry.getAttribute(k)); this.shade.add(dark);
    // the sheet itself is the photograph underneath; here it only takes shadow, and only near a grain. Every patch lies at one
    // and the same depth, so where two overlap the second is refused and no shadow is counted twice
    this.fallen = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...this.sun.uniforms }, blending: THREE.NoBlending, depthFunc: THREE.LessDepth,
      vertexShader: "out vec3 vW; void main() { vec4 w = instanceMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; gl_Position.z = .9999 * gl_Position.w; }",
      fragmentShader: `precision highp float; in vec3 vW; out vec4 o; ${SunMap.glsl} void main() { float s = 1. - sunlight(vW); o = vec4(vec3(0., .012, .075) * s, .50 * s); }` }), n);
    this.fallen.frustumCulled = false; this.fallen.renderOrder = -2; this.scene.add(this.fallen);
    // sky light is shut out right under a grain
    const q = new THREE.PlaneGeometry(1.24, 0.6); this.touch = new THREE.InstancedMesh(q, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: "out vec2 v; out float a; void main() { v = position.xy; a = instanceMatrix[3].w; mat4 m = instanceMatrix; m[3].w = 1.; gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.); }",
      fragmentShader: "precision highp float; in vec2 v; in float a; out vec4 o; void main() { float w = .118 * sqrt(max(0., 1. - pow(min(1., abs(v.x) / .5), 2.2))); float d = max(abs(v.y) - w, 0.) + max(abs(v.x) - .46, 0.) * .8; float k = a * .34 * exp(-d * 19.) * smoothstep(.30, .17, abs(v.y)) * smoothstep(.62, .52, abs(v.x)); o = vec4(0., 0., .012 * k, k); }" }), n);
    this.touch.frustumCulled = false; this.touch.renderOrder = -1; this.scene.add(this.touch); this.free = a.dispose; await this.lens.warm(this.scene);
  }

  /** The layout and its take change places with the old ones together, once the take is ready. False when a newer layout came in between. */
  private asked = 0;
  async arrange(l: Layout) {
    const turn = ++this.asked, take = await work(l.plan); if (this.gone || turn !== this.asked) return false;
    this.layout = l; this.take = take; this.key = ""; this.refined = 0; const rnd = random(5), f = l.plan.field;
    this.start = Array.from({ length: this.take.n }, (_, i) => { const k = this.take!.order[i]! / this.take!.n; return { x: (rnd() - 0.5) * 2.4 + (f.x1 - f.x0) * 0.02, y: (rnd() - 0.5) * 2.4, at: k < 0.1 ? -1 : Math.pow((k - 0.1) / 0.9, 0.8) * 0.68, ax: new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), turn: (rnd() < 0.5 ? -1 : 1) * (4 + rnd() * 9), wob: rnd() }; });
    return true;
  }
  hover(row: number) { this.wantLift = row; }
  view(p: number): View { const l = this.layout; if (!l) return { scale: 1, x: 0, y: 0 }; const e = l.plan.still ? 0 : ramp(p, 0.72, 0.9); const s = mix(1, l.zoom, e); return { scale: s, x: l.pan[0] * e, y: l.pan[1] * e }; }

  private t = { b: new Matrix4(), m: new Matrix4(), a: new Vector3(), u: new Vector3(), v: new Vector3(), s: new Vector3(), q: new Quaternion() };
  /** Where grain i is at scroll p, written into `o`. */
  private at(i: number, p: number, o: Pose) {
    const k = this.take!, l = this.layout!, w = this.t, t = clamp01((p - MARK.take[0]) / (MARK.take[1] - MARK.take[0])) * (k.frames - 1), f0 = Math.min(k.frames - 1, Math.floor(t)), f1 = Math.min(k.frames - 1, f0 + 1), u = t - f0, fall = l.plan.still ? 1 : (p - MARK.fall[0]) / (MARK.fall[1] - MARK.fall[0]);
    const a = (f0 * k.n + i) * 4, b = (f1 * k.n + i) * 4, d = k.data; let x = mix(d[a]!, d[b]!, u), y = mix(d[a + 1]!, d[b + 1]!, u); const yaw = mix(d[a + 2]!, d[b + 2]!, u), roll = mix(d[a + 3]!, d[b + 3]!, u);
    const s0 = this.start[i]!, sz = this.size[i]!, up = this.lift[k.row[i]! + 1]!; let z = Math.sqrt((0.117 * Math.cos(roll)) ** 2 + (0.146 * Math.sin(roll)) ** 2) * sz, spin = 0;
    const s = s0.at < 0 ? 1.4 : (fall - s0.at) / 0.24;
    if (s < 1) { const r = Math.max(0, 1 - Math.max(0, s) ** 2); z += r * 27; x += s0.x * r; y += s0.y * r; spin = (1 - Math.max(0, s)) * s0.turn; }
    else if (s < 1.3) { const r = (s - 1) / 0.3, h = 4 * r * (1 - r); z += h * 0.34; spin = Math.sin(r * Math.PI) * 0.5 * (s0.wob - 0.5); }
    z += up * (0.42 + 0.1 * Math.sin(i * 2.1)); w.a.set(Math.cos(yaw), Math.sin(yaw), this.tilt[i]! + up * 0.08 * Math.sin(i * 1.7)).normalize(); w.u.set(0, 0, 1).addScaledVector(w.a, -w.a.z).normalize(); w.v.crossVectors(w.a, w.u);
    w.b.makeBasis(w.u, w.v, w.a); o.q.setFromRotationMatrix(w.b); w.q.setFromAxisAngle(w.a, roll); o.q.premultiply(w.q); if (spin) { w.q.setFromAxisAngle(s0.ax, spin); o.q.premultiply(w.q); }
    o.x = x; o.y = y; o.z = z; o.yaw = yaw; o.size = s < 0 ? 0 : sz; o.air = spin !== 0; return o;
  }
  private open = pose(); private shut = pose();
  /** Write every grain for a shutter that opens at p0 and closes at p1, and the marks each leaves on the sheet. */
  private place(p0: number, p1: number) {
    const g = this.grains!, c = this.touch!, h = this.fallen!, w = this.t, o = this.open; g.begin();
    for (let i = 0; i < this.take!.n; i++) {
      this.at(i, p0, o); const e = p1 === p0 ? o : this.at(i, p1, this.shut); g.add(o.x, o.y, o.z, o.size, 1, e.x, e.y, e.z, o.q, e.q, this.tint, i); const x = (o.x + e.x) / 2, y = (o.y + e.y) / 2, z = (o.z + e.z) / 2, sz = o.size;
      // contact mark: flat on the sheet, gone as soon as the grain leaves it
      w.q.setFromAxisAngle(w.v.set(0, 0, 1), o.yaw); w.m.compose(w.a.set(x + (z - 0.12) * 0.3, y - (z - 0.12) * 0.15, 0.001), w.q, w.s.setScalar(sz)); w.m.elements[15] = sz ? Math.exp(-Math.max(0, z - 0.13) * 5.5) : 0; c.setMatrixAt(i, w.m);
      // the patch its shadow falls on: from under the grain to where the sun lays its far edge
      const fx = Math.abs(Math.cos(o.yaw)), fy = Math.abs(Math.sin(o.yaw)); w.q.identity(); if (!o.air && z < 1.2) { const rx = z * 2.6, ry = z * 1.3; w.s.set(fx + fy * 0.32 + rx + 0.12, fy + fx * 0.32 + ry + 0.12, 1); w.a.set(x + rx / 2, y - ry / 2, 0); } else { w.s.set(1.5, 1.4, 1); w.a.set(x + z * 1.384, y - z * 0.675, 0); }
      if (!sz) w.s.setScalar(0); w.m.compose(w.a, w.q, w.s); h.setMatrixAt(i, w.m);
    }
    g.end(); c.instanceMatrix.needsUpdate = true; h.instanceMatrix.needsUpdate = true;
  }

  /** One screen refresh. Draws only when something moved; a still picture is exposed longer until it is clean, then left alone. */
  frame(p: number, now: number) {
    const l = this.layout, L = this.lens; if (!l || !this.grains) return false; if (!L.free) return true; const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; let moving = false;
    for (let r = 0; r < 16; r++) { const to = r === this.wantLift + 1 && this.wantLift >= 0 ? 1 : 0, v = this.lift[r]!; if (Math.abs(to - v) > 0.002) { this.lift[r] = v + (to - v) * (1 - Math.exp(-dt * 11)); moving = true; } else this.lift[r] = to; }
    const v = this.view(p), key = `${p.toFixed(5)} ${L.width} ${L.height} ${L.level}`; const same = key === this.key && !moving; if (same && this.refined >= 56) return false; if (!same && this.refined === 0 && L.pace(now)) this.key = "";
    const cam = L.camera, h = L.height / (2 * Math.tan((FOV * Math.PI) / 360)) / l.unit; cam.position.set(v.x / l.unit, v.y / l.unit, h / v.scale); cam.lookAt(cam.position.x, cam.position.y, 0); cam.near = 0.2; cam.far = h * 2; cam.updateProjectionMatrix();
    const small = L.level >= 2, web = small && !same ? this.weave!.light : this.weave!.full, geo = this.grains.mesh.geometry; if (geo.getIndex() !== web) geo.setIndex(web);
    const n = same ? (small ? 3 : 8) /* short steps: a picture still being refined must not keep the next scroll waiting */ : L.samples(p < 0.17 ? 8 : 6), from = same && this.sharp ? this.refined : 0, step = Math.max(-0.012, Math.min(0.012, p - this.was)); this.was = p; this.key = key; const hx = (L.width / l.unit / v.scale) * 0.5 + 1, hy = (L.height / l.unit / v.scale) * 0.5 + 1, c = new Vector3(cam.position.x, cam.position.y, 0);
    const live = step !== 0 && !same; this.sharp = !live; this.place(live ? p - step * 0.78 : p, live ? p - step * 0.22 : p);
    L.expose(this.scene, { samples: n, still: same, shutter: 1, aperture: 0.05, focus: h / v.scale - 0.1, each: (m, k) => { Flock.shut.value = m + 0.5; if (!same && k % 4) return; /* moving: two looks from the sun are enough */ const a = halton(k, 3) * 6.283, q = Math.sqrt(halton(k, 2)) * 0.017; this.sun.aim(this.light.sun, c, hx, hy, 1.5, Math.cos(a) * q, Math.sin(a) * q); this.sun.render(L.renderer, this.shade); } }, from);
    this.refined = from + n; return true;
  }
  invalidate() { this.key = ""; this.refined = 0; }
  dispose() { this.gone = true; disposeScene(this.scene); disposeScene(this.shade); this.sun.dispose(); this.free?.(); this.lens.dispose(); }
}
