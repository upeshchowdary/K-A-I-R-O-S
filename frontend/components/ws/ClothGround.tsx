"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useMotion } from "@/components/layout/Prefs";
import { useDemo } from "@/lib/store";
import { dyeForPath, DYE_RGB } from "./dye";
import { createQuad, Drops, DROPS_GLSL } from "./gl";

/** Dyed handloom over a field plan: faint parcels, some under water, with slubbed threads across the whole cloth. */
const FRAG = `precision highp float;
uniform vec2 res; uniform float now, scroll, scale; uniform vec3 g0, g1, g2;
${DROPS_GLSL}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
void main(){
  vec2 px=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y)/scale;
  vec3 w=water(px,now);
  vec2 q=px+vec2(0.,scroll*.35)+w.xy*5.;
  q=mat2(.985,-.17,.17,.985)*q;
  q+=24.*vec2(noise(q*.0021),noise(q*.0021+9.));
  vec2 cell=vec2(430.,270.);
  float row=floor(q.y/cell.y); q.x+=hash(vec2(row,3.))*cell.x;
  vec2 id=vec2(floor(q.x/cell.x),row), f=vec2(q.x-id.x*cell.x,q.y-row*cell.y);
  float edge=min(min(f.x,cell.x-f.x),min(f.y,cell.y-f.y));
  float lot=hash(id+7.);
  float wet=step(.56,lot);
  vec3 c=mix(g0,g2,.5*hash(id+21.)*(1.-wet));
  float sheen=noise(vec2(q.x*.004+now*.05,q.y*.03-now*.09))*noise(vec2(q.x*.011-now*.04,q.y*.004));
  c=mix(c,g1,wet*(.18+.75*smoothstep(.2,.62,sheen)));
  c=mix(c,mix(g0,g1,.8),(1.-smoothstep(3.,5.5,edge))*.55);
  c+=(g1-g0)*w.z*1.5+max(0.,w.z)*.05;
  float warp=noise(vec2(px.x*.55,px.y*.012)), weft=noise(vec2(px.x*.012,px.y*.55+40.));
  c*=1.+(warp-.5)*.085+(weft-.5)*.085;
  gl_FragColor=vec4(c,1.);
}`;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

export function ClothGround() {
  const pathname = usePathname() ?? "";
  const off = pathname.startsWith("/app/maps"); // the map already owns the GPU
  return off ? null : <Cloth dye={dyeForPath(pathname)} />;
}

function Cloth({ dye }: { dye: keyof typeof DYE_RGB }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pref = useMotion();
  const light = useDemo((s) => s.quality) === "light";
  const target = useRef(dye);
  const wake = useRef<() => void>(() => {});
  useEffect(() => { target.current = dye; wake.current(); }, [dye]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const quad = createQuad(canvas, FRAG);
    if (!quad) return; // plain dyed ground remains
    const { gl, u } = quad;
    const fine = window.matchMedia("(pointer: fine)").matches;
    const moving = pref === "full" && !light;
    const drift = moving && fine; // phones hold still until touched
    const scale = fine ? 1 : 0.75;
    const drops = new Drops();
    const t0 = performance.now();
    const clock = () => (performance.now() - t0) / 1000;
    let raf = 0, last = 0, shown = target.current;
    const size = () => {
      canvas.width = Math.round(window.innerWidth * scale); canvas.height = Math.round(window.innerHeight * scale);
      gl.viewport(0, 0, canvas.width, canvas.height);
      paint();
    };
    const paint = () => {
      shown = target.current;
      const [a, b, c] = DYE_RGB[shown].map(rgb);
      gl.uniform2f(u("res"), canvas.width, canvas.height);
      gl.uniform1f(u("scale"), scale);
      gl.uniform1f(u("now"), clock());
      gl.uniform1f(u("scroll"), window.scrollY);
      gl.uniform3fv(u("g0"), a!); gl.uniform3fv(u("g1"), b!); gl.uniform3fv(u("g2"), c!);
      gl.uniform4fv(u("drops"), drops.data);
      quad.draw();
    };
    const loop = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      const active = drops.alive(clock());
      if (now - last >= (active ? 15 : 40)) { last = now; paint(); }
      if (active || drift) raf = requestAnimationFrame(loop);
    };
    const go = () => { if (!raf && moving) raf = requestAnimationFrame(loop); else if (!moving) paint(); };
    wake.current = () => { paint(); go(); };
    const move = (e: PointerEvent) => { if (moving && fine && drops.trail(e.clientX, e.clientY, clock(), 120, 0.4)) go(); };
    const down = (e: PointerEvent) => { if (moving) { drops.add(e.clientX, e.clientY, clock(), 1.1); go(); } };
    const onScroll = () => { if (!drift) requestAnimationFrame(paint); };
    const onVis = () => { if (!document.hidden) go(); };
    size(); canvas.dataset.on = ""; go();
    window.addEventListener("resize", size);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf); wake.current = () => {};
      window.removeEventListener("resize", size); window.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", down);
      window.removeEventListener("scroll", onScroll); document.removeEventListener("visibilitychange", onVis);
      delete canvas.dataset.on;
      quad.dispose();
    };
  }, [pref, light]);

  return <canvas ref={ref} className="cloth" aria-hidden />;
}
