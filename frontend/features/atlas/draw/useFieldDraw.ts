"use client";
import { useCallback, useMemo, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { TerraDraw, TerraDrawLineStringMode, TerraDrawPolygonMode, TerraDrawRectangleMode, TerraDrawSelectMode } from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import { measureDistanceMeters, validateFieldPolygon } from "@/lib/maps/geometry";
import type { DrawToolMode, GeoRing } from "@/lib/maps/types";

function snapshot(draw: TerraDraw): { polygon: GeoRing | null; line: [number, number][] | null } {
  let polygon: GeoRing | null = null;
  let line: [number, number][] | null = null;
  try {
    for (const f of draw.getSnapshot()) {
      if (f.geometry.type === "Polygon" && !polygon) {
        const ring = f.geometry.coordinates[0] as GeoRing | undefined;
        if (ring && ring.length >= 3) polygon = ring;
      } else if (f.geometry.type === "LineString" && !line) {
        const c = f.geometry.coordinates as [number, number][];
        if (c.length >= 2) line = c;
      }
    }
  } catch {
    // the adapter can be mid-reset
  }
  return { polygon, line };
}

/** Field outlines and distance measuring with Terra Draw: corners or a box, vertex editing, undo and redo. */
export function useFieldDraw() {
  const drawRef = useRef<TerraDraw | null>(null);
  const [mode, setModeState] = useState<DrawToolMode>("idle");
  const [ring, setRing] = useState<GeoRing>([]);
  const [line, setLine] = useState<[number, number][]>([]);
  const [undo, setUndo] = useState<GeoRing[]>([]);
  const [redo, setRedo] = useState<GeoRing[]>([]);

  const attach = useCallback((m: MLMap) => {
    try {
      drawRef.current?.stop();
    } catch {
      // ignore teardown noise
    }
    const td = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map: m }),
      modes: [
        new TerraDrawPolygonMode(),
        new TerraDrawRectangleMode(),
        new TerraDrawLineStringMode(),
        new TerraDrawSelectMode({
          flags: {
            polygon: { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } },
            rectangle: { feature: { draggable: true, coordinates: { midpoints: false, draggable: true, deletable: false } } },
          },
        }),
      ],
    });
    td.start();
    td.on("change", () => {
      const s = snapshot(td);
      if (s.polygon) setRing(s.polygon);
      if (s.line) setLine(s.line);
    });
    td.on("finish", () => {
      const s = snapshot(td);
      if (s.polygon) {
        setUndo((u) => [...u.slice(-15), s.polygon!]);
        setRedo([]);
        setRing(s.polygon);
        td.setMode("select");
        setModeState("select");
      }
    });
    drawRef.current = td;
  }, []);

  const detach = useCallback(() => {
    try {
      drawRef.current?.stop();
    } catch {
      // ignore
    }
    drawRef.current = null;
  }, []);

  const setMode = useCallback((next: DrawToolMode, preload?: GeoRing) => {
    const td = drawRef.current;
    setModeState(next);
    if (!td) return;
    if (next === "idle") {
      td.setMode("static");
      return;
    }
    if (next === "polygon" || next === "rectangle" || next === "measure") {
      td.clear();
      setRing([]);
      setLine([]);
      td.setMode(next === "measure" ? "linestring" : next);
      return;
    }
    if (preload && preload.length >= 4) {
      td.clear();
      const added = td.addFeatures([{ type: "Feature", geometry: { type: "Polygon", coordinates: [preload] }, properties: { mode: "polygon" } }] as never);
      setRing(preload);
      setUndo([preload]);
      setRedo([]);
      td.setMode("select");
      if (added[0]?.id) td.selectFeature(added[0].id);
    } else {
      td.setMode("select");
    }
  }, []);

  const clear = useCallback(() => {
    drawRef.current?.clear();
    drawRef.current?.setMode("static");
    setModeState("idle");
    setRing([]);
    setLine([]);
  }, []);

  const stepBack = useCallback(() => {
    if (undo.length <= 1) return;
    const cur = undo.at(-1)!;
    const prev = undo.at(-2)!;
    setRedo((r) => [...r, cur]);
    setUndo((u) => u.slice(0, -1));
    setMode("edit", prev);
  }, [undo, setMode]);

  const stepForward = useCallback(() => {
    if (!redo.length) return;
    const next = redo.at(-1)!;
    setRedo((r) => r.slice(0, -1));
    setUndo((u) => [...u, next]);
    setMode("edit", next);
  }, [redo, setMode]);

  const validation = useMemo(() => validateFieldPolygon(ring), [ring]);
  const distanceM = useMemo(() => measureDistanceMeters(line), [line]);

  return {
    drawRef,
    mode,
    ring,
    setRing,
    line,
    canUndo: undo.length > 1,
    canRedo: redo.length > 0,
    validation,
    distanceM,
    attach,
    detach,
    setMode,
    clear,
    stepBack,
    stepForward,
  };
}
