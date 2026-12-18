/**
 * Rain (M1). Instanced streaks in world space, stateless (position = f(seed, time)). Each streak is the
 * path a drop of diameter D falls during a 1/50 s exposure (length = v(D)/50). A drop refracts a wide
 * cone of mostly sky light, so its radiance ≈ the ambient sky: it shows against dark surfaces and nearly
 * vanishes against bright sky. Opacity follows the time fraction the drop covers a pixel (D / L), the
 * streak widens with its own defocus (energy conserving) and is occluded by the scene depth.
 */
import { HASH, VIEWZ } from "./common";

export const RAIN_VERT = /* glsl */ `
precision highp float;
${HASH}
in vec2 corner;  // x: −1..1 across, y: 0 (head) .. 1 (tail)
in vec4 seed;
uniform float uTime, uIntensity, uShutter, uNearD, uFarD, uGain, uFpx, uCocK, uFocus, uHaze;
uniform vec4 uWin;  // tan window of the view: xmin, xmax, ymin, ymax
uniform vec3 uWind;
uniform vec2 uRes;
out float vAcross;
out float vAlong;
out float vLen;
out float vExt;
out float vAlpha;
out float vZ;
out float vCoc;
out float vSeed;
void main(){
  if (seed.w > uIntensity) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // log-uniform in distance (each depth octave gets the same number of streaks): a uniform-volume
  // sample of a few thousand drops would put almost all of them far away, below one pixel
  float d = uNearD * pow(uFarD / uNearD, seed.x);
  float D = 0.75 + 2.95 * pow(fract(seed.y * 13.37 + seed.z * 7.1), 2.1);   // drop diameter, mm
  float v = max(9.65 - 10.3 * exp(-0.6 * D), 1.0);                          // Atlas fall speed, m/s
  float gust = 0.72 + 0.56 * vnoise2(vec2(seed.y * 5.3 + uTime * 0.42, log(max(d, 0.2)) * 1.4));
  vec3 vel = vec3(uWind.x * gust, -v, uWind.z);
  float xPad = 0.12 * (uWin.y - uWin.x), yPad = 0.1 * (uWin.w - uWin.z);
  float top = (uWin.w + yPad) * d + 0.4, bot = (uWin.z - yPad) * d - 0.4;
  float H = top - bot;
  float ph = fract(seed.z + uTime * v / H);
  float fallT = ph * H / v;
  float x0 = mix(uWin.x - xPad, uWin.y + xPad, seed.y) * d - vel.x * (fallT - 0.5 * H / v);
  vec3 head = vec3(x0 + vel.x * fallT, top - ph * H, -d);
  vec3 tail = head - vel * uShutter;
  vec4 ch = projectionMatrix * viewMatrix * vec4(head, 1.0);
  vec4 ct = projectionMatrix * viewMatrix * vec4(tail, 1.0);
  if (ch.w < 0.05 || ct.w < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 sh = (ch.xy / ch.w * 0.5 + 0.5) * uRes, st = (ct.xy / ct.w * 0.5 + 0.5) * uRes;
  vec2 dir = st - sh; float L = length(dir); dir = L > 1e-4 ? dir / L : vec2(0.0, 1.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float z = ch.w;
  float wPhys = D * 0.001 * uFpx / z;                       // px
  float coc = abs(uCocK * (1.0 - uFocus / z));              // px (diameter)
  float w = max(max(wPhys, coc), 1.45);
  float ext = 0.5 * max(coc, 1.0);
  vec2 sp = mix(sh - dir * ext, st + dir * ext, corner.y) + perp * corner.x * w * 0.5;
  gl_Position = vec4((sp / uRes * 2.0 - 1.0) * ch.w, ch.z, ch.w);
  vAcross = corner.x;
  vLen = L + 2.0 * ext;
  vAlong = corner.y * vLen;
  vExt = ext;
  // Exposure-integrated visibility of a sub-pixel drop, mapped to a film-like range: a 1 px streak
  // reads at ~uGain, fainter as it thins with distance; the radiance (ambient sky light) sets the
  // contrast, so streaks only stand out against dark ground or cloud.
  float cover = clamp(wPhys / w, 0.0, 1.0);
  vAlpha = uGain * mix(0.45, 1.0, sqrt(cover)) * (0.65 + 0.35 * fract(seed.y * 31.7 + seed.x * 5.3)) * exp(-uHaze * z);
  vZ = z;
  vCoc = coc;
  vSeed = fract(seed.y * 17.3 + seed.z * 9.1);
}
`;

export const RAIN_FRAG = /* glsl */ `
precision highp float;
${HASH}
${VIEWZ}
uniform sampler2D tDepth, tColor;
uniform vec2 uRes;
uniform float uNearC, uFarC, uFlash;
uniform vec3 uSkyAvg, uFlashColor;
in float vAcross;
in float vAlong;
in float vLen;
in float vExt;
in float vAlpha;
in float vZ;
in float vCoc;
in float vSeed;
void main(){
  vec2 suv = gl_FragCoord.xy / uRes;
  float sceneZ = viewZFromDepth(texture(tDepth, suv).r, uNearC, uFarC);
  float vis = smoothstep(-0.04, 0.0, (sceneZ - vZ) / vZ);
  if (vis <= 0.0) discard;
  float rim = vCoc > 3.5 ? mix(0.65, 1.15, smoothstep(0.3, 0.85, abs(vAcross))) : 1.0;
  float across = exp(-vAcross * vAcross * (vCoc > 3.5 ? 1.75 : 1.85)) * rim;
  float alongPos = clamp(vAlong / max(vLen, 1.0), 0.0, 1.0);
  float along = smoothstep(0.0, vExt * 2.0, vAlong) * smoothstep(0.0, vExt * 2.0, vLen - vAlong);
  float shimmer = 0.82 + 0.18 * vnoise2(vec2(vSeed * 19.0, alongPos * 5.0));
  float a = vAlpha * across * along * shimmer * mix(1.08, 0.72, alongPos) * vis;
  vec3 bg = texture(tColor, suv).rgb;
  vec3 rad = mix(uSkyAvg, bg, 0.10) * 1.55 + vec3(0.09) + uFlashColor * uFlash * 0.85;
  gl_FragColor = vec4(rad * a, a);
}
`;

