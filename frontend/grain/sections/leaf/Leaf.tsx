"use client";
import { useEffect, useRef, useState } from "react";
import { LEAF_SAMPLES } from "@/lib/demo/eye";
import { Frames, decodePieces, lay, pixels, type Pieces } from "@/grain/lib/frames";
import { filmRatio, clamp01, gsap, mix, ramp, settle, settled, useNear, useStage, useStill, useUpright } from "@/grain/lib/stage";
import { Stops } from "@/grain/ui";
import { STOPS, read, type Reading } from "./look";
import s from "./leaf.module.css";

const N = 30, REST = "0.57 0.92"; const FILM = [0.02, 0.36] as const, PHONE = [0.34, 0.50] as const, ZOOM = { wide: 2.7, tall: 2.3 };
const frame = (set: string, i: number) => `/grain/leaf/${set}/${String(i).padStart(3, "0")}.avif`;
const blast = LEAF_SAMPLES.blast!, healthy = LEAF_SAMPLES.healthy!, unsure = LEAF_SAMPLES.unsure!;
/** What Eye answers. The advice is the app's own sample advice for rice blast, a healthy leaf and a doubtful photo. */
const SAYS: Record<Reading, { title: string; line: string; next: string }> = {
  blast: { title: "Likely blast", line: "Spots shaped like an eye: grey centre, brown edge.", next: blast.steps[0]!.en },
  healthy: { title: healthy.guesses[0]!.name.en, line: "Nothing to spray.", next: "Look again in 5 to 7 days." },
  unsure: { title: "Not sure", line: "Move closer to one leaf.", next: unsure.steps[1]!.en },
  none: { title: "No leaf in view", line: "Hold the phone over one leaf.", next: "" },
};

/** The map of what is under the glass, rendered with the plate, for a browser whose workers cannot draw. */
const readHere = async (src: string) => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext("2d", { willReadFrequently: true })!; x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, c.height); };

/**
 * From the satellite's thin field down to one leaf of it. The mist of the last scene opens on the crop from above; a phone slides over it,
 * and its screen is a true magnifier of what lies beneath. It visits a clean blade and a sick one by itself, then belongs to the reader's hand.
 */
