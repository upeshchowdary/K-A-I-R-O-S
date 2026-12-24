/** The living picture behind the page. Pages say which field and which moment; the camera, the light and the glass glide there. */
import { FS, VS } from "./shader";
import { PHOTO, ROOFS, type P } from "./place";

export interface Air { cloud: number; rain: number; wind: number }
export interface View { x: number; y: number; scale: number }
type Light = [number, number, number, number];
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** How much dawn, day, dusk and night there is at an hour of the clock. */
export function lightAt(h: number): Light {
  const ease = (a: number, b: number) => { const t = clamp((h - a) / (b - a)); return t * t * (3 - 2 * t); };
  const dawn = h < 12 ? ease(4.8, 6.2) * (1 - ease(6.8, 9)) : 0;
  const day = h < 12 ? ease(6.8, 9) : 1 - ease(15.2, 17.4);
  const dusk = h > 12 ? ease(15.2, 17.4) * (1 - ease(18, 19.4)) : 0;
  return [dawn, day, dusk, clamp(1 - dawn - day - dusk)];
}

export class Scene {
  private gl: WebGL2RenderingContext;
  private u: Record<string, WebGLUniformLocation> = {};
  private tex: WebGLTexture | null = null;
  private view: View = { x: PHOTO.w / 2, y: PHOTO.h / 2, scale: 2.4 };
  private goal: View = { ...this.view };
  private speed: View = { x: 0, y: 0, scale: 0 };
  private light: Light = [0, 1, 0, 0];
  private lightGoal: Light = [0, 1, 0, 0];
  private air: Air = { cloud: 0.15, rain: 0, wind: 8 };
  private airGoal: Air = { ...this.air };
  private lean = [0, 0];
  private leanGoal = [0, 0];
  private mouse = [600, 0];
  private mouseGoal = [600, 0];
  private ring: readonly P[] = [];
  private pick = 0;
  private open = 0;
  private time = 40;
  private last = 0;
  private raf = 0;
  private drawn = 0;
  private css = { w: 1, h: 1 };
  private panels: HTMLElement[] = [];
  private shown = new WeakMap<HTMLElement, number>();
  private listeners = new Set<(toScreen: (p: P) => [number, number], open: number) => void>();
  private watch: ResizeObserver;
  private gone = false;

