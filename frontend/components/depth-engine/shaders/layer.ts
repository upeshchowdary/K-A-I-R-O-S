/**
 * Photo layer (bg / fg). The vertex shader unprojects the metric depth with the photo's pinhole
 * (pos = rayDir(uv) · z, camera at the origin, sky on the far sphere) so the depth buffer gives real
 * occlusion. The fragment shader works in linear light: sky plates (calm↔storm with drift), storm land
 * grade, wet surfaces (M2), golden low-sun relight, lightning relight (M3), rain haze and curtains,
 * crop wind (M4) and water ripples (T4). fg layers can sway (ch02 blade) and part (ch03 dolly).
 */
import { HASH, LUMA } from "./common";

export const LAYER_VERT = /* glsl */ `
precision highp float;
precision highp usampler2D;
uniform usampler2D uDepth;
uniform sampler2D uMasks;
uniform ivec2 uDepthSize;
uniform float uNear, uLogRatio, uSkyDist;
uniform vec2 uTan;      // tan(fovX/2), tan(fovY/2)
uniform vec2 uGridStep; // one mesh cell in uv
uniform int uMode;      // 0 bg, 1 fg solid, 2 fg fringe
uniform float uSway;    // fg breeze sway amplitude (m at the tip)
uniform float uSwayTime;
uniform float uPart;    // fg pushed outward as the camera moves through it (m)
uniform float uRiceWind;
uniform float uVeil;
out vec2 vUv;
out vec3 vPos;
out float vEdge;

float hash21_v(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise2_v(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21_v(i), hash21_v(i + vec2(1.0, 0.0)), u.x),
             mix(hash21_v(i + vec2(0.0, 1.0)), hash21_v(i + vec2(1.0, 1.0)), u.x), u.y);
}

float logDepthTexel(ivec2 p){
  p = clamp(p, ivec2(0), uDepthSize - 1);
  uint v = texelFetch(uDepth, p, 0).r;
  return v >= 65535u ? log(uSkyDist) : log(uNear) + float(v) / 65535.0 * uLogRatio;
}
// bilinear in log-depth; uvTL has its origin at the top-left (PNG row order)
float logDepth(vec2 uvTL){
  vec2 p = uvTL * vec2(uDepthSize) - 0.5;
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p);
  float a = logDepthTexel(i), b = logDepthTexel(i + ivec2(1, 0)), c = logDepthTexel(i + ivec2(0, 1)), d = logDepthTexel(i + ivec2(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main(){
  vUv = uv;
  vec2 uvTL = vec2(uv.x, 1.0 - uv.y);
  float ld = logDepth(uvTL);
  vEdge = 0.0;
  if (uMode > 0) {
    float l0 = logDepth(uvTL + vec2(uGridStep.x, 0.0)), l1 = logDepth(uvTL - vec2(uGridStep.x, 0.0));
    float l2 = logDepth(uvTL + vec2(0.0, uGridStep.y)), l3 = logDepth(uvTL - vec2(0.0, uGridStep.y));
    vEdge = max(max(l0, l1), max(max(l2, l3), ld)) - min(min(l0, l1), min(min(l2, l3), ld));
  }
  float z = exp(ld);
  vec3 dir = vec3((uvTL.x * 2.0 - 1.0) * uTan.x, (1.0 - uvTL.y * 2.0) * uTan.y, -1.0);
  vPos = dir * z;
  if (uMode > 0) {
    // a blade is anchored low in frame and bends more towards its tip; two incommensurate gust
    // frequencies so the motion never loops visibly
    float tip = pow(clamp(1.0 - uvTL.y, 0.0, 1.0), 2.0);
    float sw = 0.6 * sin(uSwayTime * 1.7 + uvTL.y * 3.0) + 0.4 * sin(uSwayTime * 2.93 + 1.3);
    vPos.x += uSway * tip * sw;
    vPos.x += sign(vPos.x) * uPart * (0.4 + 0.6 * abs(uvTL.x * 2.0 - 1.0));
  } else if (uRiceWind > 0.0) {
    // Honami: travelling wind gusts + raindrop pitter-patter on paddy terraces, pinned at viewport edges
    float fol = textureLod(uMasks, uv, 0.0).g;
    float edgePin = smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x)
                  * smoothstep(0.0, 0.04, uv.y) * smoothstep(1.0, 0.96, uv.y);
    // Taper close-macro vertex displacement & keep stalk roots anchored cleanly near water/ground
    float minSafe = smoothstep(0.55, 2.4, z);
    float nearField = (1.0 - smoothstep(10.0, 42.0, z)) * mix(0.28, 1.0, minSafe);
    float rootAnchor = z < 6.0 ? smoothstep(0.92, 0.24, uvTL.y) : 1.0;
    if (fol > 0.08 && nearField > 0.01 && edgePin > 0.001) {
      vec2 windP = vec2(vPos.x, vPos.z) * 0.22 - vec2(0.85, 0.35) * uSwayTime * 1.15;
      float g0 = vnoise2_v(windP);
      float g1 = vnoise2_v(windP * 2.1 + 5.7);
      // Coherent wave + natural organic lean (avoid vertical stripe wobble along tall close blades)
      float surge = pow(clamp(0.58 * g0 + 0.42 * g1, 0.0, 1.0), 1.55);
      float stalkOsc = 0.65 * sin(uSwayTime * 2.4 + vPos.x * 0.75 + vPos.z * 0.45)
                     + 0.35 * sin(uSwayTime * 3.9 + vPos.x * 1.45);
      float rainTap = sin(uSwayTime * 11.0 + vPos.x * 5.2 + vPos.z * 3.8) * 0.14 * clamp(uVeil, 0.0, 1.0);
      float disp = (surge * 0.095 + stalkOsc * 0.036 + rainTap * 0.025) * fol * nearField * rootAnchor * edgePin * uRiceWind;
      vPos.x += disp;
      vPos.y -= abs(disp) * 0.24;
    }
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vPos, 1.0);
}
`;

