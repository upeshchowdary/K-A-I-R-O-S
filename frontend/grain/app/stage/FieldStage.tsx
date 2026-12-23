"use client";
/**
 * The farm's field under the light of this very minute. Seven rendered light passes (asset-pipeline/grain/field.py) are mixed on the graphics card
 * from the sun's real position, cloud, rain and wind; the sky above the tree line is drawn, so it can be any height. A breath of wind moves the crop
 * for a few seconds after the page opens or is touched, then the picture rests: nothing moves while people read.
 */
import { useEffect, useRef } from "react";
import { decode } from "@/grain/lib/frames"; import { quietContext } from "@/grain/lib/gl"; import { useStill, useUpright } from "@/grain/lib/stage";
import GEN from "./field.generated.json"; import { css, weights, type Light } from "./light"; import s from "./stage.module.css";

const VERT = `#version 300 es
in vec2 p; out vec2 q; void main(){ q = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `#version 300 es
precision highp float; in vec2 q; out vec4 o;
uniform sampler2D uAmb, uRefl, uA, uB, uMap; uniform vec3 uK, uTop, uMid, uLow, uSun; uniform vec4 uView; uniform vec2 uW, uSize, uGlow; uniform float uT, uWind, uRain, uCloud, uDark, uH, uIn, uKa;
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
float h1(vec2 v){ return fract(sin(dot(v, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 v){ vec2 i = floor(v), f = fract(v); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 v){ float a = .5, r = 0.; for (int i = 0; i < 5; i++) { r += a * n2(v); v = mat2(1.6, 1.2, -1.2, 1.6) * v; a *= .5; } return r; }
/* e: 0 at the tree line, 1 at the top of the frame */
vec3 sky(float e, float x){
  vec3 c = mix(uLow, uMid, smoothstep(0., .30, e)); c = mix(c, uTop, smoothstep(.22, 1., e));
  float dx = x - uGlow.x; c = mix(c, mix(vec3(1., .80, .50), vec3(1., .62, .36), uDark), uGlow.y * .62 * exp(-dx * dx * 5.) * exp(-e * 5.5));
  float k = fbm(vec2(x * 1.7 + 3., e * 7. + x * .9)); float wisps = smoothstep(.47, .80, k) * smoothstep(.02, .22, e) * (1. - uCloud);
  float deck = fbm(vec2(x * 2.6, e * 5.2 + 7.)) - .5; c += wisps * mix(.055, .018, uDark) + deck * uCloud * mix(.085, .035, uDark); return c;
}
void main(){
  vec2 px = vec2(q.x, 1. - q.y) * uSize; vec2 uv = vec2(.5 + uView.w + (px.x - uSize.x * .5) * uView.x, uView.z + (px.y - uView.y) * uView.x * uKa);
  float x = (px.x / uSize.x - .5) * uSize.x / max(uSize.x, uSize.y * .8); float e = (uView.y - px.y) / uSize.y / .56; vec3 back = sky(max(e, 0.), x); vec3 col = back;
  if (uv.y > 0.) {
    vec4 m = texture(uMap, uv); float dist = pow(10., 2.9 * m.g); // metres
    float g = sin(uT * 1.35 - uv.x * 7. + uv.y * 5.) * .62 + sin(uT * 2.9 - uv.x * 23. + uv.y * 31.) * .26 + sin(uT * 5.1 + uv.x * 61.) * .12;
    vec2 w = vec2(g, .18 * g) * m.r * m.r * uWind * .0105 / (1. + dist * .16); vec2 u = uv + w; m = texture(uMap, u); float a = smoothstep(.02, .98, m.b);
    vec3 sk = lin(uTop) * .50 + lin(uMid) * .36 + lin(uLow) * .14; vec3 mir = lin(sky(clamp((px.y - uView.y) / uSize.y / .50, 0., 1.), x + g * .004 * uWind));
    vec3 f = lin(texture(uAmb, u).rgb) * uK.x * (sk + vec3(.034, .050, .082) * uDark) + lin(texture(uRefl, u).rgb) * uK.y * mir * .92 + (lin(texture(uA, u).rgb) * uW.x + lin(texture(uB, u).rgb) * uW.y) * uSun * 2.35;
    f *= mix(1.42, 2.9, uDark); f = f * (2.51 * f + .03) / (f * (2.43 * f + .59) + .14); f = pow(clamp(f, 0., 1.), vec3(1. / 2.2)); float l = dot(f, vec3(.3, .59, .11)); f = mix(vec3(l), f, .82); f = mix(f, f * vec3(1.035, .985, .94), 1. - uDark);
    vec3 air = mix(uLow, uMid, .45); air = mix(air, vec3(1., .80, .52), uGlow.y * .35 * exp(-pow(x - uGlow.x, 2.) * 3.)); float fog = (1. - exp(-dist / mix(620., 300., max(uRain, uCloud * .5)))) * .86 + .10 * exp(-pow((uv.y - uH) * 26., 2.));
    f = mix(f, air, clamp(fog, 0., .94)); col = mix(back, f, a);
    float mist = 1. - uIn; col = mix(col, mix(uMid, uLow, .4), smoothstep(0., 1., mist * 1.6 - (uv.y - uH) * .9 * mist) * a);
  }
  if (uRain > .02) { float ra = 0.; for (int i = 0; i < 2; i++) { float z = 1. + float(i) * .7; vec2 r = vec2((px.x + px.y * .10) / (3.2 * z), px.y / (uSize.y * .9) * z - uT * (1.5 + float(i) * .4)); float d = h1(vec2(floor(r.x), float(i) * 7.)); float y = fract(r.y * (.7 + d * .5) + d * 13.); ra += smoothstep(.0, .5, 1. - abs(fract(r.x) - .5) * 3.4) * smoothstep(.955, .985, y) * smoothstep(1., .985, y) * step(.62, d) / z; } col += ra * uRain * mix(.17, .08, uDark); }
  o = vec4(col + (h1(px + .37) - .5) / 220., 1.);
}`;
const make = (gl: WebGL2RenderingContext) => {
  const sh = (t: number, src: string) => { const k = gl.createShader(t)!; gl.shaderSource(k, src); gl.compileShader(k); return k; }; const pr = gl.createProgram()!; gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.bindAttribLocation(pr, 0, "p"); return pr;
};
const REST = 13; // seconds of wind before the picture comes to rest

/** `horizon`: where the tree line sits, as a share of the stage's height from the top. `focus`: which part of the picture is kept when it is cropped (-.5 left, .5 right). */
export function FieldStage({ light, horizon = .56, focus = 0, className }: { light: Light; horizon?: number; focus?: number; className?: string }) {
  const cv = useRef<HTMLCanvasElement>(null); const now = useRef({ light, horizon, focus }); const kick = useRef<() => void>(() => {}); const still = useStill(), upright = useUpright();
  useEffect(() => { now.current = { light, horizon, focus }; kick.current(); }, [light, horizon, focus]);
  useEffect(() => {
    const c = cv.current; if (!c) return; const set = upright ? "tall" : "wide"; const G = GEN[set]; const dir = `/grain/field/${set}/`; let gl: WebGL2RenderingContext | null = null, dead = false, raf = 0, last = 0, calm = 0, on = true, t = 40, born = 0, amp = 0; const tex = new Map<string, WebGLTexture>(); const wanted = new Set<string>(); let U: Record<string, WebGLUniformLocation | null> = {};
    const load = async (n: string) => {
      if (wanted.has(n) || !gl) return; wanted.add(n); try { const b = await decode(dir + n + (n === "map" ? ".webp" : ".avif"), { premultiplyAlpha: "none", colorSpaceConversion: "none" }); if (dead || !gl) { b.close(); return; } const x = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b); b.close(); gl.generateMipmap(gl.TEXTURE_2D);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v); tex.set(n, x); wake(); } catch { wanted.delete(n); }
    };
    const size = () => { const r = c.getBoundingClientRect(); const k = Math.min(devicePixelRatio || 1, 1.5, G.w / Math.max(1, r.width)); const w = Math.max(2, Math.round(r.width * k)), h = Math.max(2, Math.round(r.height * k)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } };
    const draw = () => {
      if (!gl) return false; const { light: l, horizon: hz, focus: fx } = now.current; const w = weights(l); const pick = w.map((v, i) => [v, i] as const).filter((v) => v[0] > 0); const names = l.power > .01 ? pick.map((v) => `s${v[1]}`) : []; void load("amb"); void load("map"); void load("refl"); names.forEach((n) => void load(n));
      const have = (n?: string) => (n ? tex.get(n) : undefined); if (!have("amb") || !have("map") || !have("refl") || !names.every((n) => tex.has(n))) return false; if (!born) born = performance.now();
      const W = c.width, H = c.height, sc = Math.max(W / G.w, H * (1 - hz) / (G.h * (1 - G.horizon))), S = G.scale as Record<string, number>; gl.viewport(0, 0, W, H);
      [have("amb"), have("refl"), have(names[0]) ?? have("amb"), have(names[1]) ?? have("amb"), have("map")].forEach((x, i) => { gl!.activeTexture(gl!.TEXTURE0 + i); gl!.bindTexture(gl!.TEXTURE_2D, x!); });
      const spare = Math.max(0, .5 - W / (G.w * sc) / 2); gl.uniform4f(U.uView!, 1 / (G.w * sc), hz * H, G.horizon, Math.max(-spare, Math.min(spare, fx))); gl.uniform1f(U.uKa!, G.w / G.h); gl.uniform1f(U.uH!, G.horizon); gl.uniform2f(U.uSize!, W, H); gl.uniform3f(U.uK!, S.amb!, S.refl!, 0); gl.uniform2f(U.uW!, names[0] ? pick[0]![0] * S[names[0]]! : 0, names[1] ? pick[1]![0] * S[names[1]]! : 0);
      gl.uniform3f(U.uTop!, ...l.top); gl.uniform3f(U.uMid!, ...l.mid); gl.uniform3f(U.uLow!, ...l.low); gl.uniform3f(U.uSun!, l.sun[0] * l.power, l.sun[1] ** 2.2 * l.power, l.sun[2] ** 2.2 * l.power); gl.uniform2f(U.uGlow!, Math.max(-.62, Math.min(.62, l.azimuth / 78)), l.glow);
      gl.uniform1f(U.uT!, t); gl.uniform1f(U.uWind!, amp * Math.min(1.5, .35 + l.wind / 18)); gl.uniform1f(U.uRain!, still ? 0 : l.rain); gl.uniform1f(U.uCloud!, l.cloud); gl.uniform1f(U.uDark!, l.dark ? 1 : 0); const k = Math.min(1, (performance.now() - born) / 1100); gl.uniform1f(U.uIn!, still ? 1 : 1 - (1 - k) ** 3); gl.drawArrays(gl.TRIANGLES, 0, 3); c.dataset.ready = ""; return true;
    };
    const tick = (at: number) => { raf = 0; if (dead || !on) return; const d = Math.min(.05, (at - last) / 1000); if (at - last < 30 && last) { raf = requestAnimationFrame(tick); return; } last = at; const wet = now.current.light.rain > .02; calm -= d; amp += ((calm > 2.6 ? 1 : 0) - amp) * Math.min(1, d * 1.5); t += d * (.35 + amp * .65); const ok = draw(); if (!still && (calm > 0 || (ok && wet) || (born && at - born < 1300))) raf = requestAnimationFrame(tick); };
    const wake = (secs = 0) => { calm = Math.max(calm, still ? 0 : secs); if (!raf && !dead && on) { last = 0; raf = requestAnimationFrame(tick); } }; kick.current = () => wake();
    const ro = new ResizeObserver(() => { size(); wake(); }); const io = new IntersectionObserver(([e]) => { on = !!e?.isIntersecting && !document.hidden; if (on) wake(3); }); const vis = () => { on = !document.hidden; if (on) wake(REST); }; const touch = () => wake(REST * .6);
    void quietContext(c, { alpha: false, antialias: false, depth: false, powerPreference: "low-power" }).then((g) => { if (dead || !g) return; gl = g; const pr = make(g); g.useProgram(pr); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0); U = Object.fromEntries(["uAmb", "uRefl", "uA", "uB", "uMap", "uK", "uTop", "uMid", "uLow", "uSun", "uView", "uW", "uSize", "uGlow", "uT", "uWind", "uRain", "uCloud", "uDark", "uH", "uIn", "uKa"].map((n) => [n, g.getUniformLocation(pr, n)])); ["uAmb", "uRefl", "uA", "uB", "uMap"].forEach((n, i) => g.uniform1i(U[n]!, i)); size(); ro.observe(c); io.observe(c); wake(REST); });
    const lost = (e: Event) => { e.preventDefault(); gl = null; delete c.dataset.ready; }; c.addEventListener("webglcontextlost", lost); document.addEventListener("visibilitychange", vis); c.parentElement?.addEventListener("pointerdown", touch);
    return () => { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener("visibilitychange", vis); c.removeEventListener("webglcontextlost", lost); c.parentElement?.removeEventListener("pointerdown", touch); tex.forEach((x) => gl?.deleteTexture(x)); };
  }, [upright, still]);
  return <div className={`${s.field} ${className ?? ""}`} style={{ background: `linear-gradient(${css(light.top)}, ${css(light.mid)} ${horizon * 72}%, ${css(light.low)} ${horizon * 100}%, ${css(light.mid)})` }} aria-hidden="true"><canvas ref={cv} key={upright ? "t" : "w"} /></div>;
}
