/**
 * Imperative in-depth headline (story mode): rasterised once by the browser's text engine (the
 * self-hosted Bodoni Moda loaded by the root layout) into a mipmapped texture on a plane placed at the
 * analysed title depth, so it is depth-tested, defocused and hazed like the scene around it.
 */
import * as THREE from "three";
import type { SceneAssets } from "./loadScene";
import type { ViewWindow } from "./view";

export class TitlePlane {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private base = new THREE.Color().setRGB(0.93, 0.91, 0.87, THREE.LinearSRGBColorSpace);
  private fog: THREE.Color;
  private dn: number;
  private key = "";

  constructor(private assets: SceneAssets, private text: string, private maxAniso: number) {
    const f = assets.analysis.fogColor;
    this.fog = new THREE.Color().setRGB(f[0], f[1], f[2], THREE.LinearSRGBColorSpace);
    const j = assets.json;
    this.dn = Math.min(1, Math.max(0, Math.log(assets.analysis.title.z / j.depth.nearM) / Math.log(j.depth.farM / j.depth.nearM)));
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: true, toneMapped: false, color: this.base.clone() }));
    this.mesh.renderOrder = 3;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** (Re)layout for a view window and render height; text is re-rasterised only when they change. */
  layout(win: ViewWindow, rtH: number): void {
    const key = `${win.w.toFixed(0)}x${win.h.toFixed(0)}@${Math.round(rtH)}`;
    if (key === this.key) return;
    this.key = key;
    const j = this.assets.json, t = this.assets.analysis.title, z = t.z;
    const tanY = Math.tan((j.fovYDeg * Math.PI) / 360), tanX = tanY * (j.width / j.height);
    const winTanH = win.tan.yMax - win.tan.yMin, winTanW = win.tan.xMax - win.tan.xMin;
    const emTan = Math.min(0.085 * winTanH, 0.11 * winTanW), maxWTan = 0.86 * winTanW;
    const emPx = Math.min(320, Math.max(96, Math.round((emTan / winTanH) * Math.max(rtH, 1080) * 1.4)));
    const font = `500 ${emPx}px "Host Grotesk Variable", "Host Grotesk", system-ui, sans-serif`;
    const uC = (win.x + win.w / 2) / win.fullW;
    const vC = (win.y + win.h * 0.16) / win.fullH;
    const draw = () => {
      const c = document.createElement("canvas"), ctx = c.getContext("2d")!;
      ctx.font = font;
      const maxW = (maxWTan / emTan) * emPx, lines: string[] = [];
      for (const word of this.text.split(/\s+/)) {
        const cur = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
        if (lines.length && ctx.measureText(cur).width <= maxW) lines[lines.length - 1] = cur; else lines.push(word);
      }
      const lh = emPx * 1.04, pad = Math.ceil(emPx * 0.25);
      const w = Math.min(4096, Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2));
      const h = Math.ceil(lines.length * lh + pad * 2);
      c.width = w; c.height = h;
      ctx.font = font; ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(6, 16, 10, 0.65)";
      ctx.shadowBlur = Math.max(6, Math.round(emPx * 0.22));
      ctx.shadowOffsetY = Math.max(2, Math.round(emPx * 0.04));
      if ("letterSpacing" in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${(-0.015 * emPx).toFixed(1)}px`;
      lines.forEach((l, i) => ctx.fillText(l, w / 2, pad + lh * (i + 0.5)));
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.maxAniso; tex.minFilter = THREE.LinearMipmapLinearFilter;
      this.mesh.material.map?.dispose();
      this.mesh.material.map = tex; this.mesh.material.needsUpdate = true;
      this.mesh.position.set((uC * 2 - 1) * tanX * z, (1 - vC * 2) * tanY * z, -z);
      this.mesh.scale.set((w / emPx) * emTan * z, (h / emPx) * emTan * z, 1);
    };
    document.fonts.load(font, this.text).then(draw, draw);
  }

  update(opacity: number, haze: number): void {
    const m = this.mesh.material;
    this.mesh.visible = opacity > 0.004 && !!m.map;
    m.opacity = opacity;
    const T = Math.exp(-haze * 0.75 * this.dn ** 3);
    m.color.copy(this.base).lerp(this.fog, 1 - T);
  }

  dispose(): void { this.mesh.material.map?.dispose(); this.mesh.material.dispose(); this.mesh.geometry.dispose(); }
}
