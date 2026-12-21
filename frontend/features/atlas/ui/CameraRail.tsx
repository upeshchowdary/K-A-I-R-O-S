"use client";
import { useEffect, useRef } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { Expand, LocateFixed, Minus, Navigation, Plus, Shrink } from "lucide-react";
import type { LocateMode } from "../location/useLiveLocation";

export interface CameraRailText {
  label: string;
  zoomIn: string;
  zoomOut: string;
  compass: string;
  threeD: string;
  twoD: string;
  relief: string;
  locate: Record<LocateMode, string>;
  fullscreen: string;
  exitFullscreen: string;
}

interface Props {
  map: MLMap | null;
  ready: boolean;
  threeD: boolean;
  onToggle3D: () => void;
  exaggeration: number;
  onExaggeration: (v: number) => void;
  locateMode: LocateMode;
  onLocate: () => void;
  fullscreen: boolean;
  onFullscreen: () => void;
  duration: number;
  t: CameraRailText;
}

export const RELIEF_STEPS = [1, 1.5, 2, 3] as const;

/**
 * The camera: zoom, a compass that turns and tilts with the map every frame (written straight to the DOM, no
 * React render per frame), 2D/3D with the relief scale, location, full screen.
 */
export function CameraRail({ map, ready, threeD, onToggle3D, exaggeration, onExaggeration, locateMode, onLocate, fullscreen, onFullscreen, duration, t }: Props) {
  const needle = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!map || !ready) return;
    let raf = 0;
    const paint = () => {
      raf = 0;
      const b = map.getBearing();
      const p = map.getPitch();
      if (needle.current) needle.current.style.transform = `rotateX(${(p * 0.6).toFixed(1)}deg) rotate(${(-b).toFixed(1)}deg)`;
      if (btn.current) btn.current.dataset.rotated = Math.abs(b) > 0.5 || p > 0.5 ? "1" : "0";
    };
    const onMove = () => {
      if (!raf) raf = requestAnimationFrame(paint);
    };
    paint();
    map.on("rotate", onMove);
    map.on("pitch", onMove);
    return () => {
      cancelAnimationFrame(raf);
      map.off("rotate", onMove);
      map.off("pitch", onMove);
    };
  }, [map, ready]);

  const nextRelief = RELIEF_STEPS[(RELIEF_STEPS.indexOf(exaggeration as (typeof RELIEF_STEPS)[number]) + 1) % RELIEF_STEPS.length]!;

  return (
    <div className="atl-rail" role="group" aria-label={t.label}>
      <div className="atl-rail-group atl-rail-zoom">
        <button type="button" className="atl-rail-btn" onClick={() => map?.zoomIn({ duration })} aria-label={t.zoomIn} title={t.zoomIn}>
          <Plus aria-hidden />
        </button>
        <button type="button" className="atl-rail-btn" onClick={() => map?.zoomOut({ duration })} aria-label={t.zoomOut} title={t.zoomOut}>
          <Minus aria-hidden />
        </button>
      </div>

      <div className="atl-rail-group">
        <button
          ref={btn}
          type="button"
          className="atl-rail-btn atl-compass"
          onClick={() => map?.resetNorthPitch({ duration: duration ? 700 : 0 })}
          aria-label={t.compass}
          title={t.compass}
        >
          <span ref={needle} className="atl-needle" aria-hidden>
            <i className="atl-needle-n" />
            <i className="atl-needle-s" />
          </span>
        </button>
        <button type="button" className="atl-rail-btn atl-3d" aria-pressed={threeD} onClick={onToggle3D} aria-label={threeD ? t.twoD : t.threeD} title={threeD ? t.twoD : t.threeD}>
          <span aria-hidden>{threeD ? "2D" : "3D"}</span>
        </button>
        {threeD && (
          <button type="button" className="atl-rail-btn atl-relief" onClick={() => onExaggeration(nextRelief)} aria-label={`${t.relief} ×${exaggeration}`} title={t.relief}>
            <span aria-hidden className="num">×{exaggeration}</span>
          </button>
        )}
      </div>

      <div className="atl-rail-group">
        <button
          type="button"
          className="atl-rail-btn atl-locate"
          data-mode={locateMode}
          onClick={onLocate}
          aria-label={t.locate[locateMode]}
          title={t.locate[locateMode]}
          aria-pressed={locateMode === "follow" || locateMode === "compass"}
        >
          {locateMode === "follow" || locateMode === "compass" ? <Navigation aria-hidden /> : <LocateFixed aria-hidden />}
        </button>
        <button type="button" className="atl-rail-btn atl-rail-fs" onClick={onFullscreen} aria-label={fullscreen ? t.exitFullscreen : t.fullscreen} title={fullscreen ? t.exitFullscreen : t.fullscreen}>
          {fullscreen ? <Shrink aria-hidden /> : <Expand aria-hidden />}
        </button>
      </div>
    </div>
  );
}
