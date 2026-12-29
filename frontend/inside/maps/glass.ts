/** The second map, the one seen through the lens. It copies every move of the first in the same frame. */
import type { Map as MLMap, RasterTileSource, StyleSpecification } from "maplibre-gl";
import { applyDetail, applyTerrain, swapToFallbackDem } from "@/features/atlas/engine/overlays";
import { closest } from "@/features/atlas/engine/near";
import { imageryTileSize, PHOTO_LAYERS } from "@/features/atlas/engine/sources";
import { ANCHOR, applyView, buildAtlasStyle, setLabelsVisible } from "@/features/atlas/engine/style";
import { DEEPEST, teach } from "./ground";
import { POWER } from "./lens";

export type View = "latest" | "photo" | "crops" | "water" | "roads";
export const VIEWS: View[] = ["latest", "photo", "crops", "water", "roads"];
/** the views that are a picture of their own over the photograph, and take a moment to come */
export type Drawn = "latest" | "crops" | "water";
export const isDrawn = (v: string | undefined): v is Drawn => v === "latest" || v === "crops" || v === "water";
/** Further out than this the latest picture is not drawn: a whole state in one square takes the satellite service too long. */
export const LATEST_FROM = 7;
export type Loads = Record<Drawn, Load>;
export type Load = "wait" | "ready" | "failed";
export const RELIEF = 1;

/** Under a painted view the photograph steps back, so that the paint is what the eye reads. */
const PHOTO: Record<Exclude<View, "roads">, [saturation: number, darkest: number, lightest: number, contrast: number]> = { latest: [0.14, 0, 1, 0.06], photo: [0.14, 0, 1, 0.06], crops: [-0.8, 0.1, 1, 0.38], water: [-1, 0, 0.9, 0.12] };
const CREDIT = "Contains modified Copernicus Sentinel data, processed in Google Earth Engine";
const dated = (id: "latest" | "crops", date: string) => `ground://${id}/{z}/{x}/{y}?date=${date}`;

/** The drawn map in the colours of the app: pale ground, and roads that can be seen from an arm's length. */
const DRAWN: Record<string, Record<string, string>> = {
  "map-farmland": { "fill-color": "#e3ebdd" }, "map-grass": { "fill-color": "#dde8d4" }, "map-wood": { "fill-color": "#d2e2c8" }, "map-residential": { "fill-color": "#e2e4e3" }, "map-building": { "fill-color": "#d3d7d5", "fill-outline-color": "#c3c8c6" },
  "map-water": { "fill-color": "#9fd3f7" }, "map-waterway": { "line-color": "#7cc0f0" },
  "map-road-minor-casing": { "line-color": "#aab1ae" }, "map-road-tertiary-casing": { "line-color": "#9aa29f" }, "map-road-secondary-casing": { "line-color": "#8c9592" },
  "map-road-primary": { "line-color": "#ffdf84" }, "map-road-primary-casing": { "line-color": "#b8923a" }, "map-road-major": { "line-color": "#ffce45" }, "map-road-major-casing": { "line-color": "#a87f22" },
};
/** The engine's style, repainted, without the parts this page leaves out: roads and names lying on the photograph. */
function style(): StyleSpecification {
  const s = buildAtlasStyle("satellite");
  const layers = s.layers.filter((l) => !l.id.startsWith("sat-road")).map((l) => (DRAWN[l.id] ? ({ ...l, paint: { ...l.paint, ...DRAWN[l.id] } } as typeof l) : l));
  return { ...s, transition: { duration: 0, delay: 0 }, layers };
}

export class GlassMap {
  readonly m: MLMap;
  /** the view on the glass now; it can trail the one asked for while pictures load */
  on: View = "photo";
  private tilted = false;
  private asleep = false;
  private roads: string[] = [];
  private turn = 0;
  private iris: Animation | null = null;
  private bad = { latest: 0, crops: 0, water: 0 };
  readonly load: Loads = { latest: "wait", crops: "wait", water: "wait" };

