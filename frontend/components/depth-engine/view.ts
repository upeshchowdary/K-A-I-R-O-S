/**
 * Viewport ↔ photo mapping. The render camera IS the photo's pinhole (same FOV, same aspect); the
 * viewport is an off-axis sub-window of its image plane (camera.setViewOffset), so a portrait crop keeps
 * the photo's perspective exactly (no keystone) and a small overscan leaves room for camera moves.
 */
import { DEG } from "./math";

export interface ViewWindow {
  fullW: number; fullH: number; x: number; y: number; w: number; h: number; // setViewOffset args
  tan: { xMin: number; xMax: number; yMin: number; yMax: number };       // window in tan units (y up)
  photoAspect: number;
}

export const OVERSCAN = 1.06;

/**
 * @param cx,cy crop centre in image uv (top-left origin)
 */
export function viewWindow(photoAspect: number, fovYDeg: number, viewAspect: number, cx = 0.5, cy = 0.5, overscan = OVERSCAN): ViewWindow {
  const fullH = 10000, fullW = fullH * photoAspect;
  let w: number, h: number;
  if (viewAspect > photoAspect) { w = fullW / overscan; h = w / viewAspect; }
  else { h = fullH / overscan; w = h * viewAspect; }
  const x = Math.min(fullW - w, Math.max(0, cx * fullW - w / 2));
  const y = Math.min(fullH - h, Math.max(0, cy * fullH - h / 2));
  const tY = Math.tan((fovYDeg * DEG) / 2), tX = tY * photoAspect;
  const tan = {
    xMin: (x / fullW * 2 - 1) * tX, xMax: ((x + w) / fullW * 2 - 1) * tX,
    yMax: (1 - y / fullH * 2) * tY, yMin: (1 - (y + h) / fullH * 2) * tY,
  };
  return { fullW, fullH, x, y, w, h, tan, photoAspect };
}

/** Viewport uv (0..1, y down) → photo uv (0..1, y down). */
export function viewportToImage(win: ViewWindow, u: number, v: number): { u: number; v: number } {
  return { u: (win.x + u * win.w) / win.fullW, v: (win.y + v * win.h) / win.fullH };
}

/** Render-target pixels that the full photo height (24 mm sensor) spans. */
export function photoHeightPx(win: ViewWindow, rtHeight: number): number {
  return rtHeight * (win.fullH / win.h);
}

/** Pixels per unit of tan (so a 1 m object at z metres is fpx/z pixels tall). */
export function pxPerTan(win: ViewWindow, rtHeight: number): number {
  return rtHeight / (win.tan.yMax - win.tan.yMin);
}

/** 0 = close scene, 1 = wide landscape (far field of hundreds of metres): drives aperture, rain look. */
export function wideness(z95: number): number {
  if (!Number.isFinite(z95)) return 1;
  const t = Math.min(1, Math.max(0, (z95 - 60) / 140));
  return t * t * (3 - 2 * t);
}

/**
 * Camera move budget from scene depth statistics: the push is ≤ 6 % of the median depth and keeps the
 * near field's parallax inside the overscan; lateral/rise and look-around are tighter.
 */
export function moveBudget(zMed: number, z5: number): { dolly: number; lateral: number; look: number } {
  const med = Number.isFinite(zMed) ? zMed : 50, near = Number.isFinite(z5) ? z5 : med * 0.3;
  return {
    dolly: Math.min(0.06 * med, 0.05 * near),
    lateral: Math.min(0.06 * med, 0.022 * near),
    look: Math.min(0.015 * med, 0.012 * near),
  };
}

/** Photo uv (0..1, y down) → viewport uv (0..1, y down); inverse of {@link viewportToImage}. */
export function imageToViewport(win: ViewWindow, u: number, v: number): { u: number; v: number } {
  return { u: (u * win.fullW - win.x) / win.w, v: (v * win.fullH - win.y) / win.h };
}
