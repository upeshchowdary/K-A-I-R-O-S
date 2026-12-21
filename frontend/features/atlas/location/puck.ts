import type { Map as MLMap, Marker as MLMarker } from "maplibre-gl";
import turfCircle from "@turf/circle";
import { EMPTY, ensureLayer, upsertGeoJson } from "../engine/overlays";
import type { Fix } from "./useLiveLocation";

const WATER = "#1f6fb2";

/**
 * The "you are here" puck: a DOM marker (crisp at any pitch, stands on the terrain) plus a true-metre accuracy
 * circle drawn as a map layer (drapes over the relief). Between fixes the dot glides instead of jumping.
 */
export class LocationPuck {
  private marker: MLMarker | null = null;
  private el: HTMLDivElement | null = null;
  private from: [number, number] | null = null;
  private raf = 0;

  constructor(
    private readonly m: MLMap,
    private readonly ml: typeof import("maplibre-gl"),
    private readonly label: string,
  ) {}

  update(fix: Fix | null, heading: number | null, opts: { stale: boolean; animate: boolean }) {
    const m = this.m;
    // isStyleLoaded() is false while any tile is still loading; the style itself is what must exist
    if (!m.getStyle()) return;
    upsertGeoJson(
      m,
      "atlas-location",
      fix ? turfCircle([fix.lon, fix.lat], Math.max(3, fix.accuracyM) / 1000, { units: "kilometers", steps: 96 }) : EMPTY,
    );
    ensureLayer(m, { id: "atlas-location-acc", type: "fill", source: "atlas-location", paint: { "fill-color": WATER, "fill-opacity": fix?.quality === "approximate" ? 0.08 : 0.14 } }, "shapes");
    ensureLayer(m, { id: "atlas-location-acc-line", type: "line", source: "atlas-location", paint: { "line-color": WATER, "line-opacity": 0.45, "line-width": 1 } }, "shapes");

    if (!fix) {
      this.remove();
      return;
    }
    if (!this.marker) {
      const el = document.createElement("div");
      el.className = "atl-puck";
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", this.label);
      el.innerHTML = '<span class="atl-puck-cone"></span><span class="atl-puck-halo"></span><span class="atl-puck-dot"></span>';
      this.el = el;
      this.marker = new this.ml.Marker({ element: el, anchor: "center", pitchAlignment: "viewport", rotationAlignment: "map" }).setLngLat([fix.lon, fix.lat]).addTo(m);
      this.from = [fix.lon, fix.lat];
    }
    const el = this.el!;
    el.dataset.stale = opts.stale ? "1" : "0";
    el.dataset.quality = fix.quality;
    if (heading === null) {
      el.dataset.heading = "0";
    } else {
      el.dataset.heading = "1";
      el.style.setProperty("--heading", `${heading}deg`);
    }
    this.glide([fix.lon, fix.lat], opts.animate);
  }

  private glide(to: [number, number], animate: boolean) {
    cancelAnimationFrame(this.raf);
    const from = this.from ?? to;
    if (!animate || (from[0] === to[0] && from[1] === to[1])) {
      this.from = to;
      this.marker?.setLngLat(to);
      return;
    }
    const t0 = performance.now();
    const dur = 650;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      const p: [number, number] = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e];
      this.marker?.setLngLat(p);
      this.from = p;
      if (k < 1) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  remove() {
    cancelAnimationFrame(this.raf);
    this.marker?.remove();
    this.marker = null;
    this.el = null;
    this.from = null;
  }
}