/**
 * Splashes: a crown of 7 droplets thrown from the impact point (horizontal 0.3–0.65 m/s, vertical
 * 0.4–0.85 m/s, gravity), each drawn as its 1/50 s motion-blurred path. Sites come from the CPU analysis
 * (up-facing rock/ground); timing is stateless per site: cycle k fires if hash(site, k) < intensity.
 */
export const SPLASH_VERT = /* glsl */ `
precision highp float;
${HASH}
in vec2 corner;
in vec3 aPos;
in vec3 aNrm;
in float aScale;
uniform float uTime, uIntensity, uFpx, uCocK, uFocus, uHaze;
out vec2 vLocal;
flat out vec2 vN2;
flat out vec2 vT1;
flat out vec2 vT2;
out float vT;
flat out float vSeed;
out float vAlpha;
out float vPxM;
out float vZ;
out float vCoc;
void main(){
  float id = float(gl_InstanceID);
  float P = 0.35 + hash11(id * 1.37) * 0.9;
  float ph = uTime / P + hash11(id * 3.1 + 0.7);
  float k = floor(ph);
  float t = fract(ph) * P;
  float life = 0.09;
  bool on = hash12(vec2(id, k)) < uIntensity * 0.9 && t < life;
  if (!on) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 n = normalize(aNrm);
  vec3 t1 = normalize(cross(n, abs(n.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(n, t1);
  float s = 0.055 * aScale;                                   // billboard half size, m
  vec3 c = aPos + n * s * 0.45;
  vec3 p = c + (camR * corner.x + camU * corner.y) * s;
  vec4 vp = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * vp;
  vLocal = corner * s + vec2(dot(n, camR), dot(n, camU)) * s * 0.45; // relative to the impact point
  vN2 = vec2(dot(n, camR), dot(n, camU));
  vT1 = vec2(dot(t1, camR), dot(t1, camU));
  vT2 = vec2(dot(t2, camR), dot(t2, camU));
  vT = t;
  vSeed = hash11(id * 7.7 + k * 1.3);
  vZ = -vp.z;
  vPxM = uFpx / vZ;
  vCoc = abs(uCocK * (1.0 - uFocus / vZ));
  vAlpha = exp(-uHaze * vZ);
}
`;

export const SPLASH_FRAG = /* glsl */ `
precision highp float;
${HASH}
${VIEWZ}
uniform sampler2D tDepth, tColor;
uniform vec2 uRes;
uniform float uNearC, uFarC, uFlash, uShutter, uGain;
uniform vec3 uSkyAvg, uFlashColor;
in vec2 vLocal;
flat in vec2 vN2;
flat in vec2 vT1;
flat in vec2 vT2;
in float vT;
flat in float vSeed;
in float vAlpha;
in float vPxM;
in float vZ;
in float vCoc;
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-12), 0.0, 1.0); return length(pa - ba * h); }
vec2 crown(float phi, float vh, float vv, float t){
  vec2 h = cos(phi) * vT1 + sin(phi) * vT2;
  return h * vh * t + vN2 * (vv * t - 4.9 * t * t);
}
void main(){
  vec2 suv = gl_FragCoord.xy / uRes;
  float sceneZ = viewZFromDepth(texture(tDepth, suv).r, uNearC, uFarC);
  float vis = smoothstep(-0.05, -0.01, (sceneZ - vZ) / vZ);
  if (vis <= 0.0) discard;
  float wM = max(max(0.0012, 1.2 / vPxM), vCoc / vPxM);       // droplet width in metres (≥ ~1 px, defocus)
  float acc = 0.0;
  for (int j = 0; j < 7; j++) {
    float r = hash11(vSeed * 91.7 + float(j) * 3.3);
    float phi = float(j) * 0.8976 + vSeed * 6.2831 + r * 0.5;
    float vh = 0.3 + 0.35 * r, vv = 0.4 + 0.45 * hash11(r * 47.1 + 2.0); // crown ≈ 2–5 cm
    vec2 a = crown(phi, vh, vv, max(vT - 0.02, 0.0)), b = crown(phi, vh, vv, vT);
    float d = sdSeg(vLocal, a, b);
    float len = max(length(b - a), wM);
    acc += exp(-d * d / (wM * wM) * 2.0) * (0.0012 / len) * (wM > 0.0 ? 0.0012 / wM : 1.0) * 6.0;
  }
  float fade = 1.0 - smoothstep(0.04, 0.09, vT);
  float a = clamp(acc * uGain * 0.22 * fade * vAlpha * vis, 0.0, 0.45);
  vec3 bg = texture(tColor, suv).rgb;
  vec3 rad = mix(uSkyAvg, bg, 0.3) * 1.05 + uFlashColor * uFlash * 0.8;
  gl_FragColor = vec4(rad * a, a);
}
`;