  constructor(ml: typeof import("maplibre-gl"), private readonly ground: MLMap, private readonly live: HTMLElement, private readonly old: HTMLCanvasElement, private readonly o: { still: boolean; date: string; onLoad: (view: Drawn, is: Load) => void; onReady: () => void }) {
    teach(ml);
    this.m = new ml.Map({
      container: live,
      style: style(),
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      maxPitch: 80,
      // the glass enlarges the picture, so it is drawn that much finer
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2) * POWER,
      center: ground.getCenter(),
      zoom: ground.getZoom(),
      canvasContextAttributes: { antialias: true },
      // a square brought back from here must still have its numbers (KEEP in ground.ts)
      maxTileCacheSize: 60,
    });
    this.m.getCanvas().setAttribute("aria-hidden", "true");
    this.m.getCanvas().tabIndex = -1;
    this.m.setCenterClampedToGround(false);
    ground.on("move", this.follow);
    ground.on("render", this.risen);
    closest(this.m);
    this.m.on("error", (e) => {
      const id = (e as unknown as { sourceId?: string }).sourceId;
      if ((id === "dem" || id === "dem-terrain") && !e.error?.message?.includes("AbortError")) swapToFallbackDem(this.m, this.tilted, RELIEF);
      if (isDrawn(id)) { this.bad[id]++; if (this.bad[id] > 2 && this.load[id] === "wait") this.tell(id, "failed"); }
    });
    this.m.on("sourcedata", (e) => {
      const id = e.sourceId;
      if (isDrawn(id) && e.tile && this.load[id] !== "ready" && this.m.isSourceLoaded(id) && !this.bad[id]) this.tell(id, "ready");
    });
    this.m.once("style.load", () => {
      this.roads = this.m.getStyle().layers.map((l) => l.id).filter((id) => id.startsWith("map-road-") && !id.endsWith("-casing"));
      this.dress("photo");
      this.follow();
    });
    // the lens may appear as soon as the photograph is in it; the slower pictures follow
    this.m.once("load", () => { this.tilt(!!ground.getTerrain()); applyDetail(this.m); this.addPictures(); this.o.onReady(); });
  }
  private tell(id: Drawn, is: Load) { this.load[id] = is; this.o.onLoad(id, is); }
  /** The square under the lens is here: no need to wait for the ones outside it. */
  came(id: Drawn) { if (this.load[id] !== "ready") this.tell(id, "ready"); }

  private addPictures() {
    const m = this.m;
    // only the latest picture loads unseen. Greenness and Water are asked for when somebody opens them: the satellite service gives a small free allowance (owner, 2026-12-29)
    const layer = (id: string) => m.addLayer({ id, type: "raster", source: id, layout: { visibility: id === "latest" ? "visible" : "none" }, paint: { "raster-opacity": 0, "raster-fade-duration": 260 } }, ANCHOR.raster);
    m.addSource("latest", { type: "raster", tiles: [dated("latest", this.o.date)], tileSize: imageryTileSize(), minzoom: LATEST_FROM + 1, maxzoom: DEEPEST, attribution: CREDIT });
    m.addSource("crops", { type: "raster", tiles: [dated("crops", this.o.date)], tileSize: 256, minzoom: 7, maxzoom: DEEPEST, attribution: CREDIT });
    m.addSource("water", { type: "raster", tiles: ["ground://water/{z}/{x}/{y}"], tileSize: 256, minzoom: 7, maxzoom: DEEPEST });
    layer("latest");
    layer("crops");
    // dusk over the land, so that water is the only light
    m.addLayer({ id: "dusk", type: "background", layout: { visibility: "none" }, paint: { "background-color": "#0b2436", "background-opacity": 0.52 } }, ANCHOR.raster);
    layer("water");
    // the satellite cannot see a narrow canal; the drawn map knows it
    m.addLayer({ id: "canals", type: "line", source: "omt", "source-layer": "waterway", layout: { visibility: "none", "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#6cc6ff", "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 10, 0.8, 14, 2, 18, 9] } }, ANCHOR.raster);
  }

  /** The view somebody chose: its picture starts to load, and one that was left before it had come stops. What is still on the glass goes when the next view opens (dress). */
  choose(view: View) { for (const id of ["crops", "water"] as const) if (id !== view && id !== this.on && this.m.getLayer(id)) this.m.setLayoutProperty(id, "visibility", "none"); if (isDrawn(view)) this.wake(view); }
  private wake(id: Drawn) { if (this.m.getLayer(id) && this.m.getLayoutProperty(id, "visibility") === "none") this.m.setLayoutProperty(id, "visibility", "visible"); }

  setDate(date: string) {
    if (date === this.o.date) return;
    this.o.date = date;
    for (const id of ["latest", "crops"] as const) (this.m.getSource(id) as RasterTileSource | undefined)?.setTiles([dated(id, date)]);
  }

  /** When its heights arrive, the ground lifts itself without saying that it moved. */
  private risen = () => { if (this.tilted && Math.abs(this.ground.getCenterElevation() - this.height) > 0.5) this.follow(); };
  private height = 0;

  /** While nobody can see the lens it is not drawn; it catches up when it is seen again. */
  sleep(on: boolean) { if (on === this.asleep) return; this.asleep = on; if (!on) this.follow(); }

  private follow = () => {
    if (this.asleep) return;
    const g = this.ground;
    this.height = g.getCenterElevation();
    this.settle();
    this.m.jumpTo({ center: g.getCenter(), zoom: g.getZoom(), bearing: g.getBearing(), pitch: g.getPitch(), roll: g.getRoll(), elevation: this.height });
    // draw now, not one frame later, or the ground inside the lens would swim
    if (this.roads.length) this.m.redraw();
  };

  /** Puts the layers of one view in place, at once. */
  private dress(view: View) {
    const m = this.m, was = this.on;
    this.on = view;
    const drawn = view === "roads";
    applyView(m, drawn ? "map" : "satellite", { buildings3d: drawn && this.tilted, threeD: this.tilted });
    setLabelsVisible(m, drawn);
    if (!drawn) (["raster-saturation", "raster-brightness-min", "raster-brightness-max", "raster-contrast"] as const).forEach((k, i) => PHOTO_LAYERS.forEach((id) => m.setPaintProperty(id, k, PHOTO[view][i])));
    if (!m.getLayer("crops")) return;
    // left again: a layer that cannot be seen would still fetch squares with every move
    if ((was === "crops" || was === "water") && was !== view) m.setLayoutProperty(was, "visibility", "none");
    m.setPaintProperty("latest", "raster-opacity", view === "latest" ? 1 : 0);
    m.setPaintProperty("crops", "raster-opacity", view === "crops" ? 0.64 : 0);
    m.setPaintProperty("water", "raster-opacity", view === "water" ? 1 : 0);
    for (const id of ["dusk", "canals"]) m.setLayoutProperty(id, "visibility", view === "water" ? "visible" : "none");
  }

  /** The new view opens over the old one like an iris, from `at`, until it reaches `reach`. */
  async show(view: View, at: { x: number; y: number; reach: number }) {
    if (view === this.on || !this.m.getLayer("crops")) return;
    this.settle();
    const turn = ++this.turn;
    if (this.o.still) { this.dress(view); return; }
    const from = this.m.getCanvas();
    this.m.redraw(); // a WebGL picture can only be copied in the same breath as it is drawn
    this.old.width = from.width;
    this.old.height = from.height;
    this.old.getContext("2d")?.drawImage(from, 0, 0);
    this.old.style.display = "block";
    const point = `at ${at.x}px ${at.y}px`;
    this.live.style.clipPath = `circle(0px ${point})`;
    this.dress(view);
    await this.drawn(1500);
    if (turn !== this.turn) return;
    this.iris = this.live.animate([{ clipPath: `circle(0px ${point})` }, { clipPath: `circle(${at.reach}px ${point})` }], { duration: at.reach > 400 ? 900 : 620, easing: "cubic-bezier(.4, 0, .1, 1)" });
    this.live.style.clipPath = "";
    this.iris.onfinish = () => { if (turn === this.turn) this.settle(); };
  }
  /** Ends a change of view at once: the copied picture cannot follow the ground. */
  private settle() {
    if (!this.live.style.clipPath && !this.iris) return;
    this.turn++;
    this.iris?.cancel();
    this.iris = null;
    this.live.style.clipPath = "";
    this.old.style.display = "none";
  }
  private drawn(most: number) {
    const m = this.m;
    return new Promise<void>((ok) => {
      const look = () => { if (m.areTilesLoaded()) end(); else m.triggerRepaint(); };
      const end = () => { clearTimeout(t); m.off("render", look); ok(); };
      const t = setTimeout(end, most);
      m.on("render", look);
      m.triggerRepaint();
    });
  }

  tilt(on: boolean) { this.tilted = on; if (!this.m.getLayer("background")) return; applyTerrain(this.m, on, RELIEF); this.dress(this.on); }

  /** What the drawn map has within a few pixels of a point of the frame: the class of the first road or canal. */
  lineAt(x: number, y: number, kind: "road" | "canal"): string | undefined {
    const near = kind === "canal" ? 9 : 12;
    return this.m.queryRenderedFeatures([[x - near, y - near], [x + near, y + near]], { layers: kind === "canal" ? ["canals"] : this.roads })[0]?.properties.class as string | undefined;
  }

  remove() { this.turn++; this.ground.off("move", this.follow); this.ground.off("render", this.risen); this.m.remove(); }
}
