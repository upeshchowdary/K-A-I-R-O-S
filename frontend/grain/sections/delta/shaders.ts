export const VERT = /* glsl */ `precision highp float;
in vec3 position; uniform mat4 uVP; out vec3 vW;
void main(){ vW = position; gl_Position = uVP * vec4(position, 1.); }`;

/** Land, water, air and mist in one pass. All light is worked out in linear colour and encoded once at the end. */
export const FRAG = /* glsl */ `precision highp float; precision highp sampler2D;
in vec3 vW; out vec4 o;
uniform sampler2D uCol, uData, uWx;
uniform vec3 uCam, uSun, uHaze, uTau; uniform vec2 uLand, uSize, uMist; uniform vec4 uVeil[3]; uniform vec3 uVeilK;
uniform float uTime, uSolid, uGround, uFront, uPx;
const vec3 LUM = vec3(.2126, .7152, .0722);

// Air lit by a low sun: a little warmer and brighter towards it.
vec3 air(vec3 rd){ float m = max(dot(rd, normalize(vec3(uSun.x, .02, uSun.z))), 0.); return uHaze * mix(vec3(1.), vec3(1.15, 1.02, .93), pow(m, 7.) * .95); }

// Catmull-Rom in five reads: keeps field edges crisp when a 10 m pixel is wider than a screen pixel.
vec3 crisp(vec2 uv){
  vec2 p = uv * uSize - .5, i = floor(p), f = p - i, w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w12 = w1 + w2;
  vec2 t0 = (i - .5) / uSize, t3 = (i + 2.5) / uSize, t12 = (i + .5 + w2 / w12) / uSize;
  vec4 s = vec4(textureLod(uCol, vec2(t12.x, t0.y), 0.).rgb, 1.) * (w12.x * w0.y) + vec4(textureLod(uCol, vec2(t0.x, t12.y), 0.).rgb, 1.) * (w0.x * w12.y) + vec4(textureLod(uCol, t12, 0.).rgb, 1.) * (w12.x * w12.y)
    + vec4(textureLod(uCol, vec2(t3.x, t12.y), 0.).rgb, 1.) * (w3.x * w12.y) + vec4(textureLod(uCol, vec2(t12.x, t3.y), 0.).rgb, 1.) * (w12.x * w3.y);
  return max(s.rgb / s.a, 0.);
}
// Straw to deep leaf green, in the order a paddy field really changes.
vec3 crop(float v){
  vec3 c = mix(vec3(.640, .500, .250), vec3(.560, .485, .190), smoothstep(.16, .32, v));
  c = mix(c, vec3(.300, .360, .095), smoothstep(.30, .50, v)); c = mix(c, vec3(.080, .220, .048), smoothstep(.48, .66, v)); return mix(c, vec3(.0123, .1470, .0343), smoothstep(.64, .84, v));
}
void layer(float y, float sa, float sb, vec2 off, float tau, vec3 rd, inout float sum, inout float lit){
  vec2 q = uCam.xz + rd.xz * ((y - uCam.y) / min(rd.y, -.03)); float a = texture(uWx, q * sa + off).r, b = texture(uWx, q * sb - off * 1.7).g, a2 = texture(uWx, (q + uSun.xz * .55) * sa + off).r;
  float s = smoothstep(.18, 1., a * .62 + b * .38), k = tau * (.12 + 2.4 * s * sqrt(s)); sum += k; lit += (a - a2) * k;
}
void main(){
  vec3 rel = vW - uCam; float d = length(rel); vec3 rd = rel / d; vec2 g = vW.xz, uv = g / uLand + .5; vec3 hz = air(rd);
  vec2 e2 = (.5 - abs(uv - .5)) * uLand; float edge = min(e2.x, e2.y);
  float t = uTime;
  vec2 wind = vec2(-.0009, .0006) * t; float nR = texture(uWx, g * .082 + uMist + wind).r, nG = texture(uWx, g * .27 - wind * 1.6).g;

  // ---- land
  vec2 fw = fwidth(uv) * uSize; float mag = 1. - smoothstep(.75, 1.15, max(fw.x, fw.y));
  vec3 c = mix(texture(uCol, uv).rgb, crisp(uv), mag); vec4 k = texture(uData, uv); float wet = smoothstep(.12, .62, k.b);
  float l = dot(c, LUM); c = max(mix(vec3(l), c, 1.22), 0.) * pow(max(l, .004) / .23, .34) * vec3(1.07, 1., .91);
  float fine = texture(uWx, g * 1.9).g - .5, fine2 = texture(uWx, g * 5.3).r - .5; c *= 1. + (fine * .10 + fine2 * .12) * (1. - wet) * smoothstep(17., 9., d);

  // ---- the pass, read as crop health, behind a straight edge that follows the satellite's ground track
  const vec2 track = vec2(-.2351, .9720); float s = dot(g, track), px = fwidth(s), done = smoothstep(-.6, .6, (uFront - s) / px);
  float base = dot(textureLod(uCol, uv, 4.).rgb, LUM); vec3 h = crop(k.r * 2. - 1.) * mix(1., clamp(l / max(base, .02), .45, 1.6), .7) * vec3(1.04, 1., .94);
  c = mix(c, mix(h * .90, c, .18), k.g * done);

  // looking into the sun we see the shaded side of every tree and wall: the land goes darker, the water does not
  float back = smoothstep(.55, 1., dot(normalize(rd.xz), normalize(uSun.xz))) * smoothstep(.90, .55, -rd.y); c *= (1. - .32 * back) * mix(vec3(1.), vec3(1.10, 1.01, .86), back);

  // ---- light: cloud shadow drifting over
  float cl = smoothstep(.60, .84, texture(uWx, g * .078 + vec2(.0016, -.0010) * t + vec2(.52, .20)).b * .88 + nG * .12); vec3 shade = mix(vec3(1.), vec3(.52, .58, .69), cl * .82); c *= shade;

  // ---- water: sky in it, and the low sun on it
  if (wet > .003) {
    vec2 along = vec2(g.x * .80 + g.y * .60, g.y * .80 - g.x * .60); // the breeze runs down the river
    vec2 r1 = texture(uWx, along * vec2(.55, 1.7) + vec2(.006, .002) * t).rg - .5, r2 = texture(uWx, along * vec2(3.2, 6.1) + vec2(.021, -.013) * t).gr - .5; vec2 slope = r1 * .026 + r2 * .020 * smoothstep(20., 7., d);
    vec3 n = normalize(vec3(-slope.x, 1., -slope.y)), v = -rd; float f = .02 + .98 * pow(1. - max(dot(n, v), 0.), 5.); vec3 r = reflect(rd, n);
    vec3 sky = mix(hz, vec3(.30, .47, .70), smoothstep(.05, .85, r.y)); vec3 w = c * vec3(.62, .74, .84) * (1. - f) + sky * f * mix(vec3(1.), shade, .5);
    vec3 hv = normalize(v + uSun); vec2 q = hv.xz / hv.y + slope; float ruffle = smoothstep(.30, .75, texture(uWx, along * vec2(.10, .34) + vec2(.0016, .0004) * t).r), s2 = mix(.0042, .0074, ruffle);
    float q2 = dot(q, q), glint = (exp(-q2 / (2. * s2)) * (.0070 / s2) * 3.4 + exp(-q2 / .05) * .22) * (1. - cl * .92); float spark = texture(uWx, g * 13. + vec2(.05, -.04) * t).g; float tw = texture(uWx, g * 17.7 - vec2(.06, .047) * t).r; glint *= .9 + 5. * smoothstep(.80, .98, spark) * smoothstep(.55, .95, tw) * smoothstep(17., 7., d);
    float fleck = texture(uWx, along * vec2(.34, 1.15) + vec2(.004, .001) * t).r; w = mix(w, vec3(1., .955, .87), (1. - exp(-glint)) * mix(.84, 1., smoothstep(.10, .70, fleck))); c = mix(c, w, wet);
  }

  // ---- mist lying on the low ground and along the river; hills stand out of it
  float low = exp(-vW.y / .085), toSun = texture(uWx, (g + uSun.xz * .5) * .082 + uMist + wind).r;
  float m = smoothstep(.57, 1.03, nR * .70 + nG * .30); float tg = uGround * low * m * 2.6 / max(-rd.y, .25) * .5;
  c = mix(c, hz * (1.03 + clamp((nR - toSun) * .5, -.11, .12)), 1. - exp(-tg));

  // ---- air between here and there, thicker for blue; beyond the picture's edge there is only air
  vec3 T = exp(-pow(vec3(d) / vec3(23.2, 21.8, 19.8), vec3(3.))); c = c * T + hz * (1. - T);
  c = mix(hz, c, smoothstep(0., 1., edge / ((.7 + 2.2 * nR * (.5 + nG)) * (1. + 3.6 * smoothstep(13., 25., d)))));
  // the swath edge itself: one hairline, drawn over the air so it stays exact
  float line = (1. - smoothstep(uPx * .5 - .4, uPx * .5 + .5, abs(uFront - s) / px)) * smoothstep(0., .6, edge) * step(-11.2, uFront) * step(uFront, 11.2); c = mix(c, vec3(1.), line * .95 * smoothstep(27., 15., d));

  // ---- morning mist between the camera and the land
  float sum = 0., lit = 0.; if (uTau.x + uTau.y + uTau.z > .002) {
    layer(5.6, .060, .19, vec2(.11, .42) + wind * 2.2, uTau.x, rd, sum, lit); layer(3.4, .085, .26, vec2(.63, .17) + wind * 1.6, uTau.y, rd, sum, lit); layer(1.5, .110, .36, vec2(.27, .81) + wind, uTau.z, rd, sum, lit);
  }
  // the same mist, a little thicker where words stand
  for (int i = 0; i < 3; i++) if (uVeilK[i] > .002) { vec2 q = gl_FragCoord.xy * uVeil[i].zw - uVeil[i].xy; q += (vec2(nG, nR) - .5) * .5 * smoothstep(.45, 1., abs(q)) * sign(q); q *= q; sum += uVeilK[i] * exp(-dot(q, q) * 1.15) * (.78 + .5 * nR * nG + .16 * nR); }
  float full = max(uSolid, smoothstep(5., 9., sum - uTau.x - uTau.y - uTau.z)), a = mix(1. - exp(-sum), 1., full); vec3 mc = mix(hz * (1. + clamp(lit / max(sum, .3) * .6, -.10, .10)), uHaze, full);
  c = mix(c, mc, a);
  c = mix(1.055 * pow(clamp(c, 0., 1.), vec3(1. / 2.4)) - .055, c * 12.92, step(c, vec3(.0031308)));
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5; o = vec4(c + n / 255. * (1. - full), 1.);
}`;
