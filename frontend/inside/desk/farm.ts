/**
 * The farm drawn in living rows. The four fields have their recorded shapes; every plant stands for ten square metres,
 * its height is how far the crop has grown, its colour is its state, and it leans with the wind that is blowing now.
 */
import { CONTEXT_PLOTS, FIELD_GEOMETRY } from "@/lib/demo/geo.generated";

export type Crop = "growing" | "ready" | "rest";
export interface Plot { id: string; crop: Crop; grown: number; wet: boolean }
type P = [number, number];
const RING = (id: string) => (FIELD_GEOMETRY as Record<string, { localRing: readonly (readonly [number, number])[] }>)[id]?.localRing as P[] | undefined;
const INK: Record<Crop, string[]> = { growing: ["#1c7045", "#2f9560", "#55b57f"], ready: ["#b67a17", "#d99a28", "#efbd55"], rest: ["#c7b48c", "#d8c8a4", "#bda77b"] };
const SHINE: Record<Crop, string> = { growing: "#c9f2cf", ready: "#fff0bd", rest: "#f3ead4" }; // the light a gust turns up
const FLOOR: Record<Crop, string> = { growing: "#e3f1e6", ready: "#f8ecd0", rest: "#f1eadb" };

/** Wide screens look along the canal, phones look across it, so the farm always fills its frame. */
export const view = (tall: boolean) => (x: number, y: number): P => (tall ? [y - x * 0.2, -x * 0.56] : [x + y * 0.3, -y * 0.58]);
const inside = (r: P[], x: number, y: number) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i, i += 1) { const [xi, yi] = r[i]!, [xj, yj] = r[j]!; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const seeded = (n: number) => () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };

export function layFarm(plots: Plot[], box: { x: number; y: number; w: number; h: number }, tall: boolean) {
  const to = view(tall);
  const rings = plots.flatMap((p) => { const r = RING(p.id); return r ? [{ p, r }] : []; });
  const all = rings.flatMap(({ r }) => r.map(([x, y]) => to(x, y)));
  const lo = [Math.min(...all.map((a) => a[0])), Math.min(...all.map((a) => a[1]))] as P, hi = [Math.max(...all.map((a) => a[0])), Math.max(...all.map((a) => a[1]))] as P;
  const k = Math.min(box.w / (hi[0] - lo[0]), box.h / (hi[1] - lo[1]));
  const ox = box.x + (box.w - (hi[0] - lo[0]) * k) / 2 - lo[0] * k, oy = box.y + (box.h - (hi[1] - lo[1]) * k) / 2 - lo[1] * k;
  const at = (x: number, y: number): P => { const [a, b] = to(x, y); return [ox + a * k, oy + b * k]; };
  const fields = rings.map(({ p, r }) => {
    const rnd = seeded(p.id.length * 7919 + p.id.charCodeAt(4) * 31);
    const xs = r.map((a) => a[0]), ys = r.map((a) => a[1]);
    const plants: { x: number; y: number; h: number; s: number; far: number }[] = [];
    const gap = 3.16; // ten square metres a plant
    for (let y = Math.min(...ys) + gap / 2; y < Math.max(...ys); y += gap) for (let x = Math.min(...xs) + gap / 2; x < Math.max(...xs); x += gap) {
      const px = x + (rnd() - 0.5) * 0.9, py = y + (rnd() - 0.5) * 0.9;
      if (!inside(r, px, py)) continue;
      const [sx, sy] = at(px, py);
      plants.push({ x: sx, y: sy, h: (p.crop === "rest" ? 0.9 : p.crop === "ready" ? 6.2 : 1.8 + p.grown * 4) * k * (0.86 + rnd() * 0.28), s: rnd(), far: Math.hypot(px, py - 40) / 130 });
    }
    plants.sort((a, b) => a.y - b.y);
    const c = r.reduce<P>((a, v) => [a[0] + v[0] / r.length, a[1] + v[1] / r.length], [0, 0]);
    return { ...p, ring: r.map(([x, y]) => at(x, y)), plants, centre: at(...c), top: Math.max(0, ...plants.slice(0, 40).map((q) => q.h)) };
  }).sort((a, b) => Math.min(...a.ring.map((q) => q[1])) - Math.min(...b.ring.map((q) => q[1])));
  const others = (CONTEXT_PLOTS as unknown as { localRing: P[] }[]).filter((q) => { const m = q.localRing.reduce<P>((a, v) => [a[0] + v[0] / 4, a[1] + v[1] / 4], [0, 0]); return !rings.some(({ r }) => inside(r, m[0], m[1])); }).map((q) => q.localRing.map(([x, y]) => at(x, y)));
  // the palms that give the palm-row field its name, along its inner edge
  const palmy = RING("fld-palm"), inner = palmy && tall ? [palmy[0]!, palmy[1]!] : palmy ? [palmy[3]!, palmy[2]!] : null;
  const [from, till] = inner ?? [];
  const palms = from && till && plots.some((p) => p.id === "fld-palm") ? [0.06, 0.25, 0.43, 0.63, 0.8, 0.95].map((f, i) => { const [x, y] = at(from[0] + (till[0] - from[0]) * f, from[1] + (till[1] - from[1]) * f); return { x, y, h: (13.5 + ((i * 5) % 4)) * k, s: ((i * 37) % 10) / 10 }; }) : [];
  const canal = [at(1.6, -80), at(1.6, 260)] as const;
  return { fields, others, canal, palms, k, at };
}
export type Farm = ReturnType<typeof layFarm>;

