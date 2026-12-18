"use client";
import { useEffect, useRef, useState } from "react";
import { useMotion } from "@/components/layout/Prefs";
import { createQuad, Drops, DROPS_GLSL } from "./gl";

const FRAG = `precision highp float;
uniform sampler2D photo; uniform vec2 res, img; uniform float now, dpr, focusY;
${DROPS_GLSL}
void main(){
  vec2 px=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y);
  vec3 w=water(px/dpr,now);
  float k=max(res.x/img.x,res.y/img.y); vec2 size=img*k;
  vec2 uv=(px+w.xy*20.*dpr+vec2((size.x-res.x)*.5,(size.y-res.y)*focusY))/size;
  vec3 c=texture2D(photo,clamp(uv,.001,.999)).rgb;
  float lit=dot(w.xy,vec2(-.62,-.78));
  c+=vec3(.78,.86,1.)*max(0.,lit)*.34;
  c*=1.-max(0.,-lit)*.42;
  gl_FragColor=vec4(c,1.);
}`;

/** A real photograph of standing water that ripples where the pointer touches it. Falls back to the plain image. */
export function WaterPhoto({ src, srcSet, sizes, focusY = 0.6 }: { src: string; srcSet: string; sizes: string; focusY?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const pref = useMotion();
  const [live, setLive] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current, img = imgRef.current;
    const host = canvas?.parentElement?.parentElement;
    if (!canvas || !img || !host || pref !== "full") return;
    let dispose = () => {};
    let gone = false;
    const start = () => {
      if (gone) return;
      const quad = createQuad(canvas, FRAG);
      if (!quad) return;
      const { gl, u } = quad;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const drops = new Drops();
      const t0 = performance.now();
      const clock = () => (performance.now() - t0) / 1000;
      let raf = 0;
      const paint = () => {
        gl.uniform2f(u("res"), canvas.width, canvas.height); gl.uniform2f(u("img"), img.naturalWidth, img.naturalHeight);
        gl.uniform1f(u("now"), clock()); gl.uniform1f(u("dpr"), dpr); gl.uniform1f(u("focusY"), focusY);
        gl.uniform4fv(u("drops"), drops.data);
        quad.draw();
      };
      const loop = () => { raf = 0; paint(); if (drops.alive(clock()) && !document.hidden) raf = requestAnimationFrame(loop); };
      const go = () => { if (!raf) raf = requestAnimationFrame(loop); };
      const ro = new ResizeObserver(() => {
        const r = canvas.getBoundingClientRect();
        canvas.width = Math.max(1, Math.round(r.width * dpr)); canvas.height = Math.max(1, Math.round(r.height * dpr));
        gl.viewport(0, 0, canvas.width, canvas.height); paint();
      });
      ro.observe(canvas);
      const at = (e: PointerEvent): [number, number] => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      const move = (e: PointerEvent) => { if (e.pointerType !== "touch" && drops.trail(...at(e), clock(), 64, 0.62)) go(); };
      const down = (e: PointerEvent) => { drops.add(...at(e), clock(), 1.3); go(); };
      host.addEventListener("pointermove", move, { passive: true });
      host.addEventListener("pointerdown", down, { passive: true });
      setLive(true);
      // one drop lands as the page opens
      const first = window.setTimeout(() => { const r = canvas.getBoundingClientRect(); drops.add(r.width * 0.74, r.height * 0.6, clock(), 1.3); go(); }, 650);
      dispose = () => {
        clearTimeout(first); cancelAnimationFrame(raf); ro.disconnect();
        host.removeEventListener("pointermove", move); host.removeEventListener("pointerdown", down);
        gl.deleteTexture(tex); quad.dispose(); setLive(false);
      };
    };
    if (img.complete && img.naturalWidth) start(); else img.addEventListener("load", start, { once: true });
    return () => { gone = true; img.removeEventListener("load", start); dispose(); };
  }, [pref, focusY]);

  return (
    <div className="wphoto" aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={imgRef} src={src} srcSet={srcSet} sizes={sizes} alt="" style={{ objectPosition: `50% ${focusY * 100}%` }} />
      <canvas ref={canvasRef} data-on={live || undefined} />
    </div>
  );
}
