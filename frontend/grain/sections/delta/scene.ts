/** The land in WebGL: one mesh, one draw, one shader. Loaded only when the section is near. */
import { chip, learnChip, quietContext, turnstile } from "../../lib/gl";
import { BufferAttribute, BufferGeometry, Color, ClampToEdgeWrapping, DataTexture, GLSL3, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NoColorSpace, OrthographicCamera, RawShaderMaterial, RepeatWrapping, RGBAFormat, Scene, SRGBColorSpace, Texture, UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderer } from "three";
import type { View } from "./camera";
import { LAND, SUN } from "./places";
import { bitmap, type Data, type Grid } from "./readings";
import { FRAG, VERT } from "./shaders";

export interface Weather { solid: number; tau: readonly [number, number, number]; ground: number; front: number; /** thicker mist behind words, in CSS pixels from the top left; three at most */ veils: readonly Veil[] }
export interface Veil { x: number; y: number; rx: number; ry: number; k: number }
const HAZE = new Color("#dfe8ec"); // linear in the shader, so solid mist comes out as exactly this
const az = (SUN.azimuth * Math.PI) / 180, el = (SUN.elevation * Math.PI) / 180;
const pause = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Hills as a fine grid; the plain, level in the data, as one sheet carried far out so the horizon is only air. */
function land(g: Grid, step: number) {
  const at = (i: number, j: number) => { let s = 0, n = 0; for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const a = i + x, b = j + y; if (a >= 0 && b >= 0 && a < g.w && b < g.h) { const w = x || y ? 1 : 2; s += g.d[b * g.w + a]! * w; n += w; } } return s / n; };
  const cols = Math.floor((g.w - 1) / step), rows = Math.floor((g.h - 1) / step), id = new Int32Array((cols + 1) * (rows + 1)).fill(-1), pos: number[] = [], idx: number[] = [];
  const h = new Float32Array((cols + 1) * (rows + 1)); for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { const v = at(i * step, j * step); h[j * (cols + 1) + i] = v < 0.6 ? 0 : v; }
  const v = (i: number, j: number) => { const k = j * (cols + 1) + i; if (id[k]! < 0) { id[k] = pos.length / 3; pos.push(((i * step + 0.5) / g.w - 0.5) * LAND.x, (h[k]! / 1000) * LAND.exaggeration, ((j * step + 0.5) / g.h - 0.5) * LAND.z); } return id[k]!; };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const k = j * (cols + 1) + i; if (h[k]! + h[k + 1]! + h[k + cols + 1]! + h[k + cols + 2]! === 0) continue; const a = v(i, j), b = v(i + 1, j), c = v(i, j + 1), d = v(i + 1, j + 1); idx.push(a, c, b, b, c, d); }
  const o = pos.length / 3, X = LAND.x / 2, Z = LAND.z / 2, F = 400, xs = [-F, -X, X, F], zs = [-F, -Z, Z, F]; for (const z of zs) for (const x of xs) pos.push(x, -0.0015, z);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const a = o + j * 4 + i; idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
  const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); geo.setIndex(new BufferAttribute(new Uint32Array(idx), 1)); return geo;
}

