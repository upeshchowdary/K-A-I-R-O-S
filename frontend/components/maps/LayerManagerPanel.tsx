"use client";
import { RotateCcw } from "lucide-react";
import { fmt, useI18n } from "@/lib/i18n";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { LAYER_CATALOG, LAYER_CATEGORIES } from "@/lib/maps/layerCatalog";
import type { MapLayerId, SatelliteSceneSummary } from "@/lib/maps/types";

interface LayerManagerPanelProps {
  activeLayers: MapLayerId[];
  onToggleLayer: (id: MapLayerId) => void;
  opacities: Partial<Record<MapLayerId, number>>;
  onOpacityChange: (id: MapLayerId, val: number) => void;
  onResetLayers: () => void;
  scenes: SatelliteSceneSummary[];
  selectedDate: string;
  onSelectDate: (d: string) => void;
  compareDate: string;
  onCompareDate: (d: string) => void;
  compareEnabled: boolean;
  onToggleCompare: () => void;
  fallbackReason?: string;
  /** Earth Engine is signed in: list its layers. */
  earthEngine?: boolean;
}

/** Layers a farmer can act on. Specialist indices stay available to Ask KAIROS and show here only while on. */
const LISTED: MapLayerId[] = [
  "sat_ndvi",
  "sat_ndmi",
  "sat_true_colour",
  "sat_radar",
  "my_fields",
  "admin_boundaries",
  "agricultural_land",
  "irrigation_canals",
  "groundwater",
  "air_quality",
];

/** Earth Engine layers a farmer can act on, listed once Earth Engine is signed in. */
const LISTED_EE: MapLayerId[] = ["crop_classifications", "canopy_height", "elevation", "slope", "surface_water", "buildings"];

const SENSOR: Record<SatelliteSceneSummary["provider"], string> = {
  planet: "Planet 3 m",
  sentinel2: "S2",
  sentinel1: "S1",
  landsat: "Landsat",
  nasa_gibs: "NASA GIBS",
};

export function LayerManagerPanel(props: LayerManagerPanelProps) {
  const { d } = useI18n();
  const t = d.mapUi.layers;
  const { activeLayers, opacities, scenes } = props;
  const option = (sc: SatelliteSceneSummary) =>
    fmt(t.passOption, {
      date: sc.date,
      sensor: SENSOR[sc.provider],
      cloud: sc.cloudPct === null ? t.radar : fmt(t.cloud, { pct: Math.round(sc.cloudPct) }),
    });

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <h3 className="card-h">{d.mapUi.tabs.layers}</h3>
        <TactileButton variant="quiet" size="sm" onClick={props.onResetLayers}>
          <RotateCcw aria-hidden width={13} /> {t.reset}
        </TactileButton>
      </div>

      <section className="card stack" style={{ gap: 8 }}>
        {scenes.length === 0 ? (
          <p className="fine">{t.noPass}</p>
        ) : (
          <>
            <label className="fld">
              <span className="card-h">{t.pass}</span>
              <select className="select" value={props.selectedDate} onChange={(e) => props.onSelectDate(e.target.value)}>
                {scenes.map((sc) => (
                  <option key={sc.id} value={sc.date}>{option(sc)}</option>
                ))}
              </select>
            </label>
            {scenes.length >= 2 && (
              <label className="check">
                <input type="checkbox" checked={props.compareEnabled} onChange={props.onToggleCompare} />
                <span>{t.compare}</span>
              </label>
            )}
            {props.compareEnabled && (
              <label className="fld">
                <span className="fine">{t.compareWith}</span>
                <select className="select" value={props.compareDate} onChange={(e) => props.onCompareDate(e.target.value)}>
                  {scenes.map((sc) => (
                    <option key={sc.id} value={sc.date}>{option(sc)}</option>
                  ))}
                </select>
              </label>
            )}
            <p className="fine">{t.cloudNote}</p>
            {props.fallbackReason && <p className="fine">{props.fallbackReason}</p>}
          </>
        )}
      </section>

      {LAYER_CATEGORIES.map((cat) => {
        const items = LAYER_CATALOG.filter(
          (l) =>
            l.category === cat.id &&
            (!l.earthEngine || props.earthEngine) &&
            (LISTED.includes(l.id) || (props.earthEngine && LISTED_EE.includes(l.id)) || (l.id !== "terrain_3d" && activeLayers.includes(l.id)))
        );
        if (items.length === 0) return null;
        return (
          <div key={cat.id} className="map-layer-group">
            <h3 className="card-h">{cat.label}</h3>
            {items.map((layer) => {
              const enabled = activeLayers.includes(layer.id);
              const op = opacities[layer.id] ?? layer.defaultOpacity;
              return (
                <div key={layer.id} className="map-layer-row">
                  <label className="check" style={{ alignItems: "flex-start" }}>
                    <input type="checkbox" checked={enabled} onChange={() => props.onToggleLayer(layer.id)} />
                    <span style={{ flex: 1 }}>
                      <b>{layer.label}</b>
                      <span className="fine">{layer.help}</span>
                      {enabled && <span className="fine">{fmt(t.source, { source: layer.source, resolution: layer.resolution })}</span>}
                    </span>
                  </label>
                  {enabled && layer.id !== "terrain_3d" && layer.id !== "groundwater" && layer.id !== "air_quality" && (
                    <label className="fine" style={{ display: "flex", alignItems: "center", gap: 8, paddingLeft: 26 }}>
                      {fmt(t.opacity, { pct: Math.round(op * 100) })}
                      <input type="range" min={0.15} max={1} step={0.05} value={op} aria-label={`${layer.label} opacity`} onChange={(e) => props.onOpacityChange(layer.id, Number(e.target.value))} />
                    </label>
                  )}
                  {enabled && layer.legend && (
                    <div className="legend" style={{ paddingLeft: 26, gap: 6 }}>
                      {layer.legend.map((lg) => (
                        <span key={lg.label} className="fine">
                          <i className="sw" style={{ background: lg.color }} />
                          {lg.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
      <p className="fine">{t.credit}</p>
      {props.earthEngine && <p className="fine">{t.eeOn}</p>}
    </div>
  );
}
