"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { MARKETS, priceSeries } from "@/lib/demo/markets";
import { SEASON, rupee } from "@/grain/lib/facts";
import { gsap, useStill } from "@/grain/lib/stage";
import s from "./market.module.css";

const W = 1200, H = 470, TOP = 26, BASE = 420, LO = 2300, HI = 2520;
const y = (r: number) => BASE - ((r - LO) / (HI - LO)) * (BASE - TOP);
const day = (d: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(d));
const short = (id: string) => MARKETS.find((m) => m.id === id)!.name.en.replace(" sample mandi", "");

/** Each reporting day is a stalk; its ear stands at that day's price. Moving along the field moves the selling day. */
export function Market() {
  const root = useRef<HTMLElement>(null); const field = useRef<SVGGElement>(null); const box = useRef<HTMLDivElement>(null); const still = useStill();
  const [mandi, setMandi] = useState("mkt-guntur");
  const days = useMemo(() => priceSeries(mandi).map((o, i, a) => ({ ...o, x: 34 + (i * (W - 68)) / (a.length - 1), rupees: (o.modal ?? 0) / 100, low: (o.min ?? 0) / 100, high: (o.max ?? 0) / 100 })), [mandi]);
  const open = days.map((d, i) => ({ d, i })).filter((o) => o.d.status === "reported");
  const best = open.reduce((a, b) => (b.d.rupees > a.d.rupees ? b : a)); const worst = open.reduce((a, b) => (b.d.rupees < a.d.rupees ? b : a));
  const [at, setAt] = useState(18); const here = open.reduce((a, b) => (Math.abs(b.i - at) < Math.abs(a.i - at) ? b : a)); const pick = here.d;
  const q = SEASON.quintals; const money = pick.rupees * q; const gap = best.d.rupees * q - money;

  useEffect(() => {
    if (still) return; const el = root.current; const g = field.current; if (!el || !g) return;
    const stalks = [...g.querySelectorAll<SVGGElement>("[data-stalk]")]; gsap.set(stalks, { scaleY: 0, transformOrigin: "50% 100%" });
    const io = new IntersectionObserver(([e]) => { if (!e?.isIntersecting) return; io.disconnect(); gsap.to(stalks, { scaleY: 1, duration: 1.1, ease: "power3.out", stagger: { each: 0.022, from: "start" } }); }, { threshold: 0.35 });
    io.observe(el.querySelector(`.${s.plot}`)!); return () => { io.disconnect(); gsap.set(stalks, { clearProps: "transform" }); };
  }, [still]);

  // the stalks lean away from the hand, as they would
  const lean = (px: number | null) => { if (still) return; field.current?.querySelectorAll<SVGGElement>("[data-stalk]").forEach((e) => { const d = px === null ? 999 : +e.dataset.x! - px; const r = Math.abs(d) < 130 ? Math.sign(d || 1) * 7 * Math.pow(1 - Math.abs(d) / 130, 2) * Math.min(1, Math.abs(d) / 16) : 0; e.style.rotate = `${r.toFixed(2)}deg`; }); };
  const move = (clientX: number) => { const r = box.current!.getBoundingClientRect(); const px = ((clientX - r.left) / r.width) * W; lean(px); setAt(Math.round(((px - 34) / (W - 68)) * (days.length - 1))); };

  return (
    <section ref={root} id="market" className={s.market} aria-labelledby="market-h">
      <div className={s.head}>
        <h2 id="market-h" className="g-title">Same paddy. Pick another day.</h2>
        <div className={s.read} aria-live="polite">
          <p><span>{q} quintals sold at {short(mandi)} on {day(pick.date)}</span><strong className="g-num">{rupee(money)}</strong></p>
          <p className={s.gap}>{gap < 1 ? "The best day of the five weeks." : <>{rupee(gap)} less than on {day(best.d.date)}.</>}</p>
        </div>
      </div>
      <div ref={box} className={s.plot} onPointerMove={(e) => { if (e.pointerType === "mouse" || e.buttons) move(e.clientX); }} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => lean(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Daily paddy price at ${short(mandi)}, sample data, from ${rupee(worst.d.rupees)} to ${rupee(best.d.rupees)} a quintal.`}>
          {[2350, 2400, 2450, 2500].map((r) => <g key={r} className={s.grid}><line x1="0" x2={W} y1={y(r)} y2={y(r)} /><text x="0" y={y(r) - 7}>{rupee(r)}</text></g>)}
          <g ref={field}>{days.map((d, i) => d.status !== "reported" ? null : (
            <g key={i} data-stalk data-x={d.x} data-on={i === here.i || undefined} className={s.stalk} style={{ transformOrigin: `${d.x}px ${BASE}px` }}>
              <path d={`M${d.x} ${BASE} C${d.x + 1.5} ${(BASE + y(d.rupees)) / 2} ${d.x - 1} ${y(d.rupees) + 40} ${d.x} ${y(d.rupees)}`} />
              {Array.from({ length: 7 }, (_, k) => { const yy = y(d.rupees) + k * 7.5; const side = k % 2 ? 1 : -1; return <ellipse key={k} cx={d.x + (k ? side * 3.4 : 0)} cy={yy} rx={k ? 2.5 : 2.3} ry="5.6" transform={`rotate(${k ? side * 24 : 0} ${d.x + (k ? side * 3.4 : 0)} ${yy})`} />; })}
            </g>))}</g>
          <line className={s.ground} x1="0" x2={W} y1={BASE} y2={BASE} />
          <g className={s.now} style={{ transform: `translateX(${pick.x}px)` }}><line y1={BASE} y2={BASE + 14} /><text y={BASE + 36} textAnchor={here.i < 3 ? "start" : here.i > days.length - 4 ? "end" : "middle"}>{day(pick.date)}, {rupee(pick.rupees)}</text></g>
        </svg>
        <input type="range" min={0} max={days.length - 1} value={here.i} aria-label="Selling day" aria-valuetext={`${day(pick.date)}, ${rupee(pick.rupees)} a quintal`} onChange={(e) => { const v = +e.target.value; const dir = v >= here.i ? 1 : -1; let k = v; while (days[k] && days[k]!.status !== "reported") k += dir; if (days[k]) setAt(k); }} />
      </div>
      <div className={s.foot}>
        <div role="group" aria-label="Mandi" className={s.mandis}>{MARKETS.map((m) => <button key={m.id} type="button" aria-pressed={m.id === mandi} onClick={() => setMandi(m.id)}>{short(m.id)}<span>{m.distanceKm} km</span></button>)}</div>
        <p><span className="g-status" data-kind="sample">Sample prices</span> The app reads the government&rsquo;s daily mandi report, adds transport and fees, and shows what reaches the farm.</p>
      </div>
    </section>
  );
}