export async function createLand(canvas: HTMLCanvasElement, data: Data, src: { colour: string; weather: string }, tall: boolean) {
  const context = await quietContext(canvas, { antialias: !tall, alpha: false, depth: true, stencil: false, powerPreference: "high-performance" }); if (!context) throw new Error("no WebGL2"); await learnChip();
  const gl = new WebGLRenderer({ canvas, context, antialias: !tall, alpha: false, depth: true, stencil: false }); gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production"; gl.autoClear = true; gl.setClearColor(HAZE, 1);
  const tidy = <T extends Texture>(t: T, repeat: boolean) => { t.wrapS = t.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.flipY = false; t.anisotropy = repeat ? 2 : Math.min(tall ? 4 : 8, gl.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t; };
  const cb = await bitmap(src.colour), col = tidy(new Texture(cb), false); col.colorSpace = SRGBColorSpace; const size = new Vector2(cb.width, cb.height); await pause(); gl.initTexture(col); cb.close(); // the graphics chip has it now: give the 14 MB back
  const wb = await bitmap(src.weather), wx = tidy(new Texture(wb), true); wx.colorSpace = NoColorSpace; await pause(); gl.initTexture(wx); wb.close();
  const { health, mask } = data, n = health.w * health.h, px = new Uint8Array(n * 4);
  for (let y = 0; y < health.h; y += 214) { for (let i = y * health.w, e = Math.min(n, (y + 214) * health.w); i < e; i++) { const m = mask.d[i]!; px[i * 4] = health.d[i]!; px[i * 4 + 1] = m < 128 ? Math.min(255, m * 2.125) : 0; px[i * 4 + 2] = m > 128 ? Math.min(255, (m - 135) * 2.125) : 0; px[i * 4 + 3] = 255; } await pause(); }
  const dt = tidy(new DataTexture(px, health.w, health.h, RGBAFormat, UnsignedByteType), false); gl.initTexture(dt); await pause();
  const uniforms = {
    uVP: { value: new Matrix4() }, uCol: { value: col }, uData: { value: dt }, uWx: { value: wx }, uCam: { value: new Vector3() }, uSun: { value: new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)) }, uHaze: { value: new Vector3(HAZE.r, HAZE.g, HAZE.b) },
    uTau: { value: new Vector3() }, uLand: { value: new Vector2(LAND.x, LAND.z) }, uSize: { value: size }, uVeil: { value: [new Vector4(), new Vector4(), new Vector4()] }, uMist: { value: new Vector2(0.32, 0.55) }, uTime: { value: 0 }, uSolid: { value: 1 }, uGround: { value: 0 }, uFront: { value: -99 }, uVeilK: { value: new Vector3() }, uPx: { value: 1 },
  };
  const geo = land(data.height, tall ? 2 : 1), mat = new RawShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, glslVersion: GLSL3 }), mesh = new Mesh(geo, mat); mesh.frustumCulled = false; const scene = new Scene(); scene.add(mesh); const cam = new OrthographicCamera();
  await gl.compileAsync(scene, cam); // built off screen, or the first sight of the land would wait for it
  let h = 1, ratio = 1; const gate = turnstile(gl.getContext() as WebGL2RenderingContext);
  return {
    /** The last picture is done: ask before drawing another. */
    free: gate.free,
    /** How many pixels this chip can fill for a whole flight, settled before the land is seen. */
    ratio: (best: number) => Math.min(best, [1.25, 1.15, 1.05, 1, 0.9][Math.min(4, chip.level)]!),
    size(cw: number, ch: number, r: number) { h = ch; ratio = r; gl.setPixelRatio(r); gl.setSize(cw, ch, false); uniforms.uPx.value = Math.max(1, 1.25 * r); },
    draw(v: View, s: Weather, time: number) {
      uniforms.uVP.value.fromArray(v.vp); uniforms.uCam.value.set(...v.pos); uniforms.uTime.value = time; uniforms.uSolid.value = s.solid; uniforms.uTau.value.set(...s.tau); uniforms.uGround.value = s.ground; uniforms.uFront.value = s.front;
      uniforms.uVeil.value.forEach((u, i) => { const q = s.veils[i]; uniforms.uVeilK.value.setComponent(i, q?.k ?? 0); if (q) u.set(q.x / q.rx, (h - q.y) / q.ry, 1 / (q.rx * ratio), 1 / (q.ry * ratio)); }); gl.render(scene, cam); gate.given();
    },
    dispose() { geo.dispose(); mat.dispose(); [col, dt, wx].forEach((t) => t.dispose()); gl.dispose(); gl.forceContextLoss(); },
  };
}
export type Land = Awaited<ReturnType<typeof createLand>>;
