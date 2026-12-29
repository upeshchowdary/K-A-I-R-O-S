"use client";
/** Looks up, once for each marked field, the name of its place and what the soil map says there. Shows nothing. */
import { useEffect } from "react";
import { useHydrated } from "@/grain/app/data";
import { localJson } from "@/lib/api/client";
import type { PlaceAt } from "@/app/api/maps/reverse/route";
import type { SoilProfile } from "@/lib/maps/types";
import { dayIst } from "../words";
import { land, middle, readLand, useLand } from "../maps/land";
import { adopt } from "./own";

const tried = new Set<string>();
let busy = false;
async function lookUp() {
  if (busy) return;
  busy = true;
  try {
    for (;;) {
      const l = readLand().find((x) => (!x.place || !x.soil) && !tried.has(x.id + x.ring.join()));
      if (!l) return;
      const key = l.id + l.ring.join(); tried.add(key);
      const [lng, lat] = middle(l.ring), signal = () => AbortSignal.timeout(20_000);
      const [p, s] = await Promise.all([l.place ? null : localJson<PlaceAt>(`/api/maps/reverse?lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}`, { signal: signal() }).catch(() => null), l.soil ? null : localJson<SoilProfile>(`/api/maps/soil?lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}`, { signal: signal() }).catch(() => null)]);
      const now = readLand().find((x) => x.id === l.id);
      if (!now || now.id + now.ring.join() !== key) continue; // removed or drawn again meanwhile
      const at = p?.ok ? p.data : null, soil = s?.ok ? s.data : null;
      const found = { ...(at && (at.village || at.mandal || at.district) ? { place: { village: at.village, mandal: at.mandal, district: at.district } } : {}), ...(soil && (soil.textureClass || soil.phWater !== null) ? { soil: { texture: soil.textureClass, ph: soil.phWater, clay: soil.clayPct, day: dayIst(Date.now()) } } : {}) };
      if (Object.keys(found).length) land.change(l.id, found);
    }
  } finally { busy = false; }
}
export function LandKeeper() {
  const ready = useHydrated(), lands = useLand();
  useEffect(() => { if (ready) adopt(); }, [ready, lands]);
  useEffect(() => { if (lands.length) void lookUp(); }, [lands]);
  return null;
}
