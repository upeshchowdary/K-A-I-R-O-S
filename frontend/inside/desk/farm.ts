/**
 * The farm drawn in living rows. The four fields have their recorded shapes; every plant stands for ten square metres,
 * its height is how far the crop has grown, its colour is its state, and it leans with the wind that is blowing now.
 * Plants, palms and ground are pictures of the overview's own 3D crop (asset-pipeline/grain/stamps.py), all lit by one low
 * sun from the upper left: every shadow here falls to the lower right.
 */
import { CONTEXT_PLOTS, FIELD_GEOMETRY } from "@/lib/demo/geo.generated";

export type Crop = "growing" | "ready" | "rest";
export interface Plot { id: string; crop: Crop; grown: number; wet: boolean }
type P = [number, number];
const RING = (id: string) => (FIELD_GEOMETRY as Record<string, { localRing: readonly (readonly [number, number])[] }>)[id]?.localRing as P[] | undefined;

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

const LEANS = 15, KINDS = 4, LIGHTS = 3;
/** How the rendered pictures relate to a plant: a cell is `wide` by `high` plant-heights, and the plant stands `foot` plant-heights above its lower edge. */
const CELL: Record<Crop, { wide: number; high: number; foot: number }> = { growing: { wide: 2.7, high: 1.836, foot: 0.432 }, ready: { wide: 2.15, high: 1.462, foot: 0.344 }, rest: { wide: 5.2, high: 5.2, foot: 1.77 } };
const ROOM = 1.3; // a stamp is this much wider than the picture, so a plant can lean without being cut
const PALM = { high: 1.24, foot: 0.06, kinds: 3 };
const GROUNDS = ["dry", "mud", "water"] as const;
export type Pictures = Record<Crop | "palm" | (typeof GROUNDS)[number], HTMLImageElement>;
let asked: Promise<Pictures> | null = null;
/** The rendered plants and ground, fetched once for every drawing on the site. A failed fetch is tried again by the next drawing. */
export function pictures(): Promise<Pictures> {
  asked ??= Promise.all([...(["growing", "ready", "rest", "palm"] as const), ...GROUNDS].map(async (k) => { const i = new Image(); i.src = `/grain/farm/${k}.webp`; await i.decode(); return [k, i] as const; }))
    .then((all) => Object.fromEntries(all) as Pictures).catch((e: unknown) => { asked = null; throw e; });
  return asked;
}

const sheet = (w: number, h: number) => { const v = document.createElement("canvas"); v.width = Math.max(1, Math.ceil(w)); v.height = Math.max(1, Math.ceil(h)); const c = v.getContext("2d")!; c.imageSmoothingQuality = "high"; return [v, c] as const; };
export type Stamps = Partial<Record<Crop, { img: HTMLCanvasElement; w: number; h: number; leans: number }>> & { palms: { img: HTMLCanvasElement; shade: HTMLCanvasElement }[]; pics: Pictures };
/** True while the page is being scrolled. A drawing that rests then costs the graphics chip nothing, and the scroll has all of it. */
let moved = -1e9; if (typeof window !== "undefined") window.addEventListener("scroll", () => { moved = performance.now(); }, { passive: true, capture: true });
export const scrolling = () => performance.now() - moved < 140;
/** Draws, and says how long to rest until the next drawing: where one drawing takes long, on a weak computer, half as many leave the page free for the hand. */
export const paced = (slow: boolean) => { let cost = 0; return (draw: () => void) => { const t = performance.now(); draw(); cost += (performance.now() - t - cost) * 0.12; return slow || cost > 5 ? 30 : 15; }; };
/** Lets the page answer a hand or draw a frame before going on. */
const breathe = () => { const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler; return s?.yield ? s.yield() : new Promise<void>((r) => setTimeout(r)); };
/**
 * Every way a plant can stand, drawn once: four plants, each bent from hard left to hard right, in three lights. The field is then planted with these stamps,
 * which costs almost nothing a frame. Cutting them is done in small pieces, so the page never stands still for it; null when `alive` says nobody waits any more.
 */