const LEANS = 27, KINDS = 4, LIGHTS = 3, WIDE = 2.6, HIGH = 1.45; // a stamp is this many plant-heights wide and high
export type Stamps = Record<Crop, { img: HTMLCanvasElement; unit: number }>;
/** Every way a plant can stand, drawn once: a few different plants, each bent from hard left to hard right. The field is then planted with these stamps, which costs almost nothing a frame. */
export function cutStamps(farm: Farm, dense: number): Stamps {
  const out = {} as Stamps;
  for (const crop of ["growing", "ready", "rest"] as const) {
    const tallest = Math.max(1, ...farm.fields.filter((f) => f.crop === crop).flatMap((f) => f.plants.map((q) => q.h)));
    const unit = Math.ceil(tallest * dense), w = Math.ceil(unit * WIDE), h = Math.ceil(unit * HIGH);
    const img = document.createElement("canvas"); img.width = w * LEANS; img.height = h * KINDS * LIGHTS;
    const c = img.getContext("2d")!; c.lineCap = "round";
    const ripe = crop === "ready", blades = crop === "rest" ? 2 : ripe ? 5 : 6, line = Math.max(0.9, Math.min(1.7, farm.k * 0.36)) * dense;
    for (let row = 0; row < KINDS * LIGHTS; row += 1) {
      const kind = row % KINDS, light = Math.floor(row / KINDS) / (LIGHTS - 1);
      const rnd = seeded(kind * 911 + 17);
      const blade = Array.from({ length: blades }, (_, i) => ({ spread: (i / (blades - 1) - 0.5) * (ripe ? 0.85 : 1.05) + (rnd() - 0.5) * 0.12, tall: 0.86 + rnd() * 0.14, ink: INK[crop][Math.floor(rnd() * 3)]!, give: 0.85 + rnd() * 0.3 }));
      for (let l = 0; l < LEANS; l += 1) {
        const lean = (l / (LEANS - 1)) * 2 - 1, x0 = w * l + w / 2, y0 = h * (row + 1) - line;
        for (const b of blade) {
          const bh = unit * b.tall * (1 - Math.abs(b.spread) * 0.42) * (1 - Math.min(0.55, Math.abs(lean) * 0.42)), dx = b.spread * unit * 0.75 + lean * unit * 0.95 * b.give, bx = x0 + b.spread * 2 * dense, tx = x0 + dx, ty = y0 - bh;
          c.strokeStyle = light ? `color-mix(in srgb, ${b.ink}, ${SHINE[crop]} ${Math.round(light * 46)}%)` : b.ink; c.lineWidth = line; c.beginPath(); c.moveTo(bx, y0); c.quadraticCurveTo(x0 + b.spread * unit * 0.2 + lean * unit * 0.12, y0 - bh * 0.62, tx, ty); c.stroke();
          if (ripe) { const d = b.spread + lean >= 0 ? 1 : -1; c.lineWidth = Math.max(1.5, Math.min(3, farm.k * 0.66)) * dense; c.beginPath(); c.moveTo(tx, ty); c.quadraticCurveTo(tx + d * unit * 0.16, ty - unit * 0.03, tx + d * unit * 0.24, ty + unit * 0.17); c.stroke(); }
        }
      }
    }
    out[crop] = { img, unit };
  }
  return out;
}

/** The ground: neighbours, canal bed and the four floors. It never moves, so it is painted only when something about it changes. */
export function drawGround(c: CanvasRenderingContext2D, farm: Farm, o: { w: number; h: number; hot: string | null }) {
  c.clearRect(0, 0, o.w, o.h);
  c.lineCap = "round"; c.lineJoin = "round";
  const trace = (r: readonly P[], dy = 0) => { c.beginPath(); r.forEach(([x, y], i) => (i ? c.lineTo(x, y + dy) : c.moveTo(x, y + dy))); c.closePath(); };
  c.strokeStyle = "#dfe7e2"; c.lineWidth = 1; c.fillStyle = "#f4f7f4";
  for (const r of farm.others) { trace(r); c.fill(); c.stroke(); }
  c.beginPath(); c.moveTo(...farm.canal[0]); c.lineTo(...farm.canal[1]); c.strokeStyle = "#bfe0ee"; c.lineWidth = Math.max(4, 2.4 * farm.k); c.stroke();
  for (const f of farm.fields) {
    c.save(); c.shadowColor = "rgb(17 63 42 / .28)"; c.shadowBlur = 22; c.shadowOffsetY = 12; trace(f.ring, 5); c.fillStyle = "#cfc3a8"; c.fill(); c.restore();
    trace(f.ring); c.fillStyle = f.wet ? "#d3e9ee" : FLOOR[f.crop]; c.fill(); c.strokeStyle = o.hot === f.id ? "#113f2a" : "rgb(17 63 42 / .22)"; c.lineWidth = o.hot === f.id ? 2 : 1; c.stroke();
  }
}

