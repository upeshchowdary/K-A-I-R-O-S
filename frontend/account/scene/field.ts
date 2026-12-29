/**
 * The field behind the sign-in pages: one real photograph, lit again in every frame. `light` runs from 0, before sunrise, over 0.5, the sun just up,
 * to 1, full morning. Sky, sunlight and mist follow it; wind goes through the paddy and the canal ripples. Nothing is painted into the picture that
 * was not there except the sun, the mist and the shadow of a cloud. No library: a whole page of three.js would be heavier than the photograph.
 * The photograph and its map come from asset-pipeline/account/field.mjs.
 */
import { chip, learnChip, quietContext, turnstile } from "@/grain/lib/gl";

const VERT = `#version 300 es
in vec2 at; out vec2 uv; void main() { uv = vec2(at.x, -at.y) * .5 + .5; gl_Position = vec4(at, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D photo, map, cloudy; uniform vec4 crop; uniform vec2 look; uniform float light, time, shade, walk, wind;
const float H = .366; const vec2 FAR = vec2(.262, .378); const float SUN = .505;
vec3 lin(vec3 c) { return c * (c * (c * .305306011 + .682171111) + .012522878); }
vec3 enc(vec3 c) { c = clamp(c, 0., 1.); return max(1.055 * pow(c, vec3(.416666667)) - .055, 0.); }
float n(vec2 p) { return texture(cloudy, p).r; } float broad(vec2 p) { return textureLod(cloudy, p, 3.5).r; }
vec3 three(vec3 a, vec3 b, vec3 c, float t) { return t < .5 ? mix(a, b, smoothstep(0., .5, t)) : mix(b, c, smoothstep(.5, 1., t)); }
float three1(float a, float b, float c, float t) { return three(vec3(a), vec3(b), vec3(c), t).x; }
void main() {
  vec2 p = crop.xy + uv * crop.zw; p = FAR + (p - FAR) / (1. + walk * (.10 + .55 * clamp(abs(p.y - H) * 1.6, 0., 1.)));
  float near = clamp((p.y - H) / (1. - H), 0., 1.); p += look * vec2(.35 + near, .25 + near * .6); near = clamp((p.y - H) / (1. - H), 0., 1.);
  vec2 ground = vec2((p.x - FAR.x) / (near + .045), .16 / (near + .045));           // where on the land this point lies
  vec3 m = texture(map, p).rgb;
  // wind: long gusts travel over the land, blades answer with a short tremble
  float gust = n(ground * .055 + vec2(-time * .012, time * .005)), blade = sin(time * 2.1 + p.x * 210. + gust * 9.) * .5 + sin(time * 3.3 + p.x * 420. + p.y * 160.) * .25;
  float push = smoothstep(.38, .74, gust);
  p.x += wind * m.g * near * (push * .0021 + blade * (.00025 + push * .0006));
  float rip = sin(p.y * 900. / (near + .3) - time * 1.5 + n(p * 9.) * 12.) * .25 + n(vec2(p.x * 5., p.y * 26. - time * .05)) - .5; p.y += wind * m.r * rip * .0007 * (near + .25); p.x += wind * m.r * rip * .0005;

  vec3 c = lin(texture(photo, p).rgb); float l = dot(c, vec3(.2126, .7152, .0722));
  float sky = smoothstep(.17, .36, l) * smoothstep(H + .01, H - .008, p.y), t = light, up = clamp(p.y / H, 0., 1.);

  // the sun comes up behind the palms
  vec2 s = vec2(p.x - SUN - .02 * t, (p.y - mix(.392, .165, smoothstep(.12, 1., t))) * .667); float d = length(s), day = smoothstep(.2, .55, t), glare = smoothstep(.52, .8, t);
  float disc = mix(smoothstep(.0205, .0190, d) * day, 1.15 * exp(-d * d * 620.) + .30 * exp(-d * 11.), glare), halo = (exp(-d * mix(7., 4.2, t)) * .7 + exp(-d * 17.) * .55 * (1. - glare)) * mix(.32, .8, day), low = exp(-abs(p.y - H) * 9.) * exp(-abs(s.x) * 2.2);
  vec3 sunlit = three(vec3(1., .42, .22), vec3(1., .54, .20), vec3(1., .9, .68), t);

  // sky
  vec3 high = three(vec3(.120, .205, .360), vec3(.235, .400, .640), vec3(.115, .330, .680), t), mid = three(vec3(.400, .385, .470), vec3(.760, .560, .470), vec3(.390, .640, .860), t), rim = three(vec3(.800, .470, .330), vec3(.960, .480, .190), vec3(.830, .890, .880), t);
  vec3 air = mix(mix(high, mid, smoothstep(0., .62, up)), rim, smoothstep(.45, 1., up)); air *= mix(.94, 1.06, broad(vec2(p.x * .55 - time * .0012, p.y * 1.7)));
  air = mix(air, air + sunlit * halo * three1(.25, .50, .60, t), 1.) + sunlit * low * three1(.10, .20, .05, t); air = mix(air, mix(vec3(1.9, 1.62, 1.12), vec3(1.5, 1.42, 1.26), glare), min(disc, 1.));

  // land
  float grey = three1(.30, .0, .0, t); vec3 gain = three(vec3(.56, .64, .92), vec3(1.95, 1.58, 1.02), vec3(1.80, 1.76, 1.52), t), land = mix(c, vec3(l), grey) * gain;
  float open = n(ground * .034 + vec2(time * .0035, 0.)), sunny = smoothstep(.40, .60, open + (t - .5) * .5) * day;    // thin cloud: patches of sun wander over the field
  float still_dark = smoothstep(-.12, .12, (t - .22) * 2.4 - near * .55 + (open - .5) * .5);           // the first light reaches the far fields first
  land *= mix(vec3(.80, .84, .98), mix(vec3(1.), sunlit * 1.34, .52), sunny * still_dark);
  land += c * vec3(.9, 1., .35) * m.g * push * wind * three1(.05, .20, .22, t);                                             // blades turned over by the wind are lighter
  land = mix(land, land * .35 + mix(mid, rim, .55) * .40, m.r * three1(.62, .55, .30, t)); land += sunlit * m.r * day * pow(max(0., 1. - abs(p.x - .30) * 5.), 2.) * .10 * (.6 + rip * .5);
  float shadow = smoothstep(.30, .0, abs(ground.x * .16 + .02 + (open - .5) * .35 - mix(-1.15, 1.35, shade))) * step(.001, shade) * step(shade, .999); land *= 1. - shadow * .52;

  // mist lies on the far land, thick before sunrise and nearly gone by morning
  float far = 1. - exp(-pow(three1(.105, .062, .022, t) / (near + .02), 1.55)), wisp = n(vec2(p.x * 1.1 - time * .006, p.y * 5.)) * .8 + n(vec2(p.x * 2.6 + time * .004, p.y * 12.)) * .35; far *= mix(clamp(.34 + wisp * 1.1, 0., 1.), 1., smoothstep(.05, .0, near)) * three1(.90, .74, .34, t);
  float trees = smoothstep(H, H - .075, p.y), veil = p.y > H ? far : mix(three1(.90, .74, .34, t), three1(.14, .09, .04, t), trees);
  vec3 fog = mix(mix(mid, rim, .62), sunlit, day * exp(-abs(s.x) * 3.2) * .38) * three1(.80, .96, 1., t); land = mix(land, fog, clamp(veil, 0., .92));
  float deep = three1(.10, .34, .20, t); land = mix(land, land * land * (3. - 2. * land) * vec3(1.12, 1.08, .92), deep * smoothstep(.02, .30, near)); land = mix(vec3(dot(land, vec3(.2126, .7152, .0722))), land, 1. + .10 * day);
  vec3 r = mix(land, air, sky); r += sunlit * halo * (1. - sky) * three1(.0, .10, .055, t); r *= 1. - shadow * sky * .06;
  r = r / (1. + max(r - .82, 0.) * .9);
  o = vec4(enc(r) + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255., 1.);
}`;

