/**
 * Post chain: thin-lens depth of field (half-resolution gather with near/far separation, after
 * Gustafsson's single-pass scatter-as-gather), lens droplets (T1) and the final grade in linear light.
 */
import { HASH, LUMA, VIEWZ } from "./common";

/** full → half resolution: Karis-weighted colour + signed CoC radius (half-res px) in alpha */
export const DOF_PREFILTER_FRAG = /* glsl */ `
precision highp float;
${VIEWZ}
${LUMA}
uniform sampler2D tColor, tDepth;
uniform vec2 uTexel;          // full-res texel
uniform float uCocK, uFocus, uMaxCoc, uNearC, uFarC;
in vec2 vUv;
float coc(vec2 uv){
  float z = viewZFromDepth(texture(tDepth, uv).r, uNearC, uFarC);
  return clamp(uCocK * (1.0 - uFocus / z), -uMaxCoc, uMaxCoc);
}
void main(){
  vec2 o = uTexel * 0.5;
  vec2 p0 = vUv + vec2(-o.x, -o.y), p1 = vUv + vec2(o.x, -o.y), p2 = vUv + vec2(-o.x, o.y), p3 = vUv + vec2(o.x, o.y);
  vec3 c0 = texture(tColor, p0).rgb, c1 = texture(tColor, p1).rgb, c2 = texture(tColor, p2).rgb, c3 = texture(tColor, p3).rgb;
  float w0 = 1.0 / (1.0 + luma(c0)), w1 = 1.0 / (1.0 + luma(c1)), w2 = 1.0 / (1.0 + luma(c2)), w3 = 1.0 / (1.0 + luma(c3));
  vec3 c = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / (w0 + w1 + w2 + w3);
  float k0 = coc(p0), k1 = coc(p1), k2 = coc(p2), k3 = coc(p3);
  float kmin = min(min(k0, k1), min(k2, k3));
  float kabs = min(min(abs(k0), abs(k1)), min(abs(k2), abs(k3)));
  gl_FragColor = vec4(c, kmin < -0.5 ? kmin : kabs);
}
`;

export const DOF_GATHER_FRAG = /* glsl */ `
precision highp float;
${HASH}
uniform sampler2D tHalf;
uniform vec2 uTexel;          // half-res texel
uniform float uRadius;        // kernel radius, half-res px
uniform int uSamples;
in vec2 vUv;
void main(){
  vec4 c0 = texture(tHalf, vUv);
  float coc0 = c0.a, size0 = abs(coc0);
  vec3 acc = c0.rgb; float wsum = 1.0, nearW = 0.0;
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  float N = float(uSamples);
  for (int i = 0; i < 64; i++) {
    if (i >= uSamples) break;
    float fi = float(i) + 0.5;
    float r = sqrt(fi / N) * uRadius;
    float th = fi * 2.39996323 + rot;
    vec4 s = textureLod(tHalf, vUv + vec2(cos(th), sin(th)) * r * uTexel, 0.0);
    float sz = abs(s.a);
    if (s.a > coc0) sz = min(sz, size0 * 2.0);        // farther than the centre: cannot spill over it
    float spacing = max(uRadius / sqrt(N), 1.0);
    float m = smoothstep(r - spacing, r + spacing * 0.5, sz);
    acc += s.rgb * m; wsum += m;
    if (s.a < -0.75) nearW += m;
  }
  float nearA = clamp(nearW / N * 3.0, 0.0, 1.0);
  gl_FragColor = vec4(acc / wsum, nearA); // alpha: how much blurred near field covers this pixel
}
`;

