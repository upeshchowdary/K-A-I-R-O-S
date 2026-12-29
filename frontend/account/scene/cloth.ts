/**
 * The drying sheet of the sign-in pages: a few thousand grains that write what the page says. Every grain is a body with a place to be:
 * it slides there, rolls over its long side, hops when the sheet is tapped and gives way to a hand. When all lie still the picture is
 * exposed a little longer, until it is clean, and then nothing is drawn at all.
 */
import { Flock, Lens, SunMap, THREE, depthMaterial, disposeScene, grainMaterial, halton, instances, loadGrain, onSheet, random, tints, type LightSet } from "@/grain/lib/grains";
import { compose, type Box, type Glyph, type Spot } from "./letters";

const FOV = 26, TAN = Math.tan((FOV * Math.PI) / 360), G = 62;
const { Vector3, Quaternion, Matrix4 } = THREE;
/** The evening of the film, a little earlier: grain this small needs more light to look like straw and not like bread. */
const paddy = (): LightSet => ({ ...onSheet(), sunCol: new THREE.Color().setRGB(10.2, 8.5, 6.3), sky: new THREE.Color().setRGB(0.3, 0.33, 0.4), exposure: 0.92 });
export interface Said { lines: string[]; /** Figures: every character has the same room. */ even?: boolean }
export interface Ground { /** Size of the sheet on screen, in pixels. */ w: number; h: number; /** Pixels of one grain length. */ unit: number; /** Where words go, in pixels from the top left. */ box: { x: number; y: number; w: number; h: number } }

export class Cloth {
  private light: LightSet = paddy(); private scene = new THREE.Scene(); private shade = new THREE.Scene(); private sun = new SunMap(2048); private flock!: Flock; private touch!: THREE.InstancedMesh; private fallen!: THREE.InstancedMesh; private free: (() => void) | null = null; private gone = false;
  private tint: Float32Array; private rnd = random(11); private ground: Ground | null = null; private said: Said = { lines: [] };
  // where a grain is, how it moves, where it belongs
  private x: Float32Array; private y: Float32Array; private z: Float32Array; private vx: Float32Array; private vy: Float32Array; private vz: Float32Array; private yaw: Float32Array; private roll: Float32Array; private px: Float32Array; private py: Float32Array; private pz: Float32Array;
  private tx: Float32Array; private ty: Float32Array; private tz: Float32Array; private tw: Float32Array; private wait: Float32Array; private held: Float32Array; private size: Float32Array; private tilt: Float32Array; private awake: Uint8Array; private belongs: (string | null)[]; private slot: Int32Array;
  private drift: Spot[] = []; private taken = new Uint8Array(0); private glyphs = new Map<string, Glyph>();
  private taps: { x: number; y: number; r: number; force: number }[] = []; private away = false; private poured = false; private refined = 0; private last = 0; private dirty = true;
  calm = false;

  constructor(private lens: Lens, readonly n: number) {
    lens.camera.fov = FOV; const f = () => new Float32Array(n), r = this.rnd; this.tint = tints(n, r);
    this.x = f(); this.y = f(); this.z = f(); this.vx = f(); this.vy = f(); this.vz = f(); this.yaw = f(); this.roll = f(); this.px = f(); this.py = f(); this.pz = f(); this.tx = f(); this.ty = f(); this.tz = f(); this.tw = f(); this.wait = f(); this.held = f(); this.awake = new Uint8Array(n); this.belongs = Array<string | null>(n).fill(null); this.slot = new Int32Array(n).fill(-1);
    this.size = f().map(() => 0.9 + r() * 0.2); this.tilt = f().map(() => (r() - 0.5) * 0.16); for (let i = 0; i < n; i++) { this.yaw[i] = r() * Math.PI; this.roll[i] = r() * 6.283; }
  }