/** Soft noise that repeats without a seam, 256 points wide. */
function clouds() {
  const N = 256, out = new Float32Array(N * N); let seed = 11, amp = 1, sum = 0; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let cells = 4; cells <= 64; cells *= 2, amp *= 0.5) { const g = Float32Array.from({ length: cells * cells }, rnd), at = (x: number, y: number) => g[(y % cells) * cells + (x % cells)]!; sum += amp;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = (x / N) * cells, v = (y / N) * cells, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, f = a * a * (3 - 2 * a), h = b * b * (3 - 2 * b); out[y * N + x]! += amp * ((at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - h) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * h); } }
  const px = new Uint8Array(N * N); let lo = 1e9, hi = -1e9; for (const v of out) { lo = Math.min(lo, v / sum); hi = Math.max(hi, v / sum); } for (let i = 0; i < px.length; i++) px[i] = 255 * ((out[i]! / sum - lo) / (hi - lo)); return { px, N };
}

async function picture(url: string) { const i = new Image(); i.src = url; await i.decode(); return createImageBitmap(i, { premultiplyAlpha: "none", colorSpaceConversion: "none" }); }

const NAMES = ["photo", "map", "cloudy", "crop", "look", "light", "time", "shade", "walk", "wind"] as const;
/** Where the light stands when the page opens; public/account/field-dawn.avif shows the same moment, so the picture is there before the program is. */
export const DAWN = 0.3;
export class Field {
  readonly canvas = document.createElement("canvas"); calm = false; private u = {} as Record<(typeof NAMES)[number], WebGLUniformLocation | null>; private gate: ReturnType<typeof turnstile>;
  private now = DAWN; private to = 0.5; private pace = 1.5; private speed = 0; private eye: [number, number] = [0, 0]; private aim: [number, number] = [0, 0]; private cloudAt = -1; private walkAt = -1; private last = 0; private clock = 40; private size = { w: 0, h: 0 }; private scale = 1; private slow = 0; private late = false; private drawn = 0; private half = false;
  private constructor(private gl: WebGL2RenderingContext) { this.gate = turnstile(gl); }