/** Lens clear-field ping-pong: decays back to beaded glass, stamped by wipes and sliding drops. */
export const CLEAR_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tPrev;
uniform float uDecay, uAspect;
uniform vec4 uSegA[48];
uniform float uSegR[48];
uniform int uSegN;
in vec2 vUv;
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-12), 0.0, 1.0); return length(pa - ba * h); }
void main(){
  float c = texture(tPrev, vUv).r * uDecay;
  vec2 p = vec2(vUv.x * uAspect, 1.0 - vUv.y);
  for (int i = 0; i < 48; i++) {
    if (i >= uSegN) break;
    float d = sdSeg(p, uSegA[i].xy, uSegA[i].zw);
    c = max(c, 1.0 - smoothstep(uSegR[i] * 0.6, uSegR[i], d));
  }
  gl_FragColor = vec4(c, 0.0, 0.0, 1.0);
}
`;

/** Lens droplet heights (MAX-blended instanced quads): spherical caps, sliding drops elongate upwards. */
export const DROP_VERT = /* glsl */ `
precision highp float;
in vec2 corner;
in vec4 aDrop;  // x, y (frame heights, y down), r, elongation
uniform float uAspect;
out vec2 vQ;
flat out float vR;
flat out float vS;
void main(){
  float r = aDrop.z, s = aDrop.w;
  vec2 q = corner * vec2(1.05, corner.y < 0.0 ? 1.05 * (1.0 + s) : 1.05);
  vec2 p = aDrop.xy + q * r;
  vQ = q; vR = r; vS = s;
  gl_Position = vec4(p.x / uAspect * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;
export const DROP_FRAG = /* glsl */ `
precision highp float;
in vec2 vQ;
flat in float vR;
flat in float vS;
void main(){
  vec2 q = vQ;
  if (q.y < 0.0) q.y /= 1.0 + vS;      // tail above a sliding drop
  float d2 = dot(q, q);
  if (d2 >= 1.0) discard;
  float h = vR * sqrt(1.0 - d2) * 0.62; // flattened cap (contact angle < 90°)
  gl_FragColor = vec4(h, 0.0, 0.0, 1.0);
}
`;

export const FINAL_FRAG = /* glsl */ `
precision highp float;
${HASH}
${LUMA}
${VIEWZ}
uniform sampler2D tScene, tDepth, tDof, tRain, tDrops, tClear, tHalf;
uniform vec2 uRes, uHalfTexel, uDropTexel;
uniform float uDofOn, uCocK, uFocus, uMaxCocFull, uNearC, uFarC;
uniform float uLens, uMicro, uAspect, uFrame;
uniform vec3 uGain;          // exposure × white balance (linear)
uniform float uSat, uContrast, uShoulder, uFlash;
uniform vec3 uSkyAvg;
uniform int uDebug;
uniform vec4 uLead;          // lead drop: centre (uv, y up), radius (frame heights), opacity
uniform vec2 uLeadVel;       // its screen velocity during one exposure (uv), for motion blur
uniform float uLeadSoft;     // defocus of the drop (0 = in focus)
in vec2 vUv;

vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

// tiny static beads of water on the glass (lens space: x in frame heights, y up)
float micro(vec2 p){
  float cell = 0.0058;
  vec2 g = floor(p / cell), f = p / cell - g;
  vec2 h = hash22(g + 3.1);
  float clear = texture(tClear, vec2(p.x / uAspect, p.y)).r;
  if (h.x > uMicro * (1.0 - clear) * 0.75) return 0.0;
  float r = (0.1 + 0.26 * h.y);
  vec2 c = 0.5 + (hash22(g + 11.7) - 0.5) * (1.0 - 2.0 * r);
  float d2 = dot(f - c, f - c) / (r * r);
  return d2 < 1.0 ? r * cell * sqrt(1.0 - d2) * 0.6 : 0.0;
}
float height(vec2 uv){
  vec2 e = uDropTexel * 1.5;
  float h = 0.4 * texture(tDrops, uv).r + 0.15 * (texture(tDrops, uv + vec2(e.x, 0.0)).r + texture(tDrops, uv - vec2(e.x, 0.0)).r + texture(tDrops, uv + vec2(0.0, e.y)).r + texture(tDrops, uv - vec2(0.0, e.y)).r);
  if (uMicro > 0.0) h = max(h, micro(vec2(uv.x * uAspect, uv.y)));
  return h;
}
vec3 blurredScene(vec2 uv){
  vec3 s = vec3(0.0);
  for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; s += texture(tHalf, uv + vec2(cos(a), sin(a)) * uHalfTexel * 6.0).rgb; }
  return s / 8.0;
}

float leadH(vec2 uv){
  vec2 p = (uv - uLead.xy) * vec2(uAspect, 1.0);
  vec2 v = uLeadVel * vec2(uAspect, 1.0);
  float vl = length(v);
  float r = uLead.z * (1.0 + uLeadSoft * 0.55);
  if (vl > 1e-5) {
    vec2 dv = v / vl;
    float trail = min(0.24 * vl, 0.52 * r);
    p -= dv * clamp(dot(p, dv), -trail, trail);
  }
  // Natural fast-falling raindrop teardrop: slender wake tapering upward, weighted meniscus base
  float fallFactor = clamp(vl * 24.0, 0.0, 0.52);
  float ny = clamp(p.y / max(r, 1e-4), -1.0, 1.0);
  float taper = ny > 0.0 ? mix(1.0, 0.48, ny * fallFactor) : mix(1.0, 1.06, -ny * fallFactor * 0.5);
  p.x /= taper;
  p.y /= (1.0 + fallFactor * 0.42);
  float d2 = dot(p, p) / (r * r);
  return d2 < 1.0 ? r * sqrt(1.0 - d2) * 0.80 : 0.0;
}

void main(){
  vec3 c = texture(tScene, vUv).rgb;
  // ---- depth of field
  if (uDofOn > 0.5) {
    float z = viewZFromDepth(texture(tDepth, vUv).r, uNearC, uFarC);
    float coc = clamp(uCocK * (1.0 - uFocus / z), -uMaxCocFull, uMaxCocFull);
    vec4 b = vec4(0.0);
    b += texture(tDof, vUv + uHalfTexel * vec2(-0.5, -0.5));
    b += texture(tDof, vUv + uHalfTexel * vec2(0.5, -0.5));
    b += texture(tDof, vUv + uHalfTexel * vec2(-0.5, 0.5));
    b += texture(tDof, vUv + uHalfTexel * vec2(0.5, 0.5));
    b *= 0.25;
    float ac = abs(coc);
    // small CoC: a full-resolution 12-tap disc keeps the photo texture (half-res would soften it)
    if (ac > 0.3) {
      vec3 s = c; float rot = ign(gl_FragCoord.xy) * 6.2831853;
      for (int i = 0; i < 12; i++) {
        float fi = float(i) + 0.5;
        float rr = sqrt(fi / 12.0) * min(ac, 3.5);
        float th = fi * 2.39996323 + rot;
        s += texture(tScene, vUv + vec2(cos(th), sin(th)) * rr / uRes).rgb;
      }
      c = mix(c, s / 13.0, smoothstep(0.3, 0.9, ac));
    }
    // large CoC from the half-res gather; gate near-field spill so in-focus pixels stay 100% 4K crisp
    float nearBleed = smoothstep(0.22, 0.88, b.a) * smoothstep(0.35, 1.4, ac + b.a * 1.2);
    c = mix(c, b.rgb, max(smoothstep(2.6, 3.6, ac), nearBleed * 0.85));
  }
  // ---- 4K optical micro-contrast on sharp, in-focus surfaces (crisp leaf edges & water glints, zero haloing)
  if (uDebug == 0) {
    float zc = viewZFromDepth(texture(tDepth, vUv).r, uNearC, uFarC);
    float acc = uDofOn > 0.5 ? abs(uCocK * (1.0 - uFocus / zc)) : 0.0;
    float sharpW = (1.0 - smoothstep(0.45, 1.8, acc)) * 0.28;
    if (sharpW > 0.005) {
      vec2 tx = 1.0 / uRes;
      vec3 nb = (texture(tScene, vUv + vec2(tx.x, 0.0)).rgb + texture(tScene, vUv - vec2(tx.x, 0.0)).rgb
               + texture(tScene, vUv + vec2(0.0, tx.y)).rgb + texture(tScene, vUv - vec2(0.0, tx.y)).rgb) * 0.25;
      float detail = clamp(luma(c - nb), -0.10, 0.10);
      c = max(c + detail * sharpW, 0.0);
    }
  }
  // ---- rain (premultiplied, already occluded)
  vec4 r = texture(tRain, vUv);
  c = c * (1.0 - r.a) + r.rgb;

  // ---- lens droplets: refractive lenses showing an inverted, defocused view of the scene
  if (uLens > 0.001) {
    float h = height(vUv);
    if (h > 0.0) {
      vec2 e = uDropTexel;
      float hx = height(vUv + vec2(e.x, 0.0)) - height(vUv - vec2(e.x, 0.0));
      float hy = height(vUv + vec2(0.0, e.y)) - height(vUv - vec2(0.0, e.y));
      vec2 grad = vec2(hx / (2.0 * e.x * uAspect), hy / (2.0 * e.y)); // slope (height per frame height)
      vec3 n = normalize(vec3(-grad, 1.0));
      float cover = smoothstep(0.0, 0.0016, h);
      vec2 ruv = vUv - n.xy * vec2(1.0 / uAspect, 1.0) * 0.085;       // inverted, minified image
      vec3 refr = blurredScene(clamp(ruv, vec2(0.002), vec2(0.998))) * 0.9;
      float rim = smoothstep(0.55, 0.97, length(n.xy));
      refr *= 1.0 - 0.3 * rim;                                        // total internal reflection ring
      vec3 Ldir = normalize(vec3(-0.35, 0.7, 1.0));
      float spec = pow(max(dot(n, normalize(Ldir + vec3(0.0, 0.0, 1.0))), 0.0), 160.0);
      refr += uSkyAvg * spec * 0.25;
      c = mix(c, refr, cover * 0.92 * clamp(uLens * 1.5, 0.0, 1.0));
    }
  }

  // ---- the lead drop (ch02 / drop-follow): a water sphere-cap acting as a lens — inverted, minified
  //      view of the scene behind, thin dark rim, small sky highlight; motion-blurred along its path
  if (uLead.w > 0.001) {
    vec2 e = vec2(1.0 / uRes.y);
    float h0 = leadH(vUv);
    if (h0 > 0.0) {
      float hx = leadH(vUv + vec2(e.x, 0.0)) - leadH(vUv - vec2(e.x, 0.0));
      float hy = leadH(vUv + vec2(0.0, e.y)) - leadH(vUv - vec2(0.0, e.y));
      vec3 n = normalize(vec3(-hx / (2.0 * e.x * uAspect), -hy / (2.0 * e.y), 1.0));
      vec2 refrUv = clamp(vUv - n.xy * vec2(1.0 / uAspect, 1.0) * uLead.z * 3.6, vec2(0.002), vec2(0.998));
      vec3 crispRefr = texture(tScene, refrUv).rgb;
      vec3 softRefr = blurredScene(refrUv);
      vec3 refr = mix(crispRefr, softRefr, clamp(uLeadSoft * 1.1, 0.0, 0.22));
      float edge = smoothstep(0.62, 0.97, length(n.xy));
      // True optical water refraction: dark thin meniscus edge + focused lower caustic + razor pinpoint sky glint
      refr *= 1.0 - 0.18 * edge;
      float caustic = pow(max(dot(n, normalize(vec3(0.06, -0.78, 0.62))), 0.0), 10.0) * 0.34;
      refr += mix(uSkyAvg, vec3(0.94, 0.97, 1.0), 0.6) * caustic;
      float spec = pow(max(dot(n, normalize(vec3(-0.34, 0.72, 1.0))), 0.0), 210.0);
      refr += mix(uSkyAvg, vec3(0.98, 0.99, 1.0), 0.85) * spec * 1.15;
      float cover = smoothstep(0.0, uLead.z * (0.045 + uLeadSoft), h0);
      c = mix(c, refr, cover * uLead.w);
    }
  }

  // ---- grade (linear): exposure + white balance, saturation, log contrast around mid grey
  c *= uGain;
  float y = luma(c);
  c = max(mix(vec3(y), c, uSat), 0.0);
  c = 0.18 * pow(max(c, 1e-6) / 0.18, vec3(1.0 + uContrast));
  // highlight shoulder only while something exceeds the photo's range (lightning, sun glints)
  vec3 sh = 0.85 + (c - 0.85) / (1.0 + max(c - 0.85, 0.0) / 0.35);
  c = mix(c, min(c, sh), uShoulder);
  if (uDebug == 4) c = vec3(texture(tDrops, vUv).r * 300.0);
  if (uDebug == 5) c = vec3(texture(tRain, vUv).a * 4.0);
  vec3 o = srgb(clamp(c, 0.0, 1.0));
  o += (hash12(gl_FragCoord.xy + uFrame * 17.0) + hash12(gl_FragCoord.yx + uFrame * 7.0) - 1.0) / 255.0; // TPDF dither
  gl_FragColor = vec4(o, 1.0);
}
`;

/** T4 height field: discrete wave equation on a ping-pong RG target (r = now, g = previous). */
export const RIPPLE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tPrev;
uniform vec2 uTexel;
uniform float uDamp, uAspect;
uniform vec4 uImp[8];        // centre (uv, y up), radius (frame heights), strength
uniform int uImpN;
in vec2 vUv;
void main(){
  vec4 s = texture(tPrev, vUv);
  float nb = texture(tPrev, vUv + vec2(uTexel.x, 0.0)).r + texture(tPrev, vUv - vec2(uTexel.x, 0.0)).r
           + texture(tPrev, vUv + vec2(0.0, uTexel.y)).r + texture(tPrev, vUv - vec2(0.0, uTexel.y)).r;
  float h = (nb * 0.5 - s.g) * uDamp;
  for (int i = 0; i < 8; i++) {
    if (i >= uImpN) break;
    vec2 d = (vUv - uImp[i].xy) * vec2(uAspect, 1.0);
    h += uImp[i].w * exp(-dot(d, d) / (uImp[i].z * uImp[i].z));
  }
  gl_FragColor = vec4(h, s.r, 0.0, 1.0);
}
`;

/**
 * Chapter transitions on the two finished frames (A = outgoing, B = incoming):
 *  1 drop-follow: A tilts down with vertical motion blur; a short dissolve at the cut onto B (the CG
 *    drop in A and the real drop in B are matched in position and size by the caller)
 *  2 ripple: the height field refracts both frames; B is revealed inside the expanding ring
 *  3 lens wipe (fallback): rain runs down the lens and each wet track reveals B
 */
export const TRANSITION_FRAG = /* glsl */ `
precision highp float;
${HASH}
uniform sampler2D tA, tB, tRipple;
uniform int uKind;
uniform float uT, uBlur, uAspect;
uniform vec2 uCenter, uRippleTexel;
in vec2 vUv;
vec3 dirBlur(sampler2D t, vec2 uv, vec2 dir){
  float d = length(dir);
  if (d <= 1e-5) return texture(t, uv).rgb;
  vec3 s = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    float k = float(i) / 8.0 - 0.5;
    s += texture(t, clamp(uv + dir * k, vec2(0.001), vec2(0.999))).rgb;
  }
  return s / 9.0;
}
void main(){
  vec2 uv = vUv;
  vec3 o;
  if (uKind == 1) {
    // Smooth sky-to-leaf pan-down follow without uncomfortable extreme zoom (0.90x gentle follow -> 1.0x macro leaf)
    float dive = smoothstep(0.0, 0.55, uT);
    float settle = 1.0 - smoothstep(0.38, 0.82, uT);
    vec2 followPivot = vec2(uCenter.x, mix(0.58, uCenter.y, dive));
    vec2 zoomUvA = clamp(followPivot + (uv - followPivot) * mix(1.0, 0.90, dive), vec2(0.002), vec2(0.998));
    vec2 zoomUvB = clamp(uCenter + (uv - uCenter) * mix(0.96, 1.0, smoothstep(0.24, 1.0, uT)), vec2(0.002), vec2(0.998));
    vec2 flow = (uv - uCenter) * (uBlur * 0.3) + vec2(0.0, -uBlur * 0.85);
    vec3 a = dirBlur(tA, zoomUvA, flow);
    vec3 b = dirBlur(tB, zoomUvB, flow * settle);
    o = mix(a, b, smoothstep(0.16, 0.54, uT));
  } else if (uKind == 2) {
    // Leaf-tip release -> flooded paddy water splash: zoom IN strictly <= 1.0 (zero border clamp streaks)
    float fall = 1.0 - smoothstep(0.42, 0.92, uT);
    vec2 downFlow = vec2(0.0, -uBlur * 1.15 * fall);
    float hx = texture(tRipple, uv + vec2(uRippleTexel.x, 0.0)).r - texture(tRipple, uv - vec2(uRippleTexel.x, 0.0)).r;
    float hy = texture(tRipple, uv + vec2(0.0, uRippleTexel.y)).r - texture(tRipple, uv - vec2(0.0, uRippleTexel.y)).r;
    vec2 off = vec2(hx, hy) * 0.015;
    float d = length((uv - uCenter) * vec2(uAspect, 1.0));
    float R = smoothstep(0.18, 1.0, uT) * (1.25 + 0.45 * uAspect);
    float inside = mix(smoothstep(0.28, 0.68, uT), 1.0 - smoothstep(R - 0.18, R + 0.04, d), 0.6);
    vec2 cA = vec2(uCenter.x, 0.28);
    vec2 cB = vec2(0.5, 0.36);
    vec2 panA = clamp(cA + (uv - cA) * mix(1.0, 0.82, uT) + off, vec2(0.002), vec2(0.998));
    vec2 panB = clamp(cB + (uv - cB) * mix(0.86, 1.0, smoothstep(0.32, 1.0, uT)) + off * (1.0 - uT * 0.6), vec2(0.002), vec2(0.998));
    vec3 a = dirBlur(tA, panA, downFlow);
    vec3 b = dirBlur(tB, panB, downFlow * 0.55);
    o = mix(a, b, clamp(inside, 0.0, 1.0));
  } else if (uKind == 3) {
    float cols = 46.0;
    float cx = floor(uv.x * cols);
    float start = hash11(cx * 1.7) * 0.45;
    float front = (uT - start) / max(0.55, 1e-3) * 1.25;          // 0..1+ top → bottom
    float wet = smoothstep(0.0, 0.08, front - (1.0 - uv.y));
    float wob = sin(uv.y * 40.0 + cx) * 0.003 * wet * (1.0 - wet);
    float spread = smoothstep(0.35, 1.0, uT);                       // tracks merge into a clear lens
    float m = max(wet * smoothstep(0.5, 0.0, abs(fract(uv.x * cols) - 0.5) - 0.15 * (1.0 + 4.0 * spread)), spread);
    o = mix(texture(tA, uv + vec2(wob, 0.0)).rgb, texture(tB, uv + vec2(wob, 0.0)).rgb, clamp(m, 0.0, 1.0));
  } else {
    o = mix(texture(tA, uv).rgb, texture(tB, uv).rgb, uT);
  }
  gl_FragColor = vec4(o, 1.0);
}
`;
