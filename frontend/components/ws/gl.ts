/** Minimal WebGL1 full-screen quad: enough for the cloth ground and the water photo, no library needed. */
export interface Quad { gl: WebGLRenderingContext; u: (name: string) => WebGLUniformLocation | null; draw: () => void; dispose: () => void }

export function createQuad(canvas: HTMLCanvasElement, fragment: string): Quad | null {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: true, powerPreference: "low-power", premultipliedAlpha: true });
  if (!gl) return null;
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src); gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const vs = compile(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}");
  const fs = compile(gl.FRAGMENT_SHADER, fragment);
  if (!vs || !fs) return null;
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    gl,
    u: (n) => { if (!cache.has(n)) cache.set(n, gl.getUniformLocation(prog, n)); return cache.get(n)!; },
    draw: () => gl.drawArrays(gl.TRIANGLES, 0, 3),
    dispose: () => { gl.deleteBuffer(buf); gl.deleteProgram(prog); gl.deleteShader(vs); gl.deleteShader(fs); },
  };
}

/** Rings spreading on water. Positions in CSS px from the top-left of the surface; oldest drop is replaced first. */
export class Drops {
  static readonly MAX = 8;
  static readonly LIFE = 3.2;
  readonly data = new Float32Array(Drops.MAX * 4);
  private next = 0;
  private last: [number, number] | null = null;
  constructor() { for (let i = 0; i < Drops.MAX; i++) this.data[i * 4 + 2] = -1e3; }
  add(x: number, y: number, now: number, amp: number) {
    this.data.set([x, y, now, amp], this.next * 4);
    this.next = (this.next + 1) % Drops.MAX;
  }
  /** one small ring for every `gap` px the pointer travels */
  trail(x: number, y: number, now: number, gap = 90, amp = 0.5) {
    if (this.last && Math.hypot(x - this.last[0], y - this.last[1]) < gap) return false;
    this.last = [x, y];
    this.add(x, y, now, amp);
    return true;
  }
  alive(now: number) { for (let i = 0; i < Drops.MAX; i++) if (now - this.data[i * 4 + 2]! < Drops.LIFE) return true; return false; }
}

export const DROPS_GLSL = `
uniform vec4 drops[${Drops.MAX}];
vec3 water(vec2 px, float now){
  float h=0.; vec2 g=vec2(0.);
  for(int i=0;i<${Drops.MAX};i++){
    vec4 d=drops[i]; float age=now-d.z;
    if(age<0.||age>${Drops.LIFE.toFixed(1)}) continue;
    vec2 v=px-d.xy; float r=length(v)+.001; float front=age*230.;
    float env=(1.-smoothstep(front-46.,front,r))*exp(-age*1.35)*exp(-max(0.,front-r)*.012)*d.w;
    float ph=(r-front)*.105;
    h+=sin(ph)*env; g+=(v/r)*cos(ph)*env;
  }
  return vec3(g,h);
}`;
