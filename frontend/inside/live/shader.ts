/** One pass draws everything behind the words: the land in the light of the hour, clouds and their shadows, the chosen field, and the glass panels, which bend and blur what lies under them. */
export const VS = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
export const FS = `#version 300 es
precision highp float;
uniform sampler2D t_land;
uniform vec2 u_res, u_origin, u_lean, u_mouse, u_photo;
uniform float u_scale, u_dpr, u_time, u_cloud, u_rain, u_open, u_pick, u_wind;
uniform vec4 u_light;                    // dawn, day, dusk, night
uniform vec2 u_ring[12]; uniform int u_rings;
uniform vec2 u_roof[19];
uniform vec4 u_panel[8]; uniform float u_round[8], u_show[8]; uniform int u_panels;
out vec4 o;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p, int n) { float a = .5, s = 0.; for (int i = 0; i < n; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= .5; } return s; }
float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }

float ring(vec2 p) {
  float d = 1e9, s = 1.;
  for (int i = 0, j = u_rings - 1; i < u_rings; j = i, i++) {
    vec2 a = u_ring[i], b = u_ring[j], e = b - a, w = p - a, q = w - e * clamp(dot(w, e) / dot(e, e), 0., 1.);
    d = min(d, dot(q, q)); bvec3 c = bvec3(p.y >= a.y, p.y < b.y, e.x * w.y > e.y * w.x); if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}
float cloudAt(vec2 p) { vec2 q = p / 1150. + vec2(u_time * .011, u_time * .004); float b = fbm(q + .55 * vec2(vn(q * 1.7 + 4.), vn(q * 1.9 - 2.)), 6); return b; }

/* the photograph in the light of the hour */
vec3 land(vec2 p, float lod) {
  vec3 c = textureLod(t_land, p / u_photo, lod).rgb;
  float l = luma(c);
  vec3 day = pow(c, vec3(1.18, 1.14, 1.2)) * vec3(.92, .88, .82);
  vec3 dawn = mix(vec3(l), c, .62) * vec3(.86, .66, .62) + vec3(.050, .026, .030);
  vec3 dusk = pow(c, vec3(1.12, 1.24, 1.45)) * vec3(1.02, .70, .44);
  vec3 night = mix(vec3(l), c, .30) * vec3(.115, .165, .25) + vec3(.004, .008, .018);
  c = dawn * u_light.x + day * u_light.y + dusk * u_light.z + night * u_light.w;
  // evening: a warm pool of light at every roof
  float on = u_light.w + u_light.z * .30;
  if (on > .01) for (int i = 0; i < 19; i++) { float d = distance(p, u_roof[i]); c += on * (vec3(1., .62, .24) * (.95 * exp(-d * d / 420.) + .26 * exp(-d / 62.)) * (.8 + .4 * hash(u_roof[i])) + textureLod(t_land, p / u_photo, lod).rgb * vec3(.95, .55, .22) * exp(-d / 95.) * .6); }
  return c;
}
/* land, field and weather together */
vec3 scene(vec2 p, float lod, float sh) {
  vec3 c = land(p, lod);
  // wind runs through the paddy
  float g = smoothstep(.02, .10, land(p, 6.).g - land(p, 6.).r) ;
  float w = fbm(p / 170. - vec2(u_time * .35, u_time * .16) * (.4 + u_wind * .04), 3);
  c *= 1. + g * (w - .5) * .34;
  c *= 1. - sh * .52 * (1. - u_light.w * .6);
  if (u_rings > 2) {
    float d = ring(p), in_ = smoothstep(2., -2., d);
    float sweep = exp(-pow((dot(p - u_ring[0], normalize(vec2(1., .55))) - (u_pick * 1500. - 300.)) / 120., 2.)) * (1. - smoothstep(.75, 1., u_pick));
    vec3 lit = c * mix(1.55, 2.1, u_light.w) + vec3(.050, .040, .006) + vec3(.55, .42, .12) * sweep * .55;
    c = mix(c * mix(1., .74, min(1., u_pick * 2.)), lit, in_ * min(1., u_pick * 1.6));
    float k = min(1., u_pick * 1.4);
    c += vec3(1., .78, .34) * k * (exp(-abs(d) * .62) * .95 + exp(-max(d, 0.) / 26.) * .17 * (1. - in_));
  }
  return c;
}
float box(vec2 p, vec4 b, float r) { vec2 q = abs(p - b.xy - b.zw * .5) - b.zw * .5 + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }

void main() {
  vec2 s = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) / u_dpr, size = u_res / u_dpr;     // css pixels from the top left
  int hit = -1; float sd = 1e5, cast_ = 0.;
  for (int i = 0; i < u_panels; i++) { float d = box(s, u_panel[i], u_round[i]); cast_ = max(cast_, u_show[i] * exp(-max(box(s - vec2(0., 14.), u_panel[i], u_round[i]), 0.) / 30.)); if (d < 0. && u_show[i] > .003) { hit = i; sd = d; } }
  vec2 bend = vec2(0.), nrm = vec2(0.); float show = 0., edge = 0.;
  if (hit >= 0) {
    vec4 b = u_panel[hit]; float r = u_round[hit]; show = u_show[hit];
    vec2 e = vec2(.6, 0.); nrm = normalize(vec2(box(s + e.xy, b, r) - box(s - e.xy, b, r), box(s + e.yx, b, r) - box(s - e.yx, b, r)) + 1e-6);
    edge = pow(clamp(1. + sd / 26., 0., 1.), 2.4);                                            // thick lens only at the rim
    bend = -nrm * edge * 46. * show;
  }
  vec2 p = u_origin + (s + bend) * u_scale + u_lean * 16.;
  float cl = cloudAt(p + u_lean * 34.), sh = cloudAt(p + vec2(190., 150.));
  vec2 c0 = (s - size * vec2(.49, .54)) / size; float clear = smoothstep(.12, .62, length(c0 * vec2(1.25, 1.)));    // clouds keep to the edges, so the farm stays in view
  float lo = mix(.60, .36, u_cloud), cover = smoothstep(lo, lo + .20, cl + (clear - .72) * .16 + (1. - u_open) * .55) * mix(clear, 1., u_cloud * .55 + (1. - u_open));
  float shade = smoothstep(lo, lo + .18, sh + (clear - .72) * .16) * mix(clear, 1., .35);
  vec3 col;
  if (hit < 0) col = scene(p, 0., shade);
  else { col = vec3(0.); float a = hash(gl_FragCoord.xy) * 6.283; for (int i = 0; i < 10; i++) { float k = float(i), t = k * 2.39996 + a; col += scene(p + vec2(cos(t), sin(t)) * sqrt((k + .5) / 10.) * 34. * u_scale * .55, 3.6, shade); } col /= 10.; }
  vec3 white = vec3(.90, .94, 1.) * (u_light.y * .80 + u_light.w * .085) + vec3(1., .74, .62) * u_light.x * .66 + vec3(1., .66, .44) * u_light.z * .56;
  col = mix(col, white * (.55 + .62 * smoothstep(lo, lo + .42, cl)), cover * mix(.90, .97, 1. - u_open));
  // the room is dark round the edges, so light things shine
  float v = length((s / size - vec2(.49, .50)) * vec2(1.05, .95)); col *= 1. - smoothstep(.34, .86, v) * .62 * u_open;
  col *= 1. - smoothstep(120., 0., s.y) * .42 * u_open;
  if (hit < 0) col *= 1. - cast_ * .34;
  else {
    vec3 glass = mix(vec3(luma(col)), col, 1.25) * .50; glass = mix(glass, vec3(.010, .019, .016), .56);
    glass += .016 * (1. - (s.y - u_panel[hit].y) / u_panel[hit].w);
    vec2 toLight = normalize(u_mouse - s + 1e-4); float rim = smoothstep(-1.6, -.2, sd), glint = pow(max(dot(nrm, toLight), 0.), 2.5), back = pow(max(dot(nrm, -toLight), 0.), 6.);
    glass += rim * (vec3(.16) + vec3(1., .95, .84) * glint * .62 + vec3(.8, .9, 1.) * back * .18);
    glass += edge * col * .55;                                                                 // the rim gathers light from outside
    float near = exp(-distance(u_mouse, s) / 190.); glass += near * vec3(.045, .042, .034);
    col = mix(col, glass, show);
  }
  if (u_rain > .02) { vec2 q = vec2(s.x + s.y * .18, s.y); float f = 0.; for (int i = 0; i < 2; i++) { float z = 1. + float(i) * .8; vec2 g = q / vec2(9. * z, 190. * z) + vec2(0., -u_time * (3.2 - float(i))); float h = hash(floor(g) + float(i) * 9.); f += step(.93, h) * smoothstep(.5, 0., abs(fract(g.x) - .5)) * smoothstep(0., .4, fract(g.y)) * smoothstep(1., .5, fract(g.y)); } col += f * .16 * u_rain * (hit < 0 ? 1. : .25); }
  col = col / (1. + max(luma(col) - .72, 0.));                                                 // a soft shoulder, whites never burn
  o = vec4(pow(max(col, 0.), vec3(1. / 2.2)) + (hash(gl_FragCoord.xy + fract(u_time)) - .5) / 160., 1.);
}`;
