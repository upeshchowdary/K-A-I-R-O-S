import type { Map as MLMap, SkySpecification } from "maplibre-gl";
import { Color, Fog, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, Raycaster, Scene, SRGBColorSpace, Vector3, WebGLRenderer, type Mesh, type MeshBasicMaterial } from "three";
import { TilesRenderer } from "3d-tiles-renderer/three";
import { GoogleCloudAuthPlugin } from "3d-tiles-renderer/core/plugins";
import { PHOTO_LAYERS } from "../engine/sources";
import { skyFor } from "../engine/style";
import { eyeMatrix, reach, type Eye } from "./camera";

const SKY = "#a9cbe8", RAD = Math.PI / 180, UP = new Vector3();
/** Google measures heights from the earth's ideal shape; the sea lies about this far below it in Andhra Pradesh. Only a first guess: the ground itself is measured as soon as it is here. */
const SEA = -80;
/** Further than this from the map's own heights, a measured ground is not believed. */
const DOUBT = 150;
const FADE = 450;
/** The first picture must stand complete this long before it is shown: between two levels nothing is on its way for a moment. */
const STEADY = 300;
/** How coarse the first picture may be, in pixels; `fine` is what it sharpens to. */
const FIRST = 40;
/** On a line too slow for it the older 3D stays, and nobody is told to wait any longer. */
const PATIENCE = 60_000;
const NONE = "rgba(0,0,0,0)";
/** The map's sky while the world has its own. */
const CLEAR: SkySpecification = { "atmosphere-blend": 0, "sky-color": NONE, "horizon-color": NONE, "fog-color": NONE, "fog-ground-blend": 1, "horizon-fog-blend": 0, "sky-horizon-blend": 0 };

/**
 * Google's photorealistic 3D world, opened through Cesium ion, drawn UNDER the map. The map keeps its hands, its marks and
 * the outlines of the fields; its photograph steps aside, and this picture follows its camera in the same frame.
 * So everything that moves the map moves the world too, and nothing here listens to a finger.
 */
export class World {
  private readonly canvas = document.createElement("canvas");
  private readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly fog = new Fog(SKY, 1, 2);
  private readonly camera = new PerspectiveCamera();
  private readonly tiles: TilesRenderer;
  private readonly ray = new Raycaster();
  private readonly frame = new Matrix4();
  private readonly eye = new Matrix4();
  private raf = 0;
  private clock = 0;
  private fade: Animation | null = null;
  private on = false;
  private shown = false;
  /** the height of the ground in the middle: where it is drawn, and where it was measured */
  private ground: number | null = null;
  private wanted: number | null = null;
  private asked = 0;
  private later = 0;
  private steady = 0;
  private readonly fine: number;
  private giveUp = 0;
  private credit = "";
  private readonly size: ResizeObserver;

