"use client";
/** The 3D button: Google's 3D world through Cesium ion where it opens, else the photograph lying on the hills as before. */
import type { Map as MLMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { World } from "@/features/atlas/world/World";
import type { WorldAt } from "@/app/api/maps/world/route";
import { localJson } from "@/lib/api/client";

/** `on` is the farmer's wish. `coming` while it is being fetched, `here` from the moment the world is on the screen; `credit` names whose pictures those are. */
export function useWorld(map: MLMap | null, on: boolean, still: boolean) {
  const world = useRef<World | null>(null);
  const opening = useRef<Promise<string | null> | null>(null);
  const [ready, setReady] = useState(false);
  const [gone, setGone] = useState(false);
  const [credit, setCredit] = useState("");
  useEffect(() => {
    if (!map || !on || gone) return;
    let live = true;
    void (async () => {
      if (!world.current) {
        // one opening is counted by the service: pressing 3D again and again on one visit asks only once
        opening.current ??= localJson<WorldAt>("/api/maps/world").then((r) => r.data?.root ?? null, () => null);
        const root = await opening.current;
        if (!root) { if (live) setGone(true); return; }
        const made = await import("@/features/atlas/world/World").catch(() => null);
        if (!live) return;
        try {
          if (!made) throw new Error("not loaded");
          world.current ??= new made.World(map, root, { still, onReady: () => setReady(true), onFail: () => { setReady(false); setGone(true); }, onCredit: setCredit });
        } catch { setGone(true); return; }
        // test scripts read it from here; development builds only
        if (process.env.NODE_ENV !== "production") (window as unknown as { __world?: World }).__world = world.current;
      }
      if (live) world.current.show();
    })();
    return () => { live = false; world.current?.hide(); };
  }, [map, on, gone, still]);
  useEffect(() => () => { world.current?.remove(); world.current = null; opening.current = null; }, [map]);
  return { here: on && ready && !gone, coming: !!map && on && !ready && !gone, credit };
}
