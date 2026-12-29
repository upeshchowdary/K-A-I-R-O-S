/** Letters as light husks: each leaves on its own moment, tumbles in the wind and is gone. A pure function of scroll, plus a little live flutter. */
import { clamp01, ramp } from "../../lib/stage";

const rnd = (i: number, k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
export interface Letter { el: HTMLElement; sharp: HTMLElement; soft: HTMLElement; x: number; y: number; shown: string }

export function gather(root: HTMLElement): Letter[] {
  const b = root.getBoundingClientRect(); return [...root.querySelectorAll<HTMLElement>("[data-l]")].map((el) => { const was = el.style.transform; el.style.transform = "none"; const r = el.getBoundingClientRect(); el.style.transform = was; return { el, sharp: el.children[0] as HTMLElement, soft: el.children[1] as HTMLElement, x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2, shown: "" }; });
}

/** `out`: 0 in place, 1 blown clear to the right. `inn`: 1 still far to the left, 0 arrived. */
export function blow(list: Letter[], out: number, inn: number, t: number, wind: number, W: number, H: number, left: number, hand: { x: number; y: number; vx: number; vy: number }, top: number) {
  const n = list.length;
  list.forEach((l, i) => {
    const r = (k: number) => rnd(i + 3, k); const way = inn > 0 ? -1 : 1; const along = l.x / W;
    // the far end of the line goes first; no two letters agree on the moment
    const lag = inn > 0 ? (1 - along) * 0.30 + r(1) * 0.16 : (1 - along) * 0.34 + r(1) * 0.22; const v = inn > 0 ? 1 - clamp01((1 - inn - lag) / 0.54) : clamp01((out - lag) / 0.44);
    let x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, o = 1, blur = 0;
    if (v > 0) {
      const s = v, go = s * s * (0.42 + 0.58 * s), loose = Math.min(1, s * 3.2), w = r(2) * 6.283 + s * (7 + 6 * r(3)) + t * (1.6 + r(4) * 1.4) * loose, slip = Math.sin(w); const far = way > 0 ? W - left - l.x + W * 0.16 : l.x + left + W * 0.16;
      x = way * far * go * (0.86 + 0.42 * r(5)) + slip * 14 * loose; y = -H * (0.05 + 0.13 * r(6)) * Math.sin(Math.min(1, s * 1.5) * 1.5708) + H * (r(7) - 0.32) * 0.42 * s * s + Math.cos(w * 0.5) * H * 0.028 * loose; z = (r(8) - 0.42) * 760 * s;
      rx = slip * 62 * loose + (r(9) - 0.5) * 420 * s; ry = Math.cos(w * 0.7) * 48 * loose + (r(10) - 0.5) * 380 * s; rz = (r(11) - 0.5) * 200 * s + slip * 14 * loose; o = 1 - ramp(s, 0.88, 1); blur = clamp01(Math.abs(z) / 330 + go * 0.55 - 0.12);
    } else if (wind > 0.02 && inn <= 0) { const k = wind * (0.35 + 0.65 * along) * (0.4 + 0.6 * r(12)); rx = Math.sin(t * (9 + 5 * r(4)) + r(2) * 6.283) * 9 * k; rz = Math.sin(t * (7 + 4 * r(5)) + r(3) * 6.283) * 1.6 * k; y = -Math.abs(rx) * 0.10; }
    // the reader's hand stirs the air
    const hx = hand.x - left - l.x - x, hy = hand.y - top - l.y - y, near = Math.exp(-(hx * hx + hy * hy) / (W * W * 0.011)), hv = Math.hypot(hand.vx, hand.vy); if (near * hv > 0.004) { x += hand.vx * near * 46; y -= hand.vy * near * 40; rx += hand.vy * near * 60; ry += hand.vx * near * 70; rz += hand.vx * near * 10; }
    const at = o < 0.004 ? "gone" : v === 0 && Math.abs(rx) + Math.abs(ry) + Math.abs(x) < 0.02 ? "" : `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${z.toFixed(1)}px) rotateZ(${rz.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg) rotateX(${rx.toFixed(1)}deg)`;
    // fading is done on the two looks themselves: on the letter around them it would be a picture of its own, every frame
    const gone = at === "gone", a = gone ? "0" : (o * (1 - blur)).toFixed(3), b = gone ? "0" : (o * blur).toFixed(3), key = `${at} ${a} ${b}`; if (key === l.shown) return; l.shown = key; l.el.style.transform = gone ? "translate3d(0,-300vh,0)" : at; l.sharp.style.opacity = a; l.soft.style.opacity = b;
  }); return n;
}