  constructor(private readonly map: MLMap, root: string, private readonly o: { still: boolean; onReady: () => void; onFail: () => void; onCredit: (text: string) => void }) {
    const small = matchMedia("(pointer: coarse)").matches;
    this.gl = new WebGLRenderer({ canvas: this.canvas, antialias: !small, powerPreference: "high-performance" });
    this.gl.outputColorSpace = SRGBColorSpace;
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
    this.scene.background = new Color(SKY);
    this.scene.fog = this.fog;
    Object.assign(this.canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none", visibility: "hidden" });
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.dataset.world = "";
    this.canvas.addEventListener("webglcontextlost", this.fail);
    map.getCanvasContainer().prepend(this.canvas);

    this.tiles = new TilesRenderer(root);
    this.tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: new URL(root).searchParams.get("key") ?? "", autoRefreshToken: true }));
    this.fine = small ? 20 : 12;
    this.tiles.errorTarget = FIRST;
    // the way in is light: a first picture a little less sharp, and none of the globe's twenty coarse levels. 39 questions to Google instead of 264 (measured 2026-12-29)
    this.tiles.loadAncestors = false;
    this.tiles.loadSiblings = false;
    if (small) { this.tiles.lruCache.minBytesSize = 90e6; this.tiles.lruCache.maxBytesSize = 140e6; }
    this.tiles.setCamera(this.camera);
    this.scene.add(this.tiles.group);
    for (const e of ["needs-update", "load-model", "tiles-load-end"] as const) this.tiles.addEventListener(e, this.ask);
    // land seen at a low angle stays sharp instead of smearing towards the horizon
    const sharp = Math.min(small ? 4 : 8, this.gl.capabilities.getMaxAnisotropy());
    this.tiles.addEventListener("load-model", ({ scene }) => scene.traverse((x) => { const t = ((x as Mesh).material as MeshBasicMaterial | undefined)?.map; if (t) { t.anisotropy = sharp; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; } }));
    this.tiles.addEventListener("load-error", (e) => { if (!this.tiles.root) { console.warn("[world] the 3D world did not open", e.error?.message); this.fail(); } });

    this.size = new ResizeObserver(this.fit);
    this.size.observe(map.getContainer());
    this.fit();
  }

  /** A page nobody looks at hardly loads: its time does not count. */
  private late = () => { if (document.hidden) this.giveUp = window.setTimeout(this.late, PATIENCE); else this.fail(); };
  private fail = () => { this.hide(); this.o.onFail(); };
  private fit = () => {
    const { clientWidth: w, clientHeight: h } = this.map.getContainer();
    if (!w || !h) return;
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.tiles.setResolutionFromRenderer(this.camera, this.gl);
    this.ask();
  };

  show() {
    if (this.on) return;
    this.on = true;
    this.map.on("move", this.draw);
    if (this.shown) this.veil(true);
    else this.giveUp = window.setTimeout(this.late, PATIENCE);
    this.draw();
  }
  hide() {
    if (!this.on) return;
    this.on = false;
    this.map.off("move", this.draw);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.later);
    this.later = 0;
    clearTimeout(this.giveUp);
    if (this.shown) this.veil(false);
  }

  /**
   * The map's own ground gives way to the world, or comes back. The map paints its layers once onto the hills and keeps that
   * painting, so a layer that fades there gets stuck half way: the layers change at once, and the world fades above them.
   */
  private veil(on: boolean) {
    const m = this.map, c = this.canvas;
    clearTimeout(this.clock);
    const ground = (is: boolean) => {
      if (!m.style || !m.getLayer("background")) return;
      for (const id of ["background", ...PHOTO_LAYERS]) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", is ? "visible" : "none");
      m.setSky(is ? skyFor("satellite") : CLEAR);
    };
    c.style.visibility = "visible";
    c.style.zIndex = "1";
    if (!on) ground(true);
    this.fade?.cancel();
    const end = () => { c.style.zIndex = ""; if (on) ground(false); else c.style.visibility = "hidden"; };
    if (this.o.still) { end(); return; }
    this.fade = c.animate(on ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: FADE, easing: "ease-in-out", fill: "both" });
    // the empty map is painted first, so that nothing blinks between the two
    this.clock = window.setTimeout(() => { end(); this.fade?.cancel(); this.fade = null; }, FADE + 30);
  }

  private ask = () => { if (this.on && !this.raf) this.raf = requestAnimationFrame(this.draw); };

  private place() {
    const m = this.map, c = m.getCenter(), at: Eye = { zoom: m.getZoom(), lat: c.lat, pitch: m.getPitch(), bearing: m.getBearing(), height: m.getContainer().clientHeight, fov: m.getVerticalFieldOfView() };
    if (this.ground === null) this.ground = this.guess();
    // the ground settles softly onto a new height, so that the land does not jump
    if (this.wanted !== null && this.wanted !== this.ground) {
      const left = this.wanted - this.ground;
      this.ground = this.o.still || Math.abs(left) < 0.05 ? this.wanted : this.ground + left * 0.25;
      this.ask();
    }
    this.tiles.ellipsoid.getEastNorthUpFrame(c.lat * RAD, c.lng * RAD, this.ground, this.frame);
    this.camera.matrixAutoUpdate = false;
    this.camera.matrix.multiplyMatrices(this.frame, eyeMatrix(at, this.eye));
    this.camera.matrix.decompose(this.camera.position, this.camera.quaternion, this.camera.scale);
    this.camera.updateMatrixWorld(true);
    const far = reach(at), up = far * Math.cos(at.pitch * RAD), horizon = Math.sqrt(2 * 6_371_000 * Math.max(up, 50)) + up;
    this.camera.fov = at.fov;
    this.camera.near = Math.max(1, far * 0.03);
    this.camera.far = horizon * 1.3;
    this.camera.updateProjectionMatrix();
    this.fog.near = Math.max(far * 5, horizon * 0.35);
    this.fog.far = horizon * 1.15;
    this.measure(c.lat, c.lng);
  }

  /** The height of Google's ground under the middle, at most seven times a second, and always once more after the last change. */
  private measure(lat: number, lng: number) {
    if (!this.tiles.visibleTiles.size) return;
    const wait = this.asked + 140 - performance.now();
    if (wait > 0) { this.later ||= window.setTimeout(() => { this.later = 0; this.ask(); }, wait); return; }
    this.asked = performance.now();
    const e = this.tiles.ellipsoid;
    e.getCartographicToNormal(lat * RAD, lng * RAD, UP);
    e.getCartographicToPosition(lat * RAD, lng * RAD, 9000, this.ray.ray.origin);
    this.ray.ray.direction.copy(UP).negate();
    this.ray.far = 12_000;
    const hit = this.ray.intersectObject(this.tiles.group, true)[0], near = this.guess();
    // a coarse piece of the globe can lie hundreds of metres beside the true ground: the map's own heights know better until the sharp one is here
    if (hit) { const h = 9000 - hit.distance; this.wanted = Math.abs(h - near) > DOUBT ? near : h; }
  }
  private guess() { return SEA + (this.map.queryTerrainElevation(this.map.getCenter()) ?? 0); }

  private draw = () => {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (!this.on) return;
    this.place();
    this.tiles.update();
    this.gl.render(this.scene, this.camera);
    if (!this.shown) this.first();
    const text = this.tiles.getAttributions().filter((a) => a.type === "string").map((a) => String(a.value)).join("; ");
    if (text !== this.credit) { this.credit = text; this.o.onCredit(text); }
  };

  /** Shows the world once its first picture is whole. */
  private first() {
    const whole = this.tiles.visibleTiles.size > 0 && this.tiles.loadProgress > 0.98 && this.wanted !== null, now = performance.now();
    if (!whole) { this.steady = 0; return; }
    this.steady ||= now;
    if (now - this.steady < STEADY) { this.ask(); return; }
    this.shown = true;
    clearTimeout(this.giveUp);
    // from here on it sharpens, and the pieces around it come too: without them a quick move uncovers holes. Never switch loadAncestors on here:
    // a coarse level that is not loaded yet then counts as the one to show, and the whole picture goes until it has come (seen live, 2026-12-29)
    this.tiles.errorTarget = this.fine;
    this.tiles.loadSiblings = true;
    this.veil(true);
    this.o.onReady();
  }

  /** For checks in a browser: what is on the screen now. */
  get report() { let points = 0; this.tiles.group.traverse((x) => { points += (x as Mesh).geometry?.attributes.position?.count ?? 0; }); return { tiles: this.tiles.visibleTiles.size, points, ground: this.ground, progress: this.tiles.loadProgress }; }

  remove() {
    this.hide();
    clearTimeout(this.clock);
    this.size.disconnect();
    this.canvas.removeEventListener("webglcontextlost", this.fail);
    this.tiles.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss();
    this.canvas.remove();
  }
}