export function Leaf() {
  const root = useRef<HTMLElement>(null), pin = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), plate = useRef<HTMLImageElement>(null), phone = useRef<HTMLDivElement>(null), inner = useRef<HTMLCanvasElement>(null), near = useRef<HTMLDivElement>(null), far = useRef<HTMLDivElement>(null), words = useRef<HTMLDivElement>(null), veil = useRef<HTMLDivElement>(null);
  const st = useRef({ p: 0, on: false, dirty: true, f: 0, x: 0.62, y: 0.5, tx: 0.62, ty: 0.5, held: false, asked: 0, rolled: 0, heldAt: 0 }); const still = useStill(), small = useUpright(); const set = small ? "tall" : "wide";
  const [says, setSays] = useState<Reading>("healthy"); const map = useRef<Pick<ImageData, "data" | "width" | "height"> | null>(null);
  useStage(root, (p, on) => { const k = st.current; k.p = p; k.on = on; k.dirty = true; k.rolled = performance.now(); if (p < 0.46 || (k.held && Math.abs(p - k.heldAt) > 0.03)) k.held = false; });

  useNear(root);

  useEffect(() => {
    const box = pin.current, cv = canvas.current, ph = phone.current, img = inner.current; const pen = img?.getContext("2d", { alpha: false }) ?? null; if (!box || !ph || !img || !pen || !settled({ upright: small, still })) return; let big: Pieces | null = null, open = false, dead = false; const k = st.current; const ctx = cv?.getContext("2d", { alpha: false }) ?? null; let film: Frames | null = null; const z = ZOOM[set]; const stops = STOPS[set]; let was: Reading | "" = "", awake = false;
    const io = new IntersectionObserver(([e]) => { if (!e?.isIntersecting) return; io.disconnect(); if (plate.current) plate.current.loading = "eager"; map.current = null; void pixels(`/grain/leaf/look-${set}.png`).catch(() => readHere(`/grain/leaf/look-${set}.png`)).then((m) => { if (!dead) { map.current = m; k.dirty = true; } }, () => {}); void decodePieces(`/grain/leaf/plate-${set}.avif`).then((b) => { if (dead) b.b.forEach((g) => g.close()); else { big = b; k.dirty = true; } }, () => {}); if (!film && !still) { film = new Frames({ urls: Array.from({ length: N }, (_, i) => frame(set, i)), keep: small ? 3 : 5, onFrame: () => { k.dirty = true; } }); } }, { rootMargin: "200% 0px" }); io.observe(root.current!);
    let W = 1, H = 1, pw = 1, phh = 1, iw = 1, ih = 1, ox = 0, oy = 0;
    const size = () => { W = box.clientWidth; H = box.clientHeight; pw = ph.offsetWidth; phh = ph.offsetHeight; const a = small ? 2304 / 4096 : 4608 / 2880, sc = Math.max(W / a, H); ih = sc; iw = sc * a; ox = Math.max(W - iw, Math.min((W - iw) / 2, W - pw * 0.62 - stops.at(-1)![0] * iw)); oy = small ? (H - ih) / 2 : Math.max(H - ih, Math.min(0, H / 2 - ((stops[0]![1] + stops.at(-1)![1]) / 2) * ih)); /* both leaves are near the middle, so the phone over them is never cut off */ if (plate.current) plate.current.style.objectPosition = `${ox}px ${oy}px`; const dp = Math.min(devicePixelRatio, 2); img.width = Math.round(pw * 0.818 * dp); img.height = Math.round(phh * 0.9 * dp); if (cv) { const d = small ? filmRatio(W, H, 864, 1536) : filmRatio(W, H, 1920, 1200); cv.width = Math.round(W * d); cv.height = Math.round(H * d); } k.dirty = true; };
    const ro = new ResizeObserver(size); ro.observe(box); size();
    const at = (e: PointerEvent) => { const r = box.getBoundingClientRect(); return [(e.clientX - r.left) / W, (e.clientY - r.top) / H] as const; };
    const move = (e: PointerEvent) => { if (k.p < 0.5 && !still) return; if (e.pointerType !== "mouse" && !(e.buttons & 1)) return; if (e.pointerType === "mouse" && performance.now() - k.rolled < 350) return; /* a hand that only turns the wheel is not taking the phone */ k.heldAt = k.p; const [x, y] = at(e); k.held = true; k.tx = x; k.ty = y; k.dirty = true; };
    const key = (e: KeyboardEvent) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); k.held = true; k.tx = clamp01(k.tx + d[0]! * 0.04); k.ty = clamp01(k.ty + d[1]! * 0.05); k.dirty = true; };
    box.addEventListener("pointermove", move); box.addEventListener("pointerdown", move); ph.addEventListener("keydown", key);
    const tick = (_: number, ms: number) => {
      if (!k.on && !still) { if (awake) { awake = false; film?.sleep(); } return; } awake = true; const p = still ? 1 : k.p; let busy = false; if (!still && (k.dirty || open !== p > 0)) { open = p > 0; box.style.opacity = open ? "1" : "0"; box.style.pointerEvents = p > 0.3 ? "auto" : "none"; }
      const to = clamp01((p - FILM[0]) / (FILM[1] - FILM[0])) * (N - 1), d = to - k.f; k.f = Math.abs(d) < 0.02 ? to : k.f + d * settle(ms, 14); if (k.f !== to) busy = true;
      if (!k.held && !still) { const q = clamp01((p - 0.50) / 0.42) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(q)), t = ramp(q - i, 0.34, 0.80), a = stops[i]!, b = stops[i + 1]!; k.tx = (ox + mix(a[0], b[0], t) * iw) / W; k.ty = (oy + mix(a[1], b[1], t) * ih) / H; }
      const dx = k.tx - k.x, dy = k.ty - k.y; if (Math.abs(dx) + Math.abs(dy) > 0.0004) { const follow = settle(ms, 55); k.x += dx * follow; k.y += dy * follow; busy = true; }
      if (!k.dirty && !busy) return; k.dirty = busy;
      if (film && ctx && cv && p < FILM[1] + 0.05) { film.seek(k.f); const g = film.near(k.f); if (g) { const zc = Math.max(cv.width / g.b.width, cv.height / g.b.height), w = g.b.width * zc, h = g.b.height * zc; ctx.drawImage(g.b, (ox / W) * cv.width, small ? (cv.height - h) / 2 : (oy / H) * cv.height, w, h); } }
      if (cv) cv.style.opacity = still ? "0" : (1 - ramp(p, FILM[1] - 0.015, FILM[1] + 0.02)).toFixed(3);
      // two banks of mist, passed one after the other on the way down
      const m = (e: HTMLDivElement | null, a: number, b: number, s0: number, s1: number) => { if (!e) return; const t = clamp01((p - a) / (b - a)); e.style.transform = `scale(${mix(s0, s1, t * t).toFixed(3)})`; e.style.opacity = (1 - ramp(t, 0.35, 1)).toFixed(3); e.style.visibility = t >= 1 || still ? "hidden" : "visible"; };
      m(far.current, 0, 0.22, 1, 2.6); m(near.current, 0, 0.30, 1.1, 5); if (veil.current) { veil.current.style.opacity = still ? "0" : (1 - ramp(p, 0, 0.06)).toFixed(3); }
      // the phone comes in from below, lies flat over the crop, and what is under its middle fills its screen
      const inn = still ? 1 : ramp(p, PHONE[0], PHONE[1]); const cx = k.x * W, cy = mix(H + phh * 0.62, k.y * H, inn), turn = mix(16, 0, inn) + (still ? 0 : dx * 26);
      const px = inn === 1 ? Math.max(pw * 0.42, Math.min(cx, W - pw * 0.55)) : cx, py = inn === 1 ? Math.max(phh * 0.3, Math.min(cy, H - phh * (small ? 0.53 : 0.36))) : cy; /* it never leaves the picture */ ph.style.transform = `translate3d(${(px - pw / 2).toFixed(1)}px,${(py - phh / 2).toFixed(1)}px,0) rotate(${turn.toFixed(2)}deg)`; ph.style.visibility = inn > 0 ? "visible" : "hidden";
      const u = (cx - ox) / iw, v = (cy - oy) / ih; // only what is under the glass is drawn, from the pieces it lies on: a phone never has to hold the whole picture in its graphics chip
      if (big && inn > 0) { const q = (big.width / (iw * z)) * ((pw * 0.818) / img.width); pen.fillStyle = "#070d06"; pen.fillRect(0, 0, img.width, img.height); pen.imageSmoothingQuality = busy ? "low" : "high"; lay(pen, big, u * big.width - img.width * q * 0.5, v * big.height - img.height * q * 0.39, q); }
      if (words.current && !still) { const o = ramp(p, 0.40, 0.47); words.current.style.opacity = o.toFixed(3); words.current.style.transform = `translate3d(0,${(28 * (1 - o)).toFixed(1)}px,0)`; }
      const r = map.current && inn > 0.9 ? read(map.current, u, v, set) : null; if (r && r !== was) { was = r; setSays(r); }
    };
    gsap.ticker.add(tick);
    return () => { dead = true; big?.b.forEach((g) => g.close()); gsap.ticker.remove(tick); io.disconnect(); ro.disconnect(); film?.dispose(); box.removeEventListener("pointermove", move); box.removeEventListener("pointerdown", move); ph.removeEventListener("keydown", key); };
  }, [still, small, set]);

  const now = SAYS[says]; const src = frame(set, N - 1);                                     // the ground; the large plate is only ever read by the phone
  return (
    <section ref={root} id="leaf" data-rest={REST} className={`g-stage ${s.leaf}`} data-still={still || undefined} aria-labelledby="leaf-h">
      <div ref={pin} className={`g-pin ${s.pin}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={plate} key={src} src={src} alt="A paddy crop seen from straight above. Some blades carry eye-shaped spots of rice blast." className={s.plate} loading="lazy" decoding="async" />
        <canvas ref={canvas} className={s.film} aria-hidden="true" /><div className={s.shade} aria-hidden="true" />
        <div ref={words} className={s.words}>
          <h2 id="leaf-h" className="g-title">Then go and look at one leaf.</h2>
          <p className="g-lead">Eye names the crop, the likely problem and what to do. When it isn&rsquo;t sure, it says so.</p>
          <p className={s.hint}>Move the phone over the crop.</p>
        </div>
        <div ref={phone} className={s.phone} tabIndex={0} role="group" aria-label="A phone held over the crop. Use the arrow keys to move it.">
          <div className={s.shadow} aria-hidden="true" />
          <div className={s.screen}>
            <canvas ref={inner} aria-hidden="true" />
            <span className={s.mark} data-says={says} aria-hidden="true" />
            <div className={s.sheet} aria-live="polite"><strong>{now.title}</strong><span>{now.line}</span>{now.next ? <span className={s.next}>{now.next}</span> : null}<span className="g-status" data-kind="sample">Sample reading</span></div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={s.body} src="/grain/leaf/phone.webp" alt="" loading="lazy" draggable={false} />
        </div>
        <div ref={far} className={s.mist} aria-hidden="true" /><div ref={near} className={`${s.mist} ${s.nearer}`} aria-hidden="true" /><div ref={veil} className={s.veil} aria-hidden="true" />
      </div>
      {still ? null : <Stops at={REST} />}
    </section>
  );
}