export const LAYER_FRAG = /* glsl */ `
precision highp float;
${HASH}
${LUMA}
uniform sampler2D uColor, uNormals, uMasks, uSkyCalm, uSkyStorm;
uniform int uMode;
uniform int uDebug;              // lab only: 1 masks, 2 normals, 3 wetness
uniform float uHasCalm, uHasStorm, uStormSky, uTime;
uniform float uEconomy;          // 0 full; 1 one sky sample, no denoise; 2 also no per-drop wet spots (slow GPUs only)
uniform vec4 uCalmXf, uStormXf; // plate uv = uv * xf.xy + xf.zw (cover fit, top anchored)
uniform vec2 uWind;             // cloud drift direction in uv/s (already tiny)
uniform vec2 uStormTexel;       // 1 / storm plate size
uniform float uStormLand, uGolden, uWet, uHaze, uFlash, uEdgeKill, uCloudShadow, uVeil, uRainTime, uHorizonV;
uniform float uNear, uLogRatio;
uniform vec3 uLandWB, uFogColor, uFogStorm, uSkyAvg, uCamPos, uFlashColor, uFlashDir, uSunDir, uSunColor;
uniform vec2 uFlashPos;         // uv (y up) of the strike in the sky
uniform float uSwayTime, uRiceWind, uRippleAmt;
uniform sampler2D uRipple;      // water height field (screen space), ch03 and transitions
uniform vec4 uDropWarp;         // M5 on the REAL drop: centre (uv, y up), radius (image heights), scale
uniform vec2 uDropShift;        // slide of the drop along the blade (uv)
uniform float uDropHeal;        // 0..1 heals original leaf spot once drop detaches downward
uniform float uImgAspect;
uniform vec2 uRes;              // scene render-target size
in vec2 vUv;
in vec3 vPos;
in float vEdge;

// The storm plate is a compressed photo: in its dark cloud the codec blocks and sensor noise become
// blotches once graded down. A small luminance-bilateral (5 taps) smooths only the dark end and keeps
// cloud edges (large luminance steps get no weight).
vec3 denoised(sampler2D t, vec2 p){
  vec3 c0 = texture(t, p).rgb;
  float l0 = luma(c0);
  float k = 1.0 - smoothstep(0.04, 0.22, l0);
  if (k <= 0.0 || uEconomy > 0.5) return c0;
  vec3 acc = c0; float ws = 1.0;
  vec2 o = uStormTexel * 1.6;
  vec2 offs[4] = vec2[4](vec2(o.x, 0.0), vec2(-o.x, 0.0), vec2(0.0, o.y), vec2(0.0, -o.y));
  for (int i = 0; i < 4; i++) {
    vec3 s = texture(t, p + offs[i]).rgb;
    float d = (luma(s) - l0) / max(l0, 0.01);
    float wt = exp(-d * d * 18.0);
    acc += s * wt; ws += wt;
  }
  return mix(c0, acc / ws, k);
}

// Very subtle cloud motion: a global drift plus a low-frequency flow, sampled with the two-phase
// flow-map trick so distortion never accumulates (no visible warping).
vec3 skyPlate(sampler2D t, vec4 xf, vec2 uv, float driftScale){
  vec2 puv = uv * xf.xy + xf.zw;
  float hgt = clamp(uv.y, 0.0, 1.0);              // higher in frame = nearer clouds = faster (parallax)
  float speed = mix(0.35, 1.0, hgt) * driftScale;
  vec2 drift = uWind * uTime * speed;
  if (uEconomy > 0.5) return texture(t, clamp(puv + drift, vec2(0.003), vec2(0.997))).rgb;
  vec2 flow = (vec2(vnoise2(puv * 2.3 + 7.1), vnoise2(puv * 2.3 + 19.7)) - 0.5) * 0.0024 * speed;
  float ph0 = fract(uTime / 9.0), ph1 = fract(uTime / 9.0 + 0.5);
  float w = abs(ph0 * 2.0 - 1.0);
  vec2 uv0 = clamp(puv + drift + flow * (ph0 - 0.5), vec2(0.003), vec2(0.997));
  vec2 uv1 = clamp(puv + drift + flow * (ph1 - 0.5), vec2(0.003), vec2(0.997));
  vec3 a = denoised(t, uv0);
  vec3 b = denoised(t, uv1);
  return mix(a, b, w);
}

float fbm2(vec2 p){ return 0.5 * vnoise2(p) + 0.3 * vnoise2(p * 2.03 + 11.1) + 0.2 * vnoise2(p * 4.11 + 3.7); }

// 3D cellular spots (first drop marks ~2.5 cm) → returns distance to the nearest centre and its id
vec2 cells(vec3 p){
  vec3 i = floor(p), f = fract(p); float md = 8.0, id = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z)); vec3 o = hash33(i + g);
    vec3 r = g + o - f; float d = dot(r, r);
    if (d < md) { md = d; id = hash13(i + g + 17.0); }
  }
  return vec2(sqrt(md), id);
}

void main(){
  // M5: the photographed lead drop itself swells and slides: a local magnify + translate of the photo
  // around it (smooth falloff), so the drop stays real water — never a CG overlay or a double
  vec2 cuv = vUv;
  if (uDropWarp.w > 0.0) {
    vec2 d = (vUv - uDropWarp.xy) * vec2(uImgAspect, 1.0);
    float R = uDropWarp.z;
    float wgt = 1.0 - smoothstep(R * 0.9, R * 1.9, length(d - uDropShift * vec2(uImgAspect, 1.0) * 0.5));
    cuv = uDropWarp.xy + (vUv - uDropWarp.xy - uDropShift * wgt) / mix(1.0, uDropWarp.w, wgt);
  }
  vec4 col = texture(uColor, cuv);
  if (uDropHeal > 0.001 && uDropWarp.z > 0.0) {
    vec2 dH = (vUv - uDropWarp.xy) * vec2(uImgAspect, 1.0);
    float RH = uDropWarp.z;
    float distH = length(dH);
    if (distH < RH * 1.42) {
      float healMask = (1.0 - smoothstep(RH * 0.92, RH * 1.42, distH)) * uDropHeal;
      if (uMode > 0) {
        // Sample clean bare rice blade left of drop + vanish upper dome above the arched leaf edge
        vec2 patchUv = clamp(vec2(uDropWarp.x - 0.145 + (vUv.x - uDropWarp.x) * 0.25, vUv.y - 0.026), vec2(0.002), vec2(0.998));
        vec4 cleanPatch = texture(uColor, patchUv);
        float upperBulge = smoothstep(-RH * 0.28, RH * 0.08, dH.y);
        cleanPatch.a *= (1.0 - upperBulge);
        col = mix(col, cleanPatch, healMask);
      } else {
        // Also heal any residual blurred droplet in the bg inpaint layer from the clean bokeh directly above
        vec2 bgPatchUv = clamp(vec2(vUv.x, uDropWarp.y + RH * 1.45 + (vUv.y - uDropWarp.y) * 0.25), vec2(0.002), vec2(0.998));
        col.rgb = mix(col.rgb, texture(uColor, bgPatchUv).rgb, healMask);
      }
    }
  }
  // M4: Honami wind waves + raindrop leaf-tip flutter across near/mid paddy stalks.
  // Tip-weighted by local leaf luminance so upper blades wave freely while lower roots stay anchored.
  float gust = 0.0;
  if (uRiceWind > 0.0) {
    float fol = texture(uMasks, vUv).g;
    float zvWind = max(-vPos.z, uNear);
    float fragPin = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x);
    // Keep very-close foreground leaves (z < 3m) driven cleanly by smooth vertex sway without pixel UV serration
    float macroAtten = smoothstep(1.6, 4.2, zvWind);
    float nearW = uMode > 0 ? 1.0 : ((1.0 - smoothstep(12.0, 40.0, zvWind)) * macroAtten * fragPin);
    if (fol > 0.08 && nearW > 0.01) {
      vec2 wp = vec2(vPos.x, vPos.z) * 0.28 - vec2(0.85, 0.35) * uSwayTime * 1.35;
      float wMacro = fbm2(wp);
      float wStalk = 0.6 * vnoise2(vec2(vPos.x * 2.2 - uSwayTime * 2.1, vPos.z * 1.4)) + 0.4 * sin(uSwayTime * 3.6 + vPos.x * 2.8 + vPos.z * 1.4);
      float tipW = smoothstep(0.08, 0.55, vUv.y);
      float rainFlutter = (vnoise2(vec2(vPos.x * 7.0, vPos.z * 5.0 + uSwayTime * 7.5)) - 0.5) * 0.24 * clamp(uVeil, 0.0, 1.0);
      gust = pow(clamp(wMacro, 0.0, 1.0), 1.45) * fol * uRiceWind;
      float swayAmt = ((wMacro - 0.35) * 0.65 + wStalk * 0.34 + rainFlutter) * fol * nearW * tipW * uRiceWind;
      vec2 duv = clamp(cuv + vec2(swayAmt * 0.0028, -abs(swayAmt) * 0.0008), vec2(0.001), vec2(0.999));
      col = texture(uColor, duv);
    }
  }
  float alpha = 1.0;
  if (uMode > 0) {
    alpha = col.a;
    if (uMode == 1 && alpha < 0.5) discard;
    if (uMode == 2 && (alpha >= 0.5 || alpha < 0.004)) discard;
    // Never punch notches into solid foreground pixels; only kill stretched empty edge triangles.
    if (vEdge > uEdgeKill && alpha < 0.15) discard;
    // Alpha-weighted color reconstruction along semi-transparent fg edges prevents black void bleed.
    if (alpha < 0.99 && alpha > 0.004) {
      vec2 txl = 1.0 / vec2(textureSize(uColor, 0));
      vec4 s0 = texture(uColor, cuv + vec2(txl.x, 0.0));
      vec4 s1 = texture(uColor, cuv - vec2(txl.x, 0.0));
      vec4 s2 = texture(uColor, cuv + vec2(0.0, txl.y));
      vec4 s3 = texture(uColor, cuv - vec2(0.0, txl.y));
      vec3 accRgb = col.rgb * col.a + s0.rgb * s0.a + s1.rgb * s1.a + s2.rgb * s2.a + s3.rgb * s3.a;
      float accA = col.a + s0.a + s1.a + s2.a + s3.a;
      if (accA > 0.01) col.rgb = accRgb / accA;
    }
  }
  vec3 I = col.rgb * (1.0 + 0.14 * gust);
  vec3 n = normalize(texture(uNormals, vUv).xyz * 2.0 - 1.0);
  vec4 m = texture(uMasks, vUv);
  float sky = uMode == 0 ? m.r : 0.0;
  float foliage = m.g, water = m.b, rock = m.a;
  float ground = clamp(1.0 - sky - foliage - water - rock, 0.0, 1.0);
  vec3 V = normalize(uCamPos - vPos);
  float dist = length(vPos - uCamPos);
  float land = 1.0 - sky;
  float zv = max(-vPos.z, uNear);
  float dn = clamp(log(zv / uNear) / uLogRatio, 0.0, 1.0);        // 0 = nearest, 1 = farthest (log depth)
  float farM = uNear * exp(uLogRatio);

  // ---- sky plates + progressive volumetric cloud formation: c = I + m·(S − B)
  vec3 c = I;
  vec2 stormPuv = clamp(vUv * uStormXf.xy + uStormXf.zw, vec2(0.01), vec2(0.99));
  vec3 hStormColor = uHasStorm > 0.5 ? textureLod(uSkyStorm, vec2(stormPuv.x, clamp(1.0 - uHorizonV + 0.04, 0.05, 0.9)), 4.5).rgb : uFogStorm;
  if (sky > 0.001) {
    vec3 B = uHasCalm > 0.5 ? texture(uSkyCalm, vUv).rgb : I;
    vec3 S = uHasCalm > 0.5 ? skyPlate(uSkyCalm, vec4(1.0, 1.0, 0.0, 0.0), vUv, 0.3) : B;
    if (uHasStorm > 0.5) {
      vec3 stormTex = skyPlate(uSkyStorm, uStormXf, vUv, 1.0);
      // Progressive domain-warped FBM cloud billows soften and unify storm buildup across the sky
      vec2 cu = vec2(vUv.x * 1.4 - uTime * 0.0045, vUv.y * 1.9 + uTime * 0.0015);
      float warp = fbm2(cu * 1.7 + 3.2);
      float billow = fbm2(cu * 2.6 + vec2(warp * 0.65, -warp * 0.35));
      float cloudCover = smoothstep(0.15, 0.85, billow + uStormSky * 0.38 - (1.0 - vUv.y) * 0.18);
      vec3 cloudBase = mix(hStormColor * 0.92, stormTex * 0.78, 0.68);
      vec3 cloudLit = mix(cloudBase, stormTex * 1.05, smoothstep(0.35, 0.82, vUv.y));
      vec3 stormFinal = mix(stormTex, cloudLit, 0.45 * cloudCover);
      S = mix(S, stormFinal, smoothstep(0.0, 1.0, uStormSky));
    }
    // lightning lights the cloud base from inside, strongest around the strike
    vec2 fd = (vUv - uFlashPos) * vec2(1.6, 1.0);
    S *= 1.0 + uFlash * (0.35 + 2.2 * exp(-dot(fd, fd) / 0.05));
    // linear-space IGN micro-dither prevents 8-bit dark-cloud banding prior to tone grading
    S += (ign(gl_FragCoord.xy) - 0.5) * (1.2 / 255.0);
    // Exact alpha sky-unpremultiplication strips calm-sky spill from fine tree/ridge silhouettes
    float ms = smoothstep(0.02, 0.55, sky);
    vec3 landPure = sky > 0.01 && sky < 0.92
      ? clamp((I - B * sky * 0.85) / max(1.0 - sky * 0.85, 0.18), 0.0, 1.0)
      : I;
    c = mix(landPure, S, ms);
  }

  // ---- land under a storm sky: cool overcast balance keeping lush greens natural and rich
  vec3 L = c;
  if (uStormLand > 0.0) {
    float y = max(luma(L), 1e-5);
    L *= uLandWB * exp2(-0.42 * uStormLand);
    float yel = clamp((min(L.r, L.g) - L.b) / max(max(L.r, L.g), 1e-4) * 2.2, 0.0, 1.0);
    float ly = luma(L);
    L = mix(vec3(ly), L, 1.0 - uStormLand * (0.10 + 0.18 * yel));
    L /= 1.0 + uStormLand * 0.6 * max(y - 0.32, 0.0);
    // cloud shadows: low-frequency field moving smoothly across the terraces & forested mountains
    if (uCloudShadow > 0.0) {
      float scale = 0.22 * farM;
      vec2 gp = vec2(vPos.x, vPos.z) / scale + vec2(0.55, 0.85) * uTime * 8.0 / scale;
      float sh = smoothstep(0.42, 0.72, fbm2(gp * 1.3 + 4.0));
      L *= exp2(-0.62 * sh * uCloudShadow * smoothstep(0.06, 0.28, dn));
    }
  }

  // ---- wet surfaces (M2): drops mark the rock first, then merge; up-facing faces wet first
  float wetW = rock + 0.85 * ground + 0.3 * foliage;
  float wet = 0.0;
  if (uWet > 0.001 && wetW > 0.02) {
    float local = uWet * mix(0.55, 1.2, smoothstep(-0.1, 0.75, n.y));
    vec3 sp = vPos / 0.028;
    float fp = length(fwidth(vPos)) / 0.028;                      // pixel footprint in cell units
    float spot = clamp(local * 1.1, 0.0, 1.0);                     // far away (or a slow GPU): coverage only
    if (uEconomy < 1.5 && fp < 1.2) {
      vec2 cl = cells(sp);
      float rs = 0.52 * smoothstep(cl.y * 0.7, cl.y * 0.7 + 0.22, local);
      spot = mix(1.0 - smoothstep(rs - 0.12 - fp, rs + fp, cl.x), spot, smoothstep(0.35, 1.2, fp));
    }
    float sheet = smoothstep(0.55, 0.95, local + (vnoise3(vPos * 3.1) - 0.5) * 0.35);
    wet = clamp(max(spot, sheet), 0.0, 1.0) * clamp(wetW, 0.0, 1.0) * (1.0 - smoothstep(0.6, 0.85, dn));
    // darker, slightly more saturated albedo (water fills the micro-roughness)
    float dark = mix(1.0, 0.6, wet * (rock + 0.9 * ground) / max(wetW, 1e-3)) * mix(1.0, 0.9, wet * foliage);
    float y = luma(L);
    L = mix(vec3(y), L, 1.0 + 0.22 * wet) * dark;
  }

  // ---- golden low sun: Lambert from the sun on the scene normals, warm; ambient keeps the sky colour
  if (uGolden > 0.0) {
    float lam = mix(max(dot(n, uSunDir), 0.0), 0.45, smoothstep(0.65, 0.9, dn));
    vec3 relit = L * (vec3(0.78, 0.82, 0.92) + uSunColor * lam * 0.85);
    L = mix(L, relit, uGolden * land);
  }

  // ---- specular sheen of the wet film: Fresnel (water, F0 = 0.02) reflecting the sky
  if (wet > 0.0) {
    float ndv = clamp(dot(n, V), 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    vec3 R = reflect(-V, n);
    vec3 skyR = uSkyAvg * mix(1.0, 0.42, uStormLand) * (0.7 + 0.5 * clamp(R.y, 0.0, 1.0));
    float glint = pow(max(dot(R, uSunDir), 0.0), 48.0) * uGolden;
    L += wet * F * 0.35 * (skyR + uSunColor * glint * 3.0);
  }

  // ---- lightning: the whole sky is the light source, plus a direct term from the strike direction
  if (uFlash > 0.0) {
    float hemi = 0.5 + 0.5 * n.y;
    float lam = max(dot(n, uFlashDir), 0.0);
    L += L * uFlash * uFlashColor * (0.45 * hemi + 0.9 * lam) * land;
  }

  c = mix(c, L, land);

  // ---- T4 water: a screen-space height field (pointer / rain impulses) refracts the water and tilts
  //      its sky reflection (Fresnel), only inside the water mask
  if (uRippleAmt > 0.0 && water > 0.05) {
    vec2 suv = gl_FragCoord.xy / uRes, e = 1.5 / uRes;
    float hx = texture(uRipple, suv + vec2(e.x, 0.0)).r - texture(uRipple, suv - vec2(e.x, 0.0)).r;
    float hy = texture(uRipple, suv + vec2(0.0, e.y)).r - texture(uRipple, suv - vec2(0.0, e.y)).r;
    vec2 g = vec2(hx, hy) * uRippleAmt;
    vec3 refr = texture(uColor, vUv - g * 0.004).rgb;
    vec3 nw = normalize(vec3(-g.x * 0.5, 1.0, -g.y * 0.5));     // water surface normal (y up)
    float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(nw, V), 0.0, 1.0), 5.0);
    vec3 skyR = uSkyAvg * (1.0 + 0.6 * g.y);
    c = mix(c, mix(refr, skyR, clamp(F * 2.0 + abs(g.y) * 0.05, 0.0, 0.6)), water * clamp(length(g) * 40.0, 0.0, 1.0));
  }

  // ---- atmosphere: Beer-Lambert depth haze + ridge-hugging rain curtains (no flat horizon band)
  float vTop = 1.0 - vUv.y;
  if (uHaze > 0.0 || uVeil > 0.0 || uStormLand > 0.0) {
    float tau = uHaze * 0.65 * pow(dn, 2.6) * land;
    if (uVeil > 0.0) {
      float x = vUv.x + vTop * 0.08;                              // wind slant
      float curtain = smoothstep(0.42, 0.82, fbm2(vec2(x * 2.8 - uRainTime * 0.004, 1.7 + uRainTime * 0.018)));
      curtain *= 0.75 + 0.25 * sin(uRainTime * 0.37 + x * 7.0);
      float streak = 0.72 + 0.18 * vnoise2(vec2(x * 340.0, vTop * 4.5 - uRainTime * 2.8)) + 0.10 * vnoise2(vec2(x * 92.0 + 5.1, vTop * 2.2 - uRainTime * 2.0));
      // Hang organically from the upper sky without a hard flat horizon step
      float skyFade = sky > 0.5 ? smoothstep(0.02, 0.32, vTop) * (1.0 - smoothstep(0.45, 0.78, vTop)) : 1.0;
      float depthMask = mix(smoothstep(0.32, 0.88, dn), 1.0, sky);
      tau += uVeil * 1.65 * curtain * streak * skyFade * depthMask;
    }
    float T = exp(-tau);
    vec3 fog = mix(uFogColor, mix(uFogStorm, hStormColor, 0.55), uStormLand) * (1.0 + uFlash * 0.8);
    c = c * T + fog * (1.0 - T);
  }
  // Smooth atmospheric depth blend on the very farthest ridge silhouettes (no crisp line)
  if (uHasStorm > 0.5 && uStormLand > 0.0 && land > 0.0) {
    float wf = smoothstep(0.84, 0.995, dn) * uStormLand * 0.52 * land;
    if (wf > 0.0) c = mix(c, hStormColor * (1.0 + uFlash * 0.5), wf);
  }

  if (uDebug == 1) c = vec3(m.a, m.g, m.r) * 0.6 + vec3(m.b) * vec3(0.0, 0.3, 0.6);
  else if (uDebug == 2) c = n * 0.5 + 0.5;
  else if (uDebug == 3) c = vec3(wet);
  gl_FragColor = vec4(c * alpha, alpha); // premultiplied
}
`;