export async function cutStamps(farm: Farm, dense: number, pics: Pictures, alive: () => boolean = () => true, poses = LEANS): Promise<Stamps | null> {
  const out = { pics } as Stamps;
  for (const crop of ["growing", "ready", "rest"] as const) {
    const here = farm.fields.filter((f) => f.crop === crop); if (!here.length) continue;
    const cell = CELL[crop], pic = pics[crop], pw = pic.naturalWidth / KINDS, leans = crop === "rest" ? 1 : poses;
    const tallest = Math.max(1, ...here.flatMap((f) => f.plants.map((q) => q.h))), unit = tallest * dense;
    const w = Math.ceil(unit * cell.wide * ROOM), h = Math.ceil(unit * cell.high), iw = unit * cell.wide, foot = h - unit * cell.foot;
    const [img, c] = sheet(w * leans, h * KINDS * LIGHTS);
    for (let kind = 0; kind < KINDS; kind += 1) {
      const [flat, f] = sheet(iw, h); f.drawImage(pic, pw * kind, 0, pw, pic.naturalHeight, 0, 0, iw, h);
      for (let l = 0; l < leans; l += 1) {
        const lean = leans === 1 ? 0 : (l / (leans - 1)) * 2 - 1, x0 = w * l + (w - iw) / 2, bow = 1 - Math.abs(lean) * 0.16;
        // the plant is bent like a bow: its foot stays, its tip goes furthest and a little lower
        for (let y = 0; y < h; y += 2) { const from = y < foot ? foot - (foot - y) / bow : y; if (from < 0) continue; const up = Math.max(0, (foot - from) / unit); c.drawImage(flat, 0, from, flat.width, Math.min(2 / bow, h - from), x0 + lean * unit * 0.62 * up ** 1.7, h * kind + y, iw, 2); }
        if (l % 4 === 3) { await breathe(); if (!alive()) return null; }
      }
    }
    // the same plants again in brighter light, a whole sheet at a time
    const band = h * KINDS; for (let light = 1; light < LIGHTS; light += 1) { c.globalAlpha = 1; c.drawImage(img, 0, 0, img.width, band, 0, band * light, img.width, band); c.globalCompositeOperation = "lighter"; c.globalAlpha = light * 0.17; c.drawImage(img, 0, 0, img.width, band, 0, band * light, img.width, band); c.globalCompositeOperation = "source-over"; } c.globalAlpha = 1;
    out[crop] = { img, w: w / unit, h: h / unit, leans }; await breathe(); if (!alive()) return null;
  }
  const tall = Math.max(1, ...farm.palms.map((p) => p.h)) * dense * PALM.high, pw = pics.palm.naturalWidth / PALM.kinds, ph = pics.palm.naturalHeight;
  out.palms = farm.palms.length ? Array.from({ length: PALM.kinds }, (_, i) => {
    const [img, c] = sheet((tall * pw) / ph, tall); c.drawImage(pics.palm, pw * i, 0, pw, ph, 0, 0, img.width, img.height);
    const [shade, s] = sheet(img.width / 2, img.height / 2); s.drawImage(img, 0, 0, shade.width, shade.height); s.globalCompositeOperation = "source-in"; s.fillStyle = "#1a1a10"; s.fillRect(0, 0, shade.width, shade.height);
    return { img, shade };
  }) : [];
  return out;
}