/** The part that lives: water moving along the canal, and every plant leaning with the wind and away from the hand. */
export function drawPlants(c: CanvasRenderingContext2D, farm: Farm, stamps: Stamps, o: { w: number; h: number; t: number; grow: number; wind: number; hot: string | null; touch: P | null }) {
  c.clearRect(0, 0, o.w, o.h);
  c.beginPath(); c.moveTo(...farm.canal[0]); c.lineTo(...farm.canal[1]); c.strokeStyle = "#fff"; c.lineWidth = 1.5; c.lineCap = "round"; c.setLineDash([10, 22]); c.lineDashOffset = -o.t * 16; c.stroke(); c.setLineDash([]);
  const amp = Math.min(1, 0.25 + o.wind / 26) * 0.36;
  for (const f of farm.fields) {
    const { img, unit } = stamps[f.crop], cw = Math.ceil(unit * WIDE), ch = Math.ceil(unit * HIGH);
    c.globalAlpha = o.hot !== null && o.hot !== f.id ? 0.3 : 1;
    for (const p of f.plants) {
      const up = Math.min(1, Math.max(0, o.grow * 1.9 - p.far));
      if (!up) continue;
      const h = p.h * (1 - (1 - up) ** 3);
      let lean = f.crop === "rest" ? 0 : (Math.sin(o.t * 1.25 + p.x * 0.017 + p.y * 0.03) * 0.62 + Math.sin(o.t * 2.3 + p.x * 0.05 + p.s * 5) * 0.38) * amp;
      if (o.touch) { const dx = p.x - o.touch[0], d = Math.hypot(dx, (p.y - o.touch[1]) * 1.7); if (d < 78) lean += (dx >= 0 ? 1 : -1) * (1 - d / 78) ** 1.4 * 1.05; }
      const l = Math.round(((Math.max(-1, Math.min(1, lean)) + 1) / 2) * (LEANS - 1));
      // gusts run over the crop as bands of light, a little ragged at their edges
      const gust = Math.sin(o.t * 0.95 - p.x * 0.013 - p.y * 0.021) * 0.5 + 0.5, light = Math.min(LIGHTS - 1, Math.floor((gust ** 2.2 + (p.s - 0.5) * 0.22) * LIGHTS));
      const kind = (Math.floor(p.s * 97) % KINDS) + Math.max(0, light) * KINDS;
      c.drawImage(img, l * cw, kind * ch, cw, ch, p.x - (h * WIDE) / 2, p.y - h * HIGH, h * WIDE, h * HIGH);
    }
  }
  c.globalAlpha = o.hot !== null && o.hot !== "fld-palm" ? 0.3 : 1;
  for (const p of farm.palms) {
    const up = Math.min(1, Math.max(0, o.grow * 1.3 - 0.25 - p.s * 0.2)), H = p.h * (1 - (1 - up) ** 3); if (!up) continue;
    const sway = Math.sin(o.t * 0.8 + p.s * 9) * amp * H * 0.12, tx = p.x + (p.s - 0.5) * H * 0.16 + sway, ty = p.y - H;
    c.strokeStyle = "rgb(17 63 42 / .1)"; c.lineWidth = farm.k * 1.1; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + H * 0.5, p.y + H * 0.05); c.stroke();
    c.strokeStyle = "#8f7a5b"; c.lineWidth = Math.max(1.6, farm.k * 0.62); c.beginPath(); c.moveTo(p.x, p.y); c.quadraticCurveTo(p.x + (tx - p.x) * 0.2, p.y - H * 0.5, tx, ty); c.stroke();
    for (let i = 0; i < 11; i += 1) { const a = Math.PI * (0.93 + (i / 10) * 1.14), L = H * (0.36 + ((i * 7) % 5) * 0.022), ex = tx + Math.cos(a) * L + sway * 1.6, ey = ty + Math.sin(a) * L * 0.62 + L * 0.34; c.strokeStyle = i % 3 === 0 ? "#1c7045" : i % 3 === 1 ? "#2f9560" : "#57b27d"; c.lineWidth = Math.max(1.2, farm.k * 0.5); c.beginPath(); c.moveTo(tx, ty); c.quadraticCurveTo(tx + Math.cos(a) * L * 0.55, ty + Math.sin(a) * L * 0.75, ex, ey); c.stroke(); }
  }
  c.globalAlpha = 1;
}
