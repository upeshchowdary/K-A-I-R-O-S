"use client";
import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { fmt, useI18n } from "@/lib/i18n";
import { localJson } from "@/lib/api/client";
import type { PlaceAt } from "@/app/api/maps/reverse/route";

/** Says exactly which point every number in the inspector belongs to. */
export function SpotCard({ spot, elevationM, gpsAccuracyM, tempC }: { spot: [number, number]; elevationM: number | null; gpsAccuracyM: number | null; tempC: number | null }) {
  const { d } = useI18n();
  const t = d.mapUi.spot;
  const [lon, lat] = spot;
  const key = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  const [result, setResult] = useState<{ key: string; place: PlaceAt | null } | null>(null);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    let live = true;
    void localJson<PlaceAt>(`/api/maps/reverse?lat=${lat}&lon=${lon}`).then((r) => {
      if (live) setResult({ key, place: r.ok && r.data ? r.data : null });
    });
    return () => {
      live = false;
    };
  }, [key, lat, lon]);

  const place = result?.key === key ? result.place : undefined;
  const title = place === undefined ? t.naming : place?.village ?? t.unnamed;
  const parts = [
    place?.mandal ? fmt(t.mandal, { name: place.mandal }) : null,
    place?.district ? fmt(t.district, { name: place.district }) : null,
  ].filter(Boolean);

  return (
    <section className="spot" aria-live="polite">
      <p className="spot-kicker">{t.label}</p>
      <h2 className="spot-name">
        {title}
        {tempC !== null && <span className="spot-temp num">{Math.round(tempC)}°C</span>}
      </h2>
      {parts.length > 0 && <p className="spot-sub">{parts.join(" · ")}</p>}
      <div className="spot-row">
        <span className="num">
          {key}
          {elevationM !== null && ` · ${fmt(t.height, { m: Math.round(elevationM) })}`}
        </span>
        <button type="button" className="spot-copy" onClick={() => void navigator.clipboard.writeText(key).then(() => setCopied(key))}>
          <Copy aria-hidden width={12} /> {copied === key ? t.copied : t.copy}
        </button>
      </div>
      {gpsAccuracyM !== null && <p className="spot-sub">{fmt(t.gps, { m: gpsAccuracyM })}</p>}
      {place?.state && place.state !== "Andhra Pradesh" && <p className="spot-warn">{t.outside}</p>}
    </section>
  );
}