/** One step across the canal, whichever way it runs: towards the side the low sun does not reach. */
const across = (farm: Farm): P => { const [[ax, ay], [bx, by]] = farm.canal, d = Math.hypot(bx - ax, by - ay) || 1, n: P = [(by - ay) / d, (ax - bx) / d]; return n[0] + n[1] < 0 ? [-n[0], -n[1]] : n; };
/** The ground: neighbours, the canal and the four fields as cut pieces of land. It never moves, so it is painted only when something about it changes. */
export function drawGround(c: CanvasRenderingContext2D, farm: Farm, o: { w: number; h: number; hot: string | null }, pics: Pictures) {
  c.clearRect(0, 0, o.w, o.h);
  c.lineCap = "round"; c.lineJoin = "round";
  const trace = (r: readonly P[], dy = 0, dx = 0) => { c.beginPath(); r.forEach(([x, y], i) => (i ? c.lineTo(x + dx, y + dy) : c.moveTo(x + dx, y + dy))); c.closePath(); };
  // one picture of ground, turned over at its edges so that no seam shows, at about the plants' own enlargement
  const lay = (k: (typeof GROUNDS)[number]) => { const i = pics[k], W = i.naturalWidth, H = i.naturalHeight, [t, x] = sheet(W * 2, H * 2); for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) { x.setTransform(sx, 0, 0, sy, sx < 0 ? W * 2 : 0, sy < 0 ? H * 2 : 0); x.drawImage(i, 0, 0); } const p = c.createPattern(t, "repeat")!; p.setTransform(new DOMMatrix().scale((farm.k * 62) / W)); return p; };
  const floor = { dry: lay("dry"), mud: lay("mud"), water: lay("water") };
  c.strokeStyle = "#dfe7e2"; c.lineWidth = 1; c.fillStyle = "#f4f7f4";
  for (const r of farm.others) { trace(r); c.fill(); c.stroke(); }
  const wide = Math.max(4, 2.4 * farm.k), run = () => { c.beginPath(); c.moveTo(...farm.canal[0]); c.lineTo(...farm.canal[1]); };
  // two earth banks, deep water between them, and the sky lying on the side away from the sun
  run(); c.strokeStyle = "#8f8658"; c.lineWidth = wide + Math.max(4, farm.k * 1.5); c.stroke(); run(); c.strokeStyle = "#b9ae7c"; c.lineWidth = wide + Math.max(2, farm.k * 0.7); c.stroke(); run(); c.strokeStyle = "#35555a"; c.lineWidth = wide; c.stroke();
  const side = across(farm); c.save(); c.translate(side[0] * wide * 0.16, side[1] * wide * 0.16); run(); c.strokeStyle = "#5d8488"; c.lineWidth = wide * 0.5; c.stroke(); c.restore();
  const deep = Math.max(5, Math.min(13, farm.k * 1.9)), bund = Math.max(2, farm.k * 0.85);
  for (const f of farm.fields) {
    // the shadow of the piece and of the crop on it, thrown to the lower right by the low sun
    c.save(); c.shadowColor = "rgb(24 34 22 / .34)"; c.shadowBlur = 26; c.shadowOffsetX = 12 * (c.getTransform().a || 1); c.shadowOffsetY = 14 * (c.getTransform().a || 1); trace(f.ring, deep); c.fillStyle = "#5b4631"; c.fill(); c.restore();
    for (let y = deep; y > 0; y -= 1) { trace(f.ring, y); c.fillStyle = `color-mix(in srgb, #8b6f4e, #3d2d1e ${Math.round((1 - y / deep) * 70)}%)`; c.fill(); }
    trace(f.ring); c.fillStyle = f.wet ? floor.water : f.crop === "rest" ? floor.dry : floor.mud; c.fill();
    const xs = f.ring.map((q) => q[0]), ys = f.ring.map((q) => q[1]), sun = c.createLinearGradient(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    sun.addColorStop(0, f.wet ? "rgb(255 246 224 / .42)" : "rgb(255 236 196 / .22)"); sun.addColorStop(0.5, "rgb(255 236 196 / 0)"); sun.addColorStop(1, "rgb(20 26 14 / .22)"); c.fillStyle = sun; c.fill();
    c.save(); trace(f.ring); c.clip(); c.strokeStyle = "#7d7a48"; c.lineWidth = bund * 2; c.stroke(); c.strokeStyle = "rgb(214 206 142 / .7)"; c.lineWidth = Math.max(1, bund * 0.5); c.stroke(); c.restore();
    if (o.hot === f.id) { trace(f.ring); c.strokeStyle = "#113f2a"; c.lineWidth = 2; c.stroke(); }
  }
}

