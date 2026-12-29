/**
 * The air above the heap. Grain is thrown at the lens until it fills the picture, then drops away; after that the wind carries
 * empty husks across from the left while whole grain falls straight. Two clocks drive it: scroll (the throw, the falling grain)
 * and time (the wind). Bodies are worked out at the opening and the closing of the shutter; the camera does the rest.
 */
import { chip } from "../../lib/gl";
import { Flock, THREE, type GrainAssets, Lens, awnGeometry, disposeScene, grainMaterial, huskGeometry, huskMaterial, atDusk, inAir, inHaze, instances, lighter, loadGrain, qmul, qset, random, tints, type Quat } from "../../lib/grains";
import { clamp01, mix, ramp, windowed } from "../../lib/stage";

const FOV = 35, TAN = Math.tan((FOV * Math.PI) / 360);
/** How far the camera stands from the heap at the end of the film, in grain lengths. */
const FAR = 230;
/** The three rounds sit between these marks; the curtain before, clear air after. */
export const ROUND = (k: number) => 0.2 + k * 0.2;
export const CURTAIN = 0.2;
/** Strength of the wind in a round, from its own progress 0..1. */
export const gust = (p: number) => { let g = 0; for (let k = 0; k < 3; k++) g = Math.max(g, windowed((p - ROUND(k)) / 0.2, 0.35, 0.66, 0.09)); return g; };

interface Thrown { u: number; v: number; d: number; at: number; hx: number; hy: number; rise: number; drop: number; ax: number; ay: number; az: number; rate: number }
interface Husk { x: number; d: number; speed: number; size: number; a: number; b: number; c: number; beat: number; gate: number }
export interface Falling { x: number; y: number; z: number; size: number; at: number; dur: number; from: number; spin: number; rest: Quat }
/** Top of the settled heap at x and distance d, in grain lengths: the surface the plate heap.webp was rendered from (asset-pipeline/grain/tarp.py, crest_y). */
export const crest = (x: number, d: number) => -5.55 + (1.15 + 0.34 * Math.sin(x * 0.15 + 0.9) + 0.16 * Math.sin(x * 0.37 + 2.1) + 0.022 * x) * Math.exp(-(((d - 23 - 0.8 * Math.sin(x * 0.21)) / 5.2) ** 2)) + 0.07 * Math.sin(x * 0.9 + d * 0.55) + 0.05 * Math.sin(x * 0.5 - d * 1.1);
const Q = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 }); const fract = (x: number) => x - Math.floor(x);

export class Air {
  private scene = new THREE.Scene(); private light = inAir(); private haze = inHaze(); private assets: GrainAssets | null = null; private tile: THREE.WebGLRenderTarget | null = null; private wall: THREE.Mesh | null = null; private gone = false;
  private big!: Flock; private mid!: Flock; private tiny!: Flock; private husks!: Flock; private awns!: Flock;
  private thrown: Thrown[] = []; private thrownTint = new Float32Array(0); private chaff: Husk[] = []; private bits: Husk[] = []; private chaffTint = new Float32Array(0); private falling: Falling[] = []; private fallTint = new Float32Array(0); private fallAxis: [number, number, number][] = [];
  private u = { uWall: { value: 0 }, uTile: { value: null as THREE.Texture | null }, uZoom: { value: 1 }, uShift: { value: 0 }, uEdge: { value: 9 }, uAspect: { value: 1.6 } };
  private heavy = false; private quiet = false; private aspect = 1.6; private heap = 0.55; private time = 0; private flow = 0; private was = 0; private last = 0; hand = { x: 0, y: 0, vx: 0, vy: 0 };
  /** "curtain": only the thrown grain (0 to 0.216), for the cut from the film to the tomato. "wind": only what follows it. */
  /** Half as many grains where the graphics chip is a small one: in flight and out of focus nobody counts them. */
  private lean = true;
  constructor(private lens: Lens, private phone: boolean, private part: "curtain" | "wind" = "wind") { this.lean = phone || chip.level >= 2; lens.camera.fov = FOV; if (part === "curtain") Object.assign(this.light, atDusk()); }