  static async open(box: HTMLElement, small: boolean): Promise<Field | null> {
    const canvas = document.createElement("canvas"), learned = learnChip(), gl = await quietContext(canvas, { alpha: false, antialias: false, depth: false, powerPreference: "low-power" }); if (!gl) return null;
    const f = new Field(gl); (f as { canvas: HTMLCanvasElement }).canvas = canvas;
    const [photo, map] = await Promise.all([picture(small ? "/account/field-small.avif" : "/account/field.avif"), picture("/account/field-map.webp"), learned]); if (gl.isContextLost()) return null;
    const prog = gl.createProgram()!; for (const [kind, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) { const s = gl.createShader(kind)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
    gl.linkProgram(prog); const parallel = gl.getExtension("KHR_parallel_shader_compile"); while (parallel && !gl.isContextLost() && !gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 16));
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn("The field cannot be drawn here:", gl.getAttachedShaders(prog)?.map((s) => gl.getShaderInfoLog(s)).join(" ")); return null; }
    gl.useProgram(prog); const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const at = gl.getAttribLocation(prog, "at"); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    for (const k of NAMES) f.u[k] = gl.getUniformLocation(prog, k);
    const hang = (unit: number, wrap: number, min: number, give: () => void) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); give(); if (min !== gl.LINEAR) gl.generateMipmap(gl.TEXTURE_2D); };
    hang(0, gl.MIRRORED_REPEAT, gl.LINEAR_MIPMAP_LINEAR, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, photo)); hang(1, gl.CLAMP_TO_EDGE, gl.LINEAR, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, map));
    const { px, N } = clouds(); hang(2, gl.REPEAT, gl.LINEAR_MIPMAP_LINEAR, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, px));
    gl.uniform1i(f.u.photo, 0); gl.uniform1i(f.u.map, 1); gl.uniform1i(f.u.cloudy, 2); photo.close(); map.close();
    f.half = chip.level >= 3; box.prepend(canvas); return f;
  }

  /** `free` is the share of the box, from the left, that nothing covers: the palms and the canal are put there. */
  arrange(w: number, h: number, free: number) {
    this.size = { w, h }; const px = Math.min(devicePixelRatio, 2, Math.sqrt((this.half ? 2.2e6 : 4.5e6) / (w * h))) * this.scale; this.canvas.width = Math.round(w * px); this.canvas.height = Math.round(h * px); this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const A = 1.5015, room = free < 1 ? 1.14 : 1.36, box = w / h, sw = box > A ? 1 / room : box / A / room, sh = (sw * A) / box, mid = free < 1 ? 0.45 : 0.44, x = Math.min(1 - sw - 0.012, Math.max(0.012, mid - (sw * free) / 2)), y = Math.min(1 - sh - 0.008, Math.max(0.008, 0.366 - sh * (free < 1 ? 0.45 : 0.56)));
    this.gl.uniform4f(this.u.crop, x, y, sw, sh);
  }
  /** The sun goes to this height in about so many seconds. */
  light(to: number, seconds = 1.5) { this.to = to; this.pace = seconds; if (this.calm) this.now = to; }
  /** A cloud passes over the field once. */
  cloud() { if (!this.calm) this.cloudAt = 0; }
  /** Along the canal, into the field. */
  walk() { if (!this.calm) this.walkAt = 0; }
  look(x: number, y: number) { this.aim = [x, y]; }

  /** Draws when it is time to; false when nothing more will move. */
  frame(t: number): boolean {
    const busy = this.walkAt >= 0 || this.cloudAt >= 0 || Math.abs(this.to - this.now) > 0.002 || Math.abs(this.aim[0] - this.eye[0]) + Math.abs(this.aim[1] - this.eye[1]) > 0.0004, gap = t - this.last;
    if (gap < (busy ? 12 : 22)) return true; // a picture that takes longer than 50 ms, again and again, is too large for this chip; one that is late because the machine is busy for a moment is not
    if (!this.gate.free()) { if (gap > 50 && !this.late) { this.late = true; if (++this.slow > 40 && this.scale > 0.7) { this.scale *= 0.84; this.slow = 0; this.arrange2(); } } return true; }
    const dt = Math.min(0.06, gap / 1000); this.last = t; this.clock += dt; this.late = false; if (++this.drawn % 90 === 0) this.slow = 0;
    const k = 4.6 / this.pace; this.speed += (k * k * (this.to - this.now) - 2 * k * this.speed) * dt; this.now += this.speed * dt; if (this.calm) this.now = this.to;
    for (const i of [0, 1] as const) this.eye[i] += (this.aim[i] - this.eye[i]) * (1 - Math.exp(-dt * 3.2));
    if (this.cloudAt >= 0) { this.cloudAt += dt / 1.9; if (this.cloudAt >= 1) this.cloudAt = -1; } if (this.walkAt >= 0) this.walkAt += dt / (this.walkAt < 1 ? 1.15 : 9);
    const g = this.gl, w = Math.max(0, this.walkAt); g.uniform1f(this.u.light, Math.min(1, Math.max(0, this.now))); g.uniform1f(this.u.time, this.clock); g.uniform1f(this.u.shade, Math.max(0, this.cloudAt)); g.uniform1f(this.u.walk, w < 1 ? w * w * (3 - 2 * w) : 1 + Math.min(1, (w - 1) * (w - 1) * 2)); // and slowly on, while the next page is on its way g.uniform1f(this.u.wind, this.calm ? 0 : 1); g.uniform2f(this.u.look, ...this.eye);
    g.drawArrays(g.TRIANGLES, 0, 3); this.gate.given(); return !this.calm;
  }
  private free = 1; private arrange2() { this.arrange(this.size.w, this.size.h, this.free); }
  fit(w: number, h: number, free: number) { this.free = free; this.arrange(w, h, free); }
  dispose() { this.canvas.remove(); this.gl.getExtension("WEBGL_lose_context")?.loseContext(); }
}
