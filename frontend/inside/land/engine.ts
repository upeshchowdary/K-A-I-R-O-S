/** Draws the pieces: each field a slab of real ground that rises from the page, comes forward when it is pointed at, and grows when it is chosen. Draws only while something moves. */
import { inRing, type CutField, type Piece } from "./cut";
import { cutOut, type Layer } from "./photo";

export interface Where { /** page position of the piece's own zero point */ tx: number; ty: number; k: number }
export interface Look { hot: string | null; layer: Layer; day: Record<string, string | null> }
interface Art { f: CutField; from: Where; to: Where; seen: number; seenFrom: number; seenTo: number; up: number; lift: number; dim: number; img: HTMLCanvasElement | null; old: HTMLCanvasElement | null; mix: number; key: string; wait: number; failed: boolean }
const LONG_MS = 620, REST = 7, RISE = 8;
/** The same curve as cubic-bezier(.25, 1, .5, 1), which the names on the page follow. */
const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 4;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export class Cuts {
  private c: CanvasRenderingContext2D;
  private arts = new Map<string, Art>();
  private order: Art[] = [];
  private raf = 0; private last = 0; private start = 0; private began = 0;
  private w = 0; private h = 0; private dpr = 1; private gone = false;
  private look: Look = { hot: null, layer: "photo", day: {} };
  private metre: ((side: number) => string) | null = null;
  constructor(private cv: HTMLCanvasElement, private still: boolean, private tell: (failed: string[], waiting: boolean) => void) { this.c = cv.getContext("2d")!; }

  size(w: number, h: number) { this.dpr = Math.min(2, devicePixelRatio || 1); this.w = w; this.h = h; this.cv.width = Math.round(w * this.dpr); this.cv.height = Math.round(h * this.dpr); this.wake(); }
  /** Where every field belongs now. One without a place fades out. `metre` names the sides of a field that stands alone. */
  place(pieces: Piece[], at: Map<string, Where>, jump: boolean, metre: ((side: number) => string) | null) {
    const now = performance.now(), t = this.still ? 1 : ease((now - this.start) / LONG_MS), keep = new Set<string>();
    this.metre = metre;
    for (const p of pieces) for (const f of p.fields) {
      keep.add(f.id);
      const to = at.get(f.id), old = this.arts.get(f.id);
      if (!old) { const w = to ?? { tx: 0, ty: 0, k: 1 }; this.arts.set(f.id, { f, from: w, to: w, seen: to ? 1 : 0, seenFrom: to ? 1 : 0, seenTo: to ? 1 : 0, up: this.still ? 1 : 0, lift: 0, dim: 0, img: null, old: null, mix: 1, key: "", wait: this.arts.size, failed: false }); continue; }
      const here = { tx: mix(old.from.tx, old.to.tx, t), ty: mix(old.from.ty, old.to.ty, t), k: mix(old.from.k, old.to.k, t) };
      old.f = f; old.seenFrom = mix(old.seenFrom, old.seenTo, t); old.seenTo = to ? 1 : 0;
      // one that was out of sight appears where it belongs, it does not fly in
      old.from = jump || old.seenFrom < 0.02 ? to ?? here : here; old.to = to ?? here;
    }
    for (const id of [...this.arts.keys()]) if (!keep.has(id)) this.arts.delete(id);
    this.order = [...this.arts.values()].sort((a, b) => a.to.ty + (a.f.box.y + a.f.box.h) * a.to.k - (b.to.ty + (b.f.box.y + b.f.box.h) * b.to.k));
    this.start = jump || this.still ? now - LONG_MS : now; this.began ||= now;
    this.load(); this.wake();
  }
  show(look: Look) { this.look = look; this.load(); this.wake(); }
  under(x: number, y: number) { for (const a of [...this.order].reverse()) if (a.seenTo && inRing(a.f.ring, (x - a.to.tx) / a.to.k, (y - a.to.ty) / a.to.k)) return a.f.id; return null; }
  again() { for (const a of this.arts.values()) if (a.failed) { a.failed = false; a.key = ""; } this.load(); }
  stop() { this.gone = true; cancelAnimationFrame(this.raf); this.raf = 0; }

  private load() {
    const { layer, day } = this.look;
    for (const a of this.arts.values()) {
      if (!a.seenTo || (layer === "green" && !day[a.f.id])) continue;
      const dense = 2 ** (Math.ceil(Math.log2(Math.max(0.02, a.to.k * this.dpr)) * 2) / 2), key = [layer, layer === "green" ? day[a.f.id] : "", dense.toFixed(3), a.f.lnglat.join(";")].join("|");
      if (a.key === key) continue;
      a.key = key; a.failed = false;
      cutOut(a.f, dense, layer, day[a.f.id] ?? null).then((img) => { if (this.gone || a.key !== key) return; a.old = a.img; a.img = img; a.mix = this.still || !a.old ? 1 : 0; this.news(); this.wake(); }, () => { if (this.gone || a.key !== key) return; a.failed = true; this.news(); this.wake(); });
    }
    this.news();
  }
  private news() { const all = [...this.arts.values()].filter((a) => a.seenTo); this.tell(all.filter((a) => a.failed).map((a) => a.f.id), all.some((a) => !a.img && !a.failed)); }
  private wake() { if (!this.raf && !this.gone) { this.last = 0; this.raf = requestAnimationFrame(this.tick); } }

  private tick = (now: number) => {
    this.raf = 0;
    if (this.gone || !this.w) return;
    const dt = this.last ? Math.min(60, now - this.last) : 16, near = this.still ? 1 : 1 - Math.exp(-dt / 80), t = ease((now - this.start) / LONG_MS), c = this.c, hot = this.look.hot;
    this.last = now;
    let moving = now - this.start < LONG_MS;
    const to = (v: number, goal: number, by = near) => { const n = v + (goal - v) * by; if (Math.abs(goal - n) < 0.004) return goal; moving = true; return n; };
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, this.w, this.h); c.lineJoin = "round"; c.lineCap = "round";
    for (const a of this.order) {
      a.seen = mix(a.seenFrom, a.seenTo, t);
      if ((a.img || a.failed) && now - this.began > a.wait * 90) a.up = to(a.up, 1, this.still ? 1 : 1 - Math.exp(-dt / 190)); else if (a.up < 1 && (a.img || a.failed)) moving = true;
      a.lift = to(a.lift, hot === a.f.id ? 1 : 0); a.dim = to(a.dim, hot && hot !== a.f.id ? 1 : 0); a.mix = to(a.mix, 1, this.still ? 1 : 1 - Math.exp(-dt / 130));
      if (a.mix === 1) a.old = null;
      if (a.seen > 0.01) this.field(a, { tx: mix(a.from.tx, a.to.tx, t), ty: mix(a.from.ty, a.to.ty, t), k: mix(a.from.k, a.to.k, t) }, hot === a.f.id);
    }
    if (moving) this.raf = requestAnimationFrame(this.tick);
  };

  private field(a: Art, w: Where, hot: boolean) {
    const c = this.c, high = REST * a.up + RISE * a.lift, pts = a.f.ring.map(([x, y]) => [w.tx + x * w.k, w.ty + y * w.k] as const);
    const trace = (dy: number) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y + dy) : c.moveTo(x, y + dy))); c.closePath(); };
    c.save(); c.globalAlpha = a.seen;
    if (a.up < 1) { trace(0); c.fillStyle = "#e9efeb"; c.fill(); c.setLineDash([5, 5]); c.strokeStyle = "rgb(17 63 42 / .35)"; c.lineWidth = 1.25; c.stroke(); c.setLineDash([]); }
    if (a.up > 0.01) {
      c.globalAlpha = a.seen * Math.min(1, a.up * 1.6);
      c.save(); c.shadowColor = `rgb(17 40 28 / ${0.3 + a.lift * 0.08})`; c.shadowBlur = (16 + a.lift * 20) * this.dpr; c.shadowOffsetY = (7 + a.lift * 12) * this.dpr; trace(1); c.fillStyle = "#57452c"; c.fill(); c.restore();
      // the cut edge: dark earth below, the browner topsoil just under the crop
      c.lineWidth = 1;
      for (let d = 1; d <= Math.ceil(high); d += 1) { const y = 1 - Math.min(d, high), top = d / high; c.fillStyle = c.strokeStyle = top > 0.72 ? "#8d7149" : top > 0.4 ? "#755c39" : "#5e492d"; trace(y); c.fill(); c.stroke(); }
      const up = 1 - high, b = a.f.box, at = [w.tx + b.x * w.k, w.ty + b.y * w.k + up, b.w * w.k, b.h * w.k] as const;
      trace(up); c.fillStyle = "#d5ddd6"; c.fill();
      c.imageSmoothingQuality = "high";
      if (a.old && a.mix < 1) c.drawImage(a.old, ...at);
      if (a.img) { const g = c.globalAlpha; c.globalAlpha = g * a.mix; c.drawImage(a.img, ...at); c.globalAlpha = g; }
      if (a.dim > 0.01) { trace(up); c.fillStyle = `rgb(255 255 255 / ${a.dim * 0.46})`; c.fill(); }
      trace(up);
      if (hot || a.lift > 0.02) { c.strokeStyle = `rgb(11 42 27 / ${0.5 * a.lift})`; c.lineWidth = 5; c.stroke(); }
      c.strokeStyle = "rgb(255 255 255 / .85)"; c.lineWidth = 1.5; c.stroke();
      if (a.lift > 0.02) { c.strokeStyle = `rgb(255 207 92 / ${a.lift})`; c.lineWidth = 2.75; c.stroke(); }
      if (this.metre && a.seenTo) this.sides(pts.map(([x, y]) => [x, y + up] as const), a.f, a.up);
    }
    c.restore();
  }
  /** How long each side is, written along it on the outside. */
  private sides(p: (readonly [number, number])[], f: CutField, shown: number) {
    const c = this.c, turn = p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]!; return s + x * v - u * y; }, 0) > 0 ? 1 : -1;
    c.font = "600 12.5px 'Archivo Variable', Archivo, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#4b5a52"; c.globalAlpha *= shown;
    p.forEach(([x, y], i) => {
      const [u, v] = p[(i + 1) % p.length]!, dx = u - x, dy = v - y, long = Math.hypot(dx, dy), a = f.ring[i]!, b = f.ring[(i + 1) % f.ring.length]!, text = this.metre!(Math.hypot(b[0] - a[0], b[1] - a[1]));
      if (long < c.measureText(text).width + 22) return;
      const nx = (dy / long) * turn, ny = (-dx / long) * turn, off = 14 + Math.max(0, ny) * 9; let r = Math.atan2(dy, dx); if (r > Math.PI / 2 || r <= -Math.PI / 2) r += Math.PI;
      c.save(); c.translate((x + u) / 2 + nx * off, (y + v) / 2 + ny * off); c.rotate(r); c.fillText(text, 0, 0); c.restore();
    });
  }
}