  constructor(private canvas: HTMLCanvasElement, private opts: { still: boolean; small: boolean; glass: boolean }) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("webgl2");
    this.gl = gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getAttachedShaders(p)!.map((s) => gl.getShaderInfoLog(s)).join("\n"));
    gl.useProgram(p);
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i += 1) { const n = gl.getActiveUniform(p, i)!.name; this.u[n.replace("[0]", "")] = gl.getUniformLocation(p, n)!; }
    gl.uniform2fv(this.u.u_roof!, new Float32Array(ROOFS.flat()));
    gl.uniform2f(this.u.u_photo!, PHOTO.w, PHOTO.h);
    this.watch = new ResizeObserver(() => this.fit());
    this.watch.observe(canvas);
    this.fit();
    if (opts.still) this.open = 1;
    const img = new Image();
    img.decoding = "async";
    img.src = `/live/land-${opts.small ? "s" : "l"}.webp`;
    img.decode().then(() => {
      if (this.gone) return;
      this.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      this.wake();
    }, () => { /* the page's own dark ground stays */ });
    document.addEventListener("visibilitychange", this.wake);
  }
  /** Look at a place, with it standing at (sx, sy) of the screen, `scale` photo pixels to one of ours. */
  look(at: P, scale: number, sx = 0.5, sy = 0.5, cut = false) {
    const w = this.css.w * scale, h = this.css.h * scale;
    this.goal = { scale, x: clamp(at[0] - (sx - 0.5) * w, w / 2 + 24, PHOTO.w - w / 2 - 24), y: clamp(at[1] - (sy - 0.5) * h, h / 2 + 24, PHOTO.h - h / 2 - 24) };
    if (w > PHOTO.w) this.goal.x = PHOTO.w / 2;
    if (h > PHOTO.h) this.goal.y = PHOTO.h / 2;
    if (cut || this.opts.still) { this.view = { ...this.goal }; this.speed = { x: 0, y: 0, scale: 0 }; }
    this.wake();
  }
  field(ring: readonly P[] | null) { if (ring === this.ring) return; this.ring = ring ?? []; this.pick = this.opts.still ? 1 : 0; this.wake(); }
  hour(h: number, cut = false) { this.lightGoal = lightAt(h); if (cut) this.light = [...this.lightGoal]; this.wake(); }
  weather(a: Air) { this.airGoal = a; this.wake(); }
  pointer(x: number, y: number) { this.mouseGoal = [x, y]; this.leanGoal = this.opts.still ? [0, 0] : [x / this.css.w - 0.5, y / this.css.h - 0.5]; this.wake(); }
  glass(els: HTMLElement[]) { this.panels = els; this.wake(); }
  onFrame(f: (toScreen: (p: P) => [number, number], open: number) => void) { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  dispose() { this.gone = true; cancelAnimationFrame(this.raf); this.watch.disconnect(); document.removeEventListener("visibilitychange", this.wake); this.gl.getExtension("WEBGL_lose_context")?.loseContext(); }

  private fit() {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width) return;
    this.css = { w: r.width, h: r.height };
    const dpr = Math.min(devicePixelRatio || 1, this.opts.small ? 1.5 : 1.35);
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.wake();
  }
  private wake = () => { if (!this.raf && !this.gone && !document.hidden) { this.last = 0; this.raf = requestAnimationFrame(this.tick); } };
  private tick = (t: number) => {
    this.raf = 0;
    if (this.gone || document.hidden) return;
    const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 0.016;
    this.last = t;
    const k = (r: number) => 1 - Math.exp(-dt * r);
    let busy = false;
    for (const a of ["x", "y", "scale"] as const) { const w = 3.1; for (let i = 0; i < 3; i += 1) { this.speed[a] += (-2 * w * this.speed[a] - w * w * (this.view[a] - this.goal[a])) * (dt / 3); this.view[a] += this.speed[a] * (dt / 3); } if (Math.abs(this.view[a] - this.goal[a]) > (a === "scale" ? 0.0005 : 0.2)) busy = true; }
    this.light = this.light.map((v, i) => v + (this.lightGoal[i]! - v) * k(6)) as Light;
    for (const a of ["cloud", "rain", "wind"] as const) this.air[a] += (this.airGoal[a] - this.air[a]) * k(2);
    for (const i of [0, 1]) { this.lean[i]! += (this.leanGoal[i]! - this.lean[i]!) * k(3.4); this.mouse[i]! += (this.mouseGoal[i]! - this.mouse[i]!) * k(9); }
    if (this.tex) this.open = Math.min(1, this.open + dt / 2.1);
    if (this.ring.length) this.pick = Math.min(1, this.pick + dt / 1.5);
    if (this.opts.still) this.pick = 1; else this.time += dt;
    // drifting clouds need thirty pictures a second; the camera and the arrival get all of them
    if (busy || this.open < 1 || this.pick < 1 || t - this.drawn > 30) { this.drawn = t; if (this.tex) { this.draw(); const o = 1 - (1 - this.open) ** 3; for (const f of this.listeners) f(this.toScreen, o); } }
    if (!this.opts.still || busy) this.raf = requestAnimationFrame(this.tick);
  };
  private toScreen = (p: P): [number, number] => { const v = this.view; const L = 16; return [(p[0] - this.lean[0]! * L - v.x) / v.scale + this.css.w / 2, (p[1] - this.lean[1]! * L - v.y) / v.scale + this.css.h / 2]; };
  private draw() {
    const { gl, u, view: v } = this;
    const dpr = this.canvas.width / this.css.w;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.u_res!, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.u_dpr!, dpr);
    const open = 1 - (1 - this.open) ** 3;
    const scale = v.scale * (1 + (1 - open) * 0.22); // arriving is coming down through the cloud
    gl.uniform2f(u.u_origin!, v.x - (this.css.w * scale) / 2, v.y - (this.css.h * scale) / 2);
    gl.uniform1f(u.u_scale!, scale);
    gl.uniform2f(u.u_lean!, this.lean[0]!, this.lean[1]!);
    gl.uniform2f(u.u_mouse!, this.mouse[0]!, this.mouse[1]!);
    gl.uniform1f(u.u_time!, this.time);
    gl.uniform1f(u.u_cloud!, this.air.cloud);
    gl.uniform1f(u.u_rain!, this.air.rain);
    gl.uniform1f(u.u_wind!, this.air.wind);
    gl.uniform1f(u.u_open!, open);
    gl.uniform1f(u.u_pick!, this.pick);
    gl.uniform4f(u.u_light!, ...this.light);
    gl.uniform1i(u.u_rings!, this.ring.length);
    if (this.ring.length) gl.uniform2fv(u.u_ring!, new Float32Array(this.ring.flat()));
    const box: number[] = [], round: number[] = [], show: number[] = [];
    if (this.opts.glass) for (const el of this.panels.slice(0, 8)) { const r = el.getBoundingClientRect(); const o = Number(getComputedStyle(el).opacity); this.shown.set(el, o); box.push(r.left, r.top, r.width, r.height); round.push(Math.min(Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, r.height / 2)); show.push(o); }
    gl.uniform1i(u.u_panels!, round.length);
    if (round.length) { gl.uniform4fv(u.u_panel!, new Float32Array(box)); gl.uniform1fv(u.u_round!, new Float32Array(round)); gl.uniform1fv(u.u_show!, new Float32Array(show)); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