  async load() {
    const a = await loadGrain(); if (this.gone) { a.dispose(); return; } this.assets = a; const rnd = random(11), ph = this.lean, light = this.light, uniforms = { uShut: Flock.shut };
    this.tile = this.pack(a); this.u.uTile.value = this.tile.texture;
    const grain = (fine: boolean) => grainMaterial(a, { light, place: Flock.place, uniforms, fine, crowd: true });
    const flock = (g: THREE.BufferGeometry, m: THREE.ShaderMaterial, n: number) => { const f = new Flock(g, m, n); this.scene.add(f.mesh); return f; };
    this.big = flock(a.near, grain(true), 140); if (ph) this.big.mesh.geometry.setIndex(lighter(a.near)); this.mid = flock(a.far, grain(false), 500); this.tiny = flock(a.small, grain(false), 1500);
    this.husks = flock(ph ? huskGeometry(6, 10) : huskGeometry(), huskMaterial({ light: this.haze, place: Flock.place, uniforms }), 420); this.awns = flock(awnGeometry(), huskMaterial({ light: this.haze, place: Flock.place, uniforms, awn: true }), 160);
    // the throw: nearest first, so grains behind them are never shaded for nothing
    const make = (n: number, d0: number, d1: number, near: boolean) => { for (let i = 0; i < n; i++) {
      const early = rnd() < (near ? 0.12 : 0.05), r = Math.sqrt(rnd()), th = rnd() * 6.283, ax = rnd() - 0.5, ay = rnd() - 0.5, az = rnd() - 0.5, l = Math.hypot(ax, ay, az) || 1;
      this.thrown.push({ u: (rnd() * 2 - 1) * (near ? 1.05 : 1.18), v: (rnd() * 2 - 1) * (near ? 1.02 : 1.16) + (near ? 0 : 0.06), d: d0 + (d1 - d0) * Math.pow(rnd(), 0.8), at: early ? rnd() * 0.06 : 0.05 + 0.27 * Math.sqrt(rnd()), rise: early ? 0.16 : mix(0.24, 0.17, rnd()), hx: Math.cos(th) * r, hy: Math.sin(th) * r * 0.94, drop: 0.6 + rnd() * 0.07 + (rnd() < 0.05 ? 0.05 : 0), ax: ax / l, ay: ay / l, az: az / l, rate: (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 1.5) });
    } };
    make(ph ? 26 : 46, 3.6, 7.5, true); make(ph ? 380 : 720, 7.5, 13, false); make(ph ? 380 : 800, 13, 23, false); this.thrown.sort((x, y) => x.d - y.d); this.thrownTint = tints(this.thrown.length, rnd);
    // behind them, the rest of the heap in the air: the same grain, packed and in shade
    this.wall = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: "out vec2 v; void main() { v = position.xy; gl_Position = vec4(position.xy, 1., 1.); }",
      fragmentShader: "precision highp float; uniform sampler2D uTile; uniform float uWall, uZoom, uAspect, uShift, uEdge; in vec2 v; out vec4 o; void main() { vec2 q = v * vec2(uAspect, 1.) * uZoom + vec2(.13, .37 + uShift); vec3 c = texture(uTile, q).rgb; float ragged = dot(textureLod(uTile, q * .37, 3.5).rgb, vec3(1.4)) + dot(c, vec3(.5)); float a = uWall * smoothstep(0., .05, uEdge - v.y + (ragged - 1.2) * .8); o = vec4(c * .62 * a, a); }" })); this.wall.frustumCulled = false; this.wall.renderOrder = -10; this.scene.add(this.wall);
    // what the wind takes: mostly far and small, a few close by
    const loose = (n: number, awn: boolean) => Array.from({ length: n }, (_, i): Husk => ({ x: rnd(), d: awn ? 17 + 28 * rnd() : rnd() < 0.05 ? 9 + rnd() * 4 : 13 + 34 * Math.pow(rnd(), 0.85), speed: 0.75 + rnd() * 0.6, size: awn ? 1.1 + rnd() * 1.9 : 0.8 + rnd() * 0.34, a: rnd(), b: rnd(), c: rnd(), beat: (rnd() < 0.5 ? -1 : 1) * (awn ? 0.7 + rnd() * 1.1 : 2.2 + rnd() * 3.6), gate: Math.pow(i / n, 0.9) * 0.9 }));
    this.chaff = loose(ph ? 200 : 400, false); this.bits = loose(ph ? 60 : 130, true); this.chaffTint = Float32Array.from({ length: 1260 }, () => 0.92 + rnd() * 0.16); await this.lens.warm(this.scene);
  }

  /** A square of packed grain that repeats, photographed once. */
  private pack(a: GrainAssets) {
    const size = this.lean ? 512 : 1024, span = 17, rt = new THREE.WebGLRenderTarget(size, size, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, samples: 4 }), rnd = random(4), s = new THREE.Scene(); const M: THREE.Matrix4[] = [], T: number[] = [], q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 900; i++) {
      const x = ((i % 30) + rnd()) / 30 * span - span / 2, y = (Math.floor(i / 30) + rnd()) / 30 * span - span / 2, l = [0.35, 0.62, 1][layer]!, tint = 0.85 + rnd() * 0.25; q.setFromEuler(e.set(Math.PI / 2 + (rnd() - 0.5) * 0.9, rnd() * 6.283, 0, "XYZ")); const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rnd() * 6.283); q.premultiply(spin);
      for (const ox of [-span, 0, span]) for (const oy of [-span, 0, span]) if (Math.abs(x + ox) < span / 2 + 0.6 && Math.abs(y + oy) < span / 2 + 0.6) { M.push(new THREE.Matrix4().compose(new THREE.Vector3(x + ox, y + oy, layer * 0.24 + rnd() * 0.12), q, new THREE.Vector3(1, 1, 1))); T.push(l * tint, l * tint * 0.97, l * tint * 0.92); }
    }
    const m = instances(a.far, grainMaterial(a, { light: this.light }), M.length, { aTint: [new Float32Array(T), 3] }); M.forEach((x, i) => m.setMatrixAt(i, x)); s.add(m); const c = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.1, 20); c.position.z = 10; const r = this.lens.renderer; r.setRenderTarget(rt); r.setClearColor(0x2a1a0a, 1); r.clear(true, true, false); r.render(s, c); r.setRenderTarget(null); r.setClearColor(0, 0); disposeScene(s); return rt;
  }

  /** Whole grain for the three rounds: each falls straight down its own line and stays where it lands on the heap. */
  private sow() {
    const rnd = random(9), list: Falling[] = [], X = new THREE.Vector3(), Y = new THREE.Vector3(), N = new THREE.Vector3(), Z = new THREE.Vector3(), m = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let k = 0; k < 3; k++) for (let i = 0; i < (this.lean ? 20 : 44); i++) {
      const d = 16.2 + 6.4 * rnd(), x = (rnd() * 2 - 1) * TAN * d * this.aspect * 1.02, e = 0.3, y = crest(x, d) + 0.42, from = TAN * d - y + 1 + rnd() * 5;
      N.set(-(crest(x + e, d) - crest(x - e, d)) / (2 * e), 1, (crest(x, d + e) - crest(x, d - e)) / (2 * e)).normalize(); const a = rnd() * 6.283; Z.set(Math.cos(a), (rnd() - 0.5) * 0.3, Math.sin(a)); Z.addScaledVector(N, -Z.dot(N) * 0.9).normalize(); X.copy(N).addScaledVector(Z, -N.dot(Z)).normalize(); Y.crossVectors(Z, X); q.setFromRotationMatrix(m.makeBasis(X, Y, Z));
      list.push({ x, y, z: -d, size: 0.94 + rnd() * 0.12, at: ROUND(k) + 0.2 * (0.42 + 0.24 * Math.pow(rnd(), 0.8)), dur: 0.036 * Math.sqrt(from / 12), from, spin: (rnd() < 0.5 ? -1 : 1) * (2 + rnd() * 5), rest: { x: q.x, y: q.y, z: q.z, w: q.w } });
    }
    this.falling = list; this.fallTint = tints(list.length, rnd); this.fallAxis = list.map(() => { const x = rnd() - 0.5, y = rnd() - 0.5, z = rnd() - 0.5, l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; });
  }
  fit(w: number, h: number) { this.lens.resize(w, h); this.aspect = this.u.uAspect.value = w / h; this.heap = this.phone ? 0.24 : 0.55; this.sow(); }

  private w = { p: [0, 0, 0], p1: [0, 0, 0], q: Q(), q1: Q(), a: Q(), b: Q() };
  private rise(g: Thrown, c: number, p: number[], q: Quat) {
    const s = (c - g.at) / g.rise, e = clamp01(s), d = g.d + (FAR - g.d) * Math.pow(1 - e, 2.5), tx = g.u * this.aspect, x0 = g.hx * this.heap, y0 = g.hy * this.heap, h = mix(e, (FAR / d - 1) / (FAR / g.d - 1), 0.72) + 0.05 * Math.max(0, s - 1), f = Math.max(0, c - g.drop);
    p[0] = (x0 + (tx - x0) * h) * d * TAN; p[1] = (y0 + (g.v - y0) * h) * d * TAN - 150 * f * f; p[2] = -d - 9 * f; qset(q, g.ax, g.ay, g.az, g.rate * (c * 9 + f * 6) + g.at * 40);
  }
  private throwAll(c0: number, c1: number, c: number) {
    const w = this.w, B = this.big, M = this.mid, T = this.tiny, gloom = ramp(c, 0.36, 0.56) * (1 - ramp(c, 0.66, 0.86));
    for (let i = 0; i < this.thrown.length; i++) {
      const g = this.thrown[i]!; if (c1 < g.at || c0 < g.at) continue; this.rise(g, c0, w.p, w.q); this.rise(g, c1, w.p1, w.q1); const d = -w.p[2]!, half = d * TAN, ex = half * this.aspect + 0.6;
      if ((Math.abs(w.p[0]!) > ex && Math.abs(w.p1[0]!) > ex) || (Math.abs(w.p[1]!) > half + 0.6 && Math.abs(w.p1[1]!) > half + 0.6)) continue;
      (d < 8 ? B : d < 12.5 ? M : T).add(w.p[0]!, w.p[1]!, w.p[2]!, 1, mix(1, mix(1, 0.34, ramp(g.d, 5.5, 21)), gloom), w.p1[0]!, w.p1[1]!, w.p1[2]!, w.q, w.q1, this.thrownTint, i);
    }
  }
  private float(g: Husk, time: number, flow: number, p: number[], q: Quat) {
    const w = this.w, hy = TAN * g.d, hx = hy * this.aspect, L = 2.7 * hx, run = g.x * L + flow * g.speed, cyc = Math.floor(run / L), x = run - cyc * L - 1.35 * hx, along = (x / hx) * 0.5 + 0.5; const r = (k: number) => fract(Math.sin(cyc * k + (k < 20 ? g.a : k < 50 ? g.c : g.b) * 43.7) * 43758.547), h0 = r(12.98), h1 = r(78.23), h2 = r(37.71);
    const t = time * g.beat + h0 * 6.283, slip = Math.sin(t); p[0] = x + 0.34 * Math.cos(t * 0.5); p[1] = hy * mix(-0.62, 1.12, h1) - hy * 0.42 * along * (0.3 + h2) + 0.42 * slip + 0.55 * Math.sin(x * 0.21 + time * 0.9 + h2 * 6.283); p[2] = -g.d + Math.sin(t * 0.37 + h1 * 6.283) * 0.9;
    // a hand moving through the air pushes what is near it
    const H = this.hand, v = Math.hypot(H.vx, H.vy); let near = 0; if (v > 0.01) { const ax = (p[0]! / hx - H.x) * this.aspect, ay = p[1]! / hy - H.y, l = Math.hypot(ax, ay) || 1; near = Math.exp(-l * l * 9); p[0] = p[0]! + (H.vx * 1.1 + (ax / l) * v * 0.45) * near * hy; p[1] = p[1]! + (H.vy * 1.1 + (ay / l) * v * 0.45) * near * hy; }
    qset(w.a, 1, 0, 0, 1.2 * Math.cos(t * 0.5 + h0 * 3)); const lx = h0 - 0.5, ly = h1 - 0.5, l = Math.hypot(lx, ly, 1.3); qset(w.b, lx / l, ly / l, 1.3 / l, t + near * v * 6); qmul(w.a, w.b, q); qset(w.b, 0, 0, 1, h2 * 6.283 + slip * 0.55 + near * H.vx * 4); w.a.x = q.x; w.a.y = q.y; w.a.z = q.z; w.a.w = q.w; qmul(w.a, w.b, q);
  }
  private blowAll(list: Husk[], to: Flock, flux: number, t0: number, t1: number, f0: number, f1: number) {
    const w = this.w; for (let i = 0; i < list.length; i++) { const g = list[i]!, s = ramp(flux, g.gate, g.gate + 0.1); if (s <= 0) continue; this.float(g, t0, f0, w.p, w.q); if (this.quiet && w.p[0]! < 0 && w.p[1]! > 0.2 * w.p[2]! * TAN) continue; this.float(g, t1, f1, w.p1, w.q1); if (Math.abs(w.p1[0]! - w.p[0]!) > 3) continue; to.add(w.p[0]!, w.p[1]!, w.p[2]!, g.size * s, 1, w.p1[0]!, w.p1[1]!, w.p1[2]!, w.q, w.q1, this.chaffTint, i); }
  }
  private fall(g: Falling, ax: [number, number, number], at: number, p: number[], q: Quat) { const s = (at - g.at) / g.dur, e = clamp01(s), hop = clamp01((s - 1) / 0.22); p[0] = g.x; p[1] = g.y + g.from * (1 - e * e) + 0.5 * hop * (1 - hop); p[2] = g.z; qset(this.w.a, ax[0], ax[1], ax[2], (1 - e) * g.spin + Math.sin(hop * Math.PI) * 0.35); qmul(g.rest, this.w.a, q); }

  /** One screen refresh; false when there was nothing to draw. `sink` is how far the settled heap has gone down, in half heights of the picture. */
  frame(p: number, now: number, sink: number, still = false) {
    if (p > 0 && p <= 0.95 && !still && !this.lens.free) return true;
    const L = this.lens, u = this.u, dt = Math.min(0.05, Math.max(0, now - this.last) / 1000); this.last = now; if (!this.assets) return false; this.quiet = still; const g = still ? 0.5 : gust(p), wind = this.part === "wind", air = !wind ? 0 : still ? 1 : ramp(p, 0.2, 0.26) * (1 - ramp(p, 0.8, 0.9)); const dp = Math.max(-0.006, Math.min(0.006, p - this.was)); this.was = p;
    if (p > 0.95 || (p <= 0 && !still)) { L.clear(); return false; } L.pace(now); const heavy = !wind && p > 0.04 && p < 0.2; if (heavy !== this.heavy) { this.heavy = heavy; L.settle(); } // the curtain may cost sharpness; the calm after it should not
    const speed = 5 + 13 * g, pulse = 0.75 + 0.9 * g; this.time += dt * pulse; this.flow += dt * speed; const h = this.hand; h.vx *= Math.exp(-dt * 4); h.vy *= Math.exp(-dt * 4);
    const c = still ? 2 : p / CURTAIN, thrown = !wind && c > 0 && c < 1.08; u.uWall.value = thrown && c < 0.83 ? ramp(c, 0.4, 0.53) : 0; u.uEdge.value = 1.9 - 72 * Math.pow(Math.max(0, c - 0.6), 2); this.wall!.visible = u.uWall.value > 0.001; const full = u.uWall.value > 0.995 && c < 0.6;
    // the shutter never closes to nothing: even held still, thrown grain is caught moving
    const open = (Math.max(0.0011, Math.abs(dp) * 0.55) * (dp < 0 ? -1 : 1)) / CURTAIN * (1 - 0.45 * ramp(c, 0.6, 0.72)), sec = mix(0.012, 0.0065, g), w = this.w;
    for (const f of [this.big, this.mid, this.tiny, this.husks, this.awns]) f.begin();
    if (thrown) this.throwAll(c - open / 2, c + open / 2, c);
    if (wind && (p > ROUND(0) || still)) { const at = still ? 9 : p; for (let i = 0; i < this.falling.length; i++) { const f = this.falling[i]!, e = clamp01((at - f.at) / f.dur); if (at < f.at) continue; const half = Math.min(0.0006, (0.11 * f.dur) / (2 * f.from * e + 0.5)); this.fall(f, this.fallAxis[i]!, at - half, w.p, w.q); const low = sink * TAN * -w.p[2]!; if (w.p[1]! - low > -w.p[2]! * TAN + 1 || w.p[1]! - low < w.p[2]! * TAN - 1) continue; this.fall(f, this.fallAxis[i]!, at + half, w.p1, w.q1); this.big.add(w.p[0]!, w.p[1]! - low, w.p[2]!, f.size, 1, w.p1[0]!, w.p1[1]! - low, w.p1[2]!, w.q, w.q1, this.fallTint, i); } }
    if (air > 0.001 && !full) { const flux = air * (still ? 0.3 : 0.13 + 0.87 * g), t = this.time, fl = this.flow; this.blowAll(this.chaff, this.husks, flux, t - sec * pulse / 2, t + sec * pulse / 2, fl - sec * speed / 2, fl + sec * speed / 2); this.blowAll(this.bits, this.awns, flux, t - sec * pulse / 6, t + sec * pulse / 6, fl - sec * speed / 6, fl + sec * speed / 6); }
    for (const f of [this.big, this.mid, this.tiny, this.husks, this.awns]) f.end();
    const cover = ramp(c, 0.3, 0.45) * (1 - ramp(c, 0.66, 0.85));
    L.expose(this.scene, { samples: still ? 32 : L.samples(cover > 0.5 ? 6 : 8), shutter: 1, aperture: 0.045, focus: thrown ? 15 : 19, part: mix(1, 0.78, cover), each: (m) => { Flock.shut.value = m + 0.5; const cc = c + m * open; u.uZoom.value = 0.3 + 1.5 * Math.pow(1 - clamp01((cc - 0.2) / 0.45), 2); u.uShift.value = 9 * Math.pow(Math.max(0, c + m * open * 0.5 - 0.62), 2); } }); return true;
  }
  /** One picture nobody sees, so that the graphics chip has done everything once before the scroll arrives. */
  rehearse(p: number) { this.frame(p, performance.now(), 0); this.lens.clear(); }
  /** Half the height of the picture at distance d. */
  static half(d: number) { return d * TAN; }
  dispose() { this.gone = true; disposeScene(this.scene); this.tile?.dispose(); this.assets?.dispose(); this.lens.dispose(); }
}