  async load() {
    const a = await loadGrain(); if (this.gone) { a.dispose(); return; } const n = this.n, uniforms = { uShut: Flock.shut };
    this.flock = new Flock(a.small, grainMaterial(a, { light: this.light, place: Flock.place, uniforms, shadow: this.sun }), n); this.scene.add(this.flock.mesh);
    const dark = instances(a.small, depthMaterial(Flock.place, uniforms), n, {}); for (const k of ["aP", "aV", "aQ", "aR"]) dark.geometry.setAttribute(k, this.flock.mesh.geometry.getAttribute(k)); this.shade.add(dark);
    // the sheet is a photograph under the canvas; here it only takes shadow, near a grain, and each spot of it once (one depth for all patches)
    this.fallen = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...this.sun.uniforms }, blending: THREE.NoBlending, depthFunc: THREE.LessDepth,
      vertexShader: "out vec3 vW; void main() { vec4 w = instanceMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; gl_Position.z = .9999 * gl_Position.w; }",
      fragmentShader: `precision highp float; in vec3 vW; out vec4 o; ${SunMap.glsl} void main() { float s = 1. - sunlight(vW); o = vec4(vec3(0., .012, .06) * s, .58 * s); }` }), n);
    this.touch = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.24, 0.6), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: "out vec2 v; out float a; void main() { v = position.xy; a = instanceMatrix[3].w; mat4 m = instanceMatrix; m[3].w = 1.; gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.); }",
      fragmentShader: "precision highp float; in vec2 v; in float a; out vec4 o; void main() { float d = length(v / vec2(.62, .3)); float k = a * .3 * smoothstep(1., .25, d); o = vec4(0., 0., .01 * k, k); }" }), n);
    this.fallen.frustumCulled = this.touch.frustumCulled = false; this.fallen.renderOrder = -2; this.touch.renderOrder = -1; this.scene.add(this.fallen, this.touch); this.free = a.dispose; await this.lens.warm(this.scene);
  }

  /** The room changed: everything is laid out again, at once if grains already lie there. */
  arrange(g: Ground) {
    const first = !this.ground; this.ground = g; this.lens.resize(g.w, g.h); const W = g.w / g.unit, H = g.h / g.unit, r = random(29), s: Spot[] = [], clear = this.box(), n = this.n;
    // a few stray grains, never on the words; the rest swept against the lower edge of the sheet, thick below and thinning upwards
    const stray = Math.round(n * 0.035); for (let k = 0; s.length < stray && k < stray * 9; k++) { const x = (r() - 0.5) * W, y = (r() - 0.5) * H; if (x > clear.x - 1.5 && x < clear.x + clear.w + 1.5 && y < clear.y + 1.5 && y > clear.y - clear.h - 1.5) continue; s.push({ x, y, z: 0.13, yaw: r() * Math.PI }); }
    const edge = (x: number) => 1.5 + 0.9 * Math.sin(x * 0.21 + 1) + 0.6 * Math.sin(x * 0.47 + 4), perRow = W * 2.6; for (let k = 0; s.length < n; k++) { const row = k / perRow, x = (r() - 0.5) * (W + 2), top = -H / 2 + edge(x), up = -Math.log(1 - r() * 0.985) * 0.62; s.push({ x, y: Math.min(top - 1.6 - row * 0.42 + up * (row < 2 ? 1.6 : 0.8), top + 2.4), z: 0.13 + 0.12 * Math.min(3, row * r()), yaw: (r() - 0.5) * 2.2 }); }
    this.drift = s; this.taken = new Uint8Array(s.length); this.slot.fill(-1); this.belongs.fill(null); this.glyphs.clear(); this.lay(true); if (!first) this.settle(); this.dirty = true;
  }
  private box(): Box { const g = this.ground!, u = g.unit; return { x: (g.box.x - g.w / 2) / u, y: (g.h / 2 - g.box.y) / u, w: g.box.w / u, h: g.box.h / u }; }

  say(s: Said) { if (s.lines.join("\n") === this.said.lines.join("\n") && !!s.even === !!this.said.even) return; this.said = s; if (this.ground) { this.lay(false); if (this.calm) this.settle(); } }

  /** Hand every place of the new words to a grain. Letters that stay keep their grains; the others give theirs up; the nearest free ones come. */
  private lay(all: boolean) {
    const next = this.said.lines.length ? compose(this.said.lines, this.box(), Math.floor(this.n * 0.93), this.said.even) : [], want = new Map(next.filter((q) => q.spots.length).map((q) => [q.key, q])); const pool: number[] = [];
    for (let i = 0; i < this.n; i++) { const b = this.belongs[i]; if (b && want.has(b) && !all) continue; this.belongs[i] = null; pool.push(i); }
    const fresh = [...want.values()].filter((q) => all || !this.glyphs.has(q.key)); this.glyphs = want; const u = this.ground!.w / this.ground!.unit, left = new Set(pool);
    fresh.forEach((q) => {
      const mx = q.x + 1.5, my = q.y + 2, near = [...left].map((i) => ({ i, d: Math.hypot(this.x[i]! - mx, (this.y[i]! - my) * 0.8) + this.rnd() * 2.5 })).sort((a, b) => a.d - b.d).slice(0, q.spots.length).map((o) => o.i).sort((a, b) => this.x[a]! - this.x[b]!);
      const spots = q.spots.map((s, k) => ({ s, k })).sort((a, b) => a.s.x - b.s.x); near.forEach((i, k) => { const s = spots[k]!.s; left.delete(i); if (this.slot[i]! >= 0) { this.taken[this.slot[i]!] = 0; this.slot[i] = -1; } this.belongs[i] = q.key; this.send(i, q.x + s.x, q.y + s.y, s.z, s.yaw, (q.x + s.x + u / 2) / u); });
    });
    let k = 0; for (const i of left) { if (this.slot[i]! >= 0) continue; while (this.taken[k]) k++; const s = this.drift[k]!; this.taken[k] = 1; this.slot[i] = k; this.send(i, s.x, s.y, s.z, s.yaw, (s.x + u / 2) / u); }
  }
  private send(i: number, x: number, y: number, z: number, yaw: number, across: number) {
    this.tx[i] = x; this.ty[i] = y; this.tz[i] = z; this.tw[i] = yaw; this.awake[i] = 1; const r = this.rnd; if (!this.poured) return;
    const far = Math.hypot(x - this.x[i]!, y - this.y[i]!); this.wait[i] = across * 0.22 + r() * 0.16; this.held[i] = 0; if (far > 2) this.vz[i] = 0; this.tilt[i] = (r() - 0.5) * 0.16;
  }
  /** Everything at its place now. */
  private settle() { this.poured = true; for (let i = 0; i < this.n; i++) { this.x[i] = this.tx[i]!; this.y[i] = this.ty[i]!; this.z[i] = this.tz[i]!; this.yaw[i] = this.tw[i]!; this.vx[i] = this.vy[i] = this.vz[i] = this.wait[i] = this.held[i] = 0; this.awake[i] = 0; } this.keep(); this.dirty = true; }
  private keep() { this.px.set(this.x); this.py.set(this.y); this.pz.set(this.z); }

  /** The first moment: grain poured past the lens onto the sheet. */
  pour() { if (this.calm) { this.settle(); return; } const r = this.rnd, top = this.ground!.h / (2 * TAN) / this.ground!.unit; for (let i = 0; i < this.n; i++) { const word = !!this.belongs[i]; this.x[i] = this.tx[i]! + (r() - 0.5) * (word ? 7 : 3); this.y[i] = this.ty[i]! + (r() - 0.5) * (word ? 6 : 3); this.z[i] = top * (0.62 + r() * 0.3); this.vx[i] = this.vy[i] = 0; this.vz[i] = -26 - r() * 20; this.wait[i] = Math.pow(r(), 0.8) * 0.75; this.held[i] = 0; this.awake[i] = 1; } this.keep(); this.poured = true; this.dirty = true; }
  /** A finger on the sheet, at a place on screen: the grains around it jump, nearest first. */
  tap(sx: number, sy: number, force = 1) { if (this.calm || !this.ground || this.taps.length > 5) return; const g = this.ground; this.taps.push({ x: (sx - g.w / 2) / g.unit, y: (g.h / 2 - sy) / g.unit, r: 0, force }); }
  /** Something was wrong: the sheet is tugged sideways once. */
  jolt() { if (this.calm) return; for (let i = 0; i < this.n; i++) { this.vx[i]! += (this.rnd() * 0.5 + 0.75) * 15; this.vz[i]! += this.rnd() * 5; this.awake[i] = 1; } }
  /** A hand moves over the sheet, from one place on screen to another. */
  stroke(ax: number, ay: number, bx: number, by: number, dt: number) {
    if (this.calm || !this.ground || this.away) return; const g = this.ground, u = g.unit, x = (bx - g.w / 2) / u, y = (g.h / 2 - by) / u, cap = 34; let hx = (bx - ax) / u / dt, hy = (ay - by) / u / dt; const sp = Math.hypot(hx, hy); if (sp < 0.5) return; if (sp > cap) { hx *= cap / sp; hy *= cap / sp; } const R = 3.8;
    for (let i = 0; i < this.n; i++) { const dx = this.x[i]! - x, dy = this.y[i]! - y, d = Math.hypot(dx, dy); if (d > R || this.z[i]! > 2) continue; const k = (1 - d / R) ** 0.7, o = 7 / (d + 0.6); this.vx[i]! += (hx * 0.32 + dx * o) * k * 0.7; this.vy[i]! += (hy * 0.32 + dy * o) * k * 0.7; this.vz[i] = Math.max(this.vz[i]!, k * 3.4 * this.rnd()); this.held[i] = 0.42 + this.rnd() * 0.25; this.awake[i] = 1; }
  }
  /** Done: a wind takes all of it, up past the lens. */
  blow() { this.away = true; const u = this.ground!.w / this.ground!.unit; for (let i = 0; i < this.n; i++) { this.wait[i] = ((this.x[i]! + u / 2) / u) * 0.22 + this.rnd() * 0.14; this.awake[i] = 1; } }

  private step(dt: number) {
    let any = false; const r = this.rnd; for (const t of this.taps) { const was = t.r; t.r += 46 * dt; for (let i = 0; i < this.n; i++) { const d = Math.hypot(this.x[i]! - t.x, this.y[i]! - t.y); if (d < was || d >= t.r || this.z[i]! > this.tz[i]! + 0.4) continue; const k = t.force * Math.exp(-d * 0.085); if (k < 0.08) continue; this.vz[i]! += k * (4 + r() * 5.5); this.vx[i]! += (r() - 0.5) * 2.6 * k; this.vy[i]! += (r() - 0.5) * 2.6 * k; this.awake[i] = 1; } } this.taps = this.taps.filter((t) => t.r < 40); if (this.taps.length) any = true;
    for (let i = 0; i < this.n; i++) {
      if (!this.awake[i]) continue; any = true; if (this.wait[i]! > 0) { this.wait[i]! -= dt; if (this.poured) continue; }
      let x = this.x[i]!, y = this.y[i]!, z = this.z[i]!, vx = this.vx[i]!, vy = this.vy[i]!, vz = this.vz[i]!; const yaw = this.yaw[i]!, tz = this.tz[i]!;
      if (this.away) { const w = 0.7 + 0.6 * this.size[i]!; vx += (95 * w - vx * 0.7) * dt; vy += (34 + 30 * Math.sin(x * 0.4 + i)) * dt; vz += (46 + 40 * this.tilt[i]! * 6) * dt * w; }
      else {
        const dx = this.tx[i]! - x, dy = this.ty[i]! - y, d = Math.hypot(dx, dy), high = z > tz + 1.2; if (this.held[i]! > 0) { this.held[i]! -= dt; const c = Math.exp(-dt * 8.5); vx *= c; vy *= c; }
        else { const k = high ? 9 : 46, c = high ? 5 : 11.6, pull = Math.min(1, 7 / (d + 1e-3)); vx += (dx * k * pull - vx * c) * dt; vy += (dy * k * pull - vy * c) * dt; if (!high && d > 2.4 && z <= tz + 0.02 && r() < dt * 5) vz = 3 + r() * 5; }
        if (z > tz || vz > 0) vz -= G * dt;
      }
      x += vx * dt; y += vy * dt; z += vz * dt; if (!this.away && z < tz) { z = tz; vz = vz < -5 ? -vz * 0.2 : 0; }
      const sx = -Math.sin(yaw), sy = Math.cos(yaw), sp = Math.hypot(vx, vy); this.roll[i]! += ((vx * sx + vy * sy) / 0.3) * dt * 0.8;
      let t = this.tw[i]! - yaw; t -= Math.PI * Math.round(t / Math.PI); const free = this.away || z > tz + 1.2 || sp > 9; this.yaw[i] = free ? yaw + (this.tilt[i]! * 60 + 2) * dt : yaw + t * (1 - Math.exp(-dt * (sp > 3 ? 3 : 9)));
      this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
      if (!this.away && this.held[i]! <= 0 && sp < 0.06 && vz === 0 && z === tz && Math.abs(this.tx[i]! - x) + Math.abs(this.ty[i]! - y) < 0.012 && Math.abs(t) < 0.02) { this.awake[i] = 0; this.vx[i] = this.vy[i] = 0; }
    }
    return any;
  }

  private t = { b: new Matrix4(), m: new Matrix4(), a: new Vector3(), u: new Vector3(), v: new Vector3(), s: new Vector3(), q: new Quaternion(), o: new Quaternion(), c: new Vector3() };
  private place(live: boolean) {
    const g = this.flock, w = this.t, top = this.ground!.h / (2 * TAN) / this.ground!.unit; g.begin();
    for (let i = 0; i < this.n; i++) {
      const x = this.x[i]!, y = this.y[i]!, z = this.z[i]!, yaw = this.yaw[i]!, sz = z > top * 0.94 || (this.wait[i]! > 0 && z > 3 && !this.away) ? 0 : this.size[i]!, fly = z > this.tz[i]! + 0.3 ? 5 : 1;
      w.a.set(Math.cos(yaw), Math.sin(yaw), this.tilt[i]! * fly).normalize(); w.u.set(0, 0, 1).addScaledVector(w.a, -w.a.z).normalize(); w.v.crossVectors(w.a, w.u); w.b.makeBasis(w.u, w.v, w.a); w.o.setFromRotationMatrix(w.b); w.q.setFromAxisAngle(w.a, this.roll[i]!); w.o.premultiply(w.q);
      const k = live ? 0.5 : 0; g.add(x - (x - this.px[i]!) * k, y - (y - this.py[i]!) * k, z - (z - this.pz[i]!) * k, sz, 1, x, y, z, w.o, w.o, this.tint, i);
      w.q.setFromAxisAngle(w.v.set(0, 0, 1), yaw); w.m.compose(w.a.set(x + (z - 0.12) * 0.3, y - (z - 0.12) * 0.15, 0.001), w.q, w.s.setScalar(sz || 1e-4)); w.m.elements[15] = sz ? Math.exp(-Math.max(0, z - 0.14) * 4) : 0; this.touch.setMatrixAt(i, w.m);
      const fx = Math.abs(Math.cos(yaw)), fy = Math.abs(Math.sin(yaw)); w.q.identity(); if (!sz || z > 26) { w.s.setScalar(1e-4); w.a.set(0, 0, 0); } else if (z < 1.2) { const rx = z * 2.6, ry = z * 1.3; w.s.set(fx + fy * 0.32 + rx + 0.12, fy + fx * 0.32 + ry + 0.12, 1); w.a.set(x + rx / 2, y - ry / 2, 0); } else { w.s.set(1.5, 1.4, 1); w.a.set(x + z * 1.384, y - z * 0.675, 0); }
      w.m.compose(w.a, w.q, w.s); this.fallen.setMatrixAt(i, w.m);
    }
    g.end(); this.touch.instanceMatrix.needsUpdate = true; this.fallen.instanceMatrix.needsUpdate = true;
  }

  /** One screen refresh. False when the picture is finished and nothing moves. */
  frame(now: number): boolean {
    const g = this.ground, L = this.lens; if (!g || !this.poured) return false; if (!L.free) return true; const dt = Math.min(0.05, Math.max(0.004, (now - this.last) / 1000)); this.last = now; this.keep();
    const a = this.step(dt / 2), live = this.step(dt / 2) || a; if (live || this.dirty) this.refined = 0; else if (this.refined >= 48) return false; if (live) L.pace(now);
    const h = g.h / (2 * TAN) / g.unit, cam = L.camera; cam.position.set(0, 0, h); cam.lookAt(0, 0, 0); cam.near = 0.5; cam.far = h * 1.5; cam.updateProjectionMatrix(); this.dirty = false; this.place(live);
    const n = live ? L.samples(6) : L.level >= 2 ? 3 : 8; /* a small graphics chip refines a resting picture in short steps, so the next key or the next page is not kept waiting */ L.expose(this.scene, { samples: n, shutter: 1, aperture: 0.09, focus: h, each: (m, k) => { Flock.shut.value = m + 0.5; if (live && k % 3) return; const b = halton(k, 3) * 6.283, q = Math.sqrt(halton(k, 2)) * 0.02; this.sun.aim(this.light.sun, this.t.c.set(0, 0, 0), (g.w / g.unit) * 0.5 + 1, h * TAN + 1, 1.5, Math.cos(b) * q, Math.sin(b) * q); this.sun.render(L.renderer, this.shade); } }, this.refined); this.refined += n; if (live) this.refined = 0; return true;
  }
  get rest() { return !this.awake.some(Boolean); }
  dispose() { this.gone = true; disposeScene(this.scene); disposeScene(this.shade); this.sun.dispose(); this.free?.(); this.lens.dispose(); }
}
