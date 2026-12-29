"use client";
/** One marked field, small and still, for lists: its real shape and its real photograph. `scale` is how many page points a metre is. */
import { useEffect, useRef } from "react";
import type { Land } from "../maps/land";
import { boxOf, metres } from "./cut";
import { cutOut } from "./photo";

export function Cut({ land, scale, w, h, className }: { land: Land; scale: number; w: number; h: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const key = `${land.ring.join()}|${scale}|${w}|${h}`;
  useEffect(() => {
    let on = true;
    const cv = canvas.current!, dpr = Math.min(2, devicePixelRatio || 1), c = cv.getContext("2d")!, ring = land.ring.map(metres(land.ring[0]!)), box = boxOf(ring);
    cv.width = w * dpr; cv.height = h * dpr;
    const k = Math.min(scale, (w - 8) / box.w, (h - 12) / box.h), x0 = (w - box.w * k) / 2, y0 = (h - box.h * k) / 2 - 2;
    const draw = (img: HTMLCanvasElement | null) => {
      const trace = (dy: number) => { c.beginPath(); ring.forEach(([x, y], i) => { const px = x0 + (x - box.x) * k, py = y0 + (y - box.y) * k + dy; if (i) c.lineTo(px, py); else c.moveTo(px, py); }); c.closePath(); };
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h); c.lineJoin = "round"; c.lineWidth = 1;
      c.save(); c.shadowColor = "rgb(17 40 28 / .3)"; c.shadowBlur = 7 * dpr; c.shadowOffsetY = 3 * dpr; trace(4); c.fillStyle = "#6b5434"; c.fill(); c.restore();
      for (const d of [3, 2, 1]) { trace(d); c.fillStyle = c.strokeStyle = d > 1 ? "#6b5434" : "#8d7149"; c.fill(); c.stroke(); }
      trace(0); c.fillStyle = "#d5ddd6"; c.fill(); if (img) c.drawImage(img, x0, y0, box.w * k, box.h * k); c.strokeStyle = "rgb(255 255 255 / .85)"; c.stroke();
    };
    draw(null);
    cutOut({ lnglat: land.ring, ring, box }, k * dpr, "photo", null).then((img) => { if (on) draw(img); }, () => { /* the shape alone still says which field it is */ });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says everything about the field that the picture depends on
  }, [key]);
  return <canvas ref={canvas} aria-hidden="true" style={{ width: w, height: h, display: "block" }} className={className} />;
}