/** The part that lives: light moving along the canal, and every plant leaning with the wind and away from the hand. */
export function drawPlants(c: CanvasRenderingContext2D, farm: Farm, stamps: Stamps, o: { w: number; h: number; t: number; grow: number; wind: number; hot: string | null; touch: P | null }) {
  c.clearRect(0, 0, o.w, o.h);
  // ripples: short glints of light at their own pace, never in step, so the water does not read as a marked road
  const side = across(farm); c.lineCap = "round"; for (const [off, speed, dash, a] of [[-0.22, 9, [3, 41, 7, 67], 0.5], [0.05, 13, [5, 83, 2, 37], 0.38], [0.27, 11, [8, 59, 3, 101], 0.55]] as const) { c.save(); c.translate(side[0] * off * 2.4 * farm.k, side[1] * off * 2.4 * farm.k); c.beginPath(); c.moveTo(...farm.canal[0]); c.lineTo(...farm.canal[1]); c.strokeStyle = `rgb(255 250 232 / ${a})`; c.lineWidth = Math.max(0.7, farm.k * 0.13); c.setLineDash([...dash]); c.lineDashOffset = -o.t * speed; c.stroke(); c.restore(); }
  const amp = Math.min(1, 0.25 + o.wind / 26) * 0.36;
  for (const f of farm.fields) {
    const st = stamps[f.crop]; if (!st) continue; const leans = st.leans, cw = st.img.width / leans, ch = st.img.height / (KINDS * LIGHTS), foot = CELL[f.crop].foot;
    c.globalAlpha = o.hot !== null && o.hot !== f.id ? 0.34 : 1;
    for (const p of f.plants) {
      const up = Math.min(1, Math.max(0, o.grow * 1.9 - p.far));
      if (!up) continue;
      const h = p.h * (1 - (1 - up) ** 3);
      let lean = (Math.sin(o.t * 1.25 + p.x * 0.017 + p.y * 0.03) * 0.62 + Math.sin(o.t * 2.3 + p.x * 0.05 + p.s * 5) * 0.38) * amp;
      if (o.touch) { const dx = p.x - o.touch[0], d = Math.hypot(dx, (p.y - o.touch[1]) * 1.7); if (d < 78) lean += (dx >= 0 ? 1 : -1) * (1 - d / 78) ** 1.4 * 1.05; }
      const l = Math.round(((Math.max(-1, Math.min(1, lean)) + 1) / 2) * (leans - 1));
      // gusts run over the crop as bands of light, a little ragged at their edges
      const gust = Math.sin(o.t * 0.95 - p.x * 0.013 - p.y * 0.021) * 0.5 + 0.5, light = f.crop === "rest" ? 0 : Math.max(0, Math.min(LIGHTS - 1, Math.floor((gust ** 2.2 + (p.s - 0.5) * 0.22) * LIGHTS)));
      c.drawImage(st.img, l * cw, ((Math.floor(p.s * 97) % KINDS) + light * KINDS) * ch, cw, ch, p.x - (h * st.w) / 2, p.y - h * (st.h - foot), h * st.w, h * st.h);
    }
  }
  const dim = o.hot !== null && o.hot !== "fld-palm" ? 0.34 : 1;
  for (const pass of ["shade", "img"] as const) farm.palms.forEach((p, i) => {
    const up = Math.min(1, Math.max(0, o.grow * 1.3 - 0.25 - p.s * 0.2)), pic = stamps.palms[i % stamps.palms.length]?.[pass]; if (!up || !pic) return;
    const h = p.h * PALM.high * (1 - (1 - up) ** 3), w = (h * pic.width) / pic.height, sway = Math.sin(o.t * 0.8 + p.s * 9) * amp * 0.07;
    c.save(); c.translate(p.x, p.y); if (pass === "shade") { c.globalAlpha = 0.3 * dim; c.transform(1, 0, -0.95 - sway, -0.3, 0, 0); } else { c.globalAlpha = dim; c.transform(1, 0, -sway, 1, 0, 0); }
    c.drawImage(pic, -w / 2, -h * (1 - PALM.foot), w, h); c.restore();
  });
  c.globalAlpha = 1;
}
