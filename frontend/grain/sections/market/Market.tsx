"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { MARKETS, priceSeries } from "@/lib/demo/markets";
import { SEASON, rupee } from "@/grain/lib/facts";
import { UPRIGHT, useNear, useStill } from "@/grain/lib/stage";
import { STALKS } from "./stalks.generated";
import s from "./market.module.css";

const series = (id: string) => priceSeries(id).map((o) => ({ date: o.date, open: o.status === "reported", rupees: (o.modal ?? 0) / 100 }));
/** One scale for every mandi, so changing mandi changes the crop and not the ruler. */
const all = MARKETS.flatMap((m) => series(m.id)).filter((d) => d.open).map((d) => d.rupees);
const LO = Math.floor((Math.min(...all) - 45) / 10) * 10, HI = Math.max(...all) + 22;
const W = 1200, H = 500, TOP = 16, BASE = 500, IN = 58, CM = 5.1;
const y = (r: number) => BASE - ((r - LO) / (HI - LO)) * (BASE - TOP);
const marks = Array.from({ length: 12 }, (_, i) => 2250 + i * 50).filter((r) => r > LO + 12 && r < HI);
const day = (d: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(d));
const short = (id: string) => MARKETS.find((m) => m.id === id)!.name.en.replace(" sample mandi", "");

/**
 * Every reporting day is a stalk of ripe paddy; the bend of its ear stands at that day's price. Moving along the row moves the selling day.
 * The stalks stand in a field at morning: the land behind is out of focus and passes slower than the page, the nearest row passes a little faster.
 */
export function Market() {
  const root = useRef<HTMLElement>(null), field = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null); const still = useStill();
  const [mandi, setMandi] = useState("mkt-guntur"); const [at, setAt] = useState(18);
  const days = useMemo(() => { const d = series(mandi); return d.map((o, i) => ({ ...o, x: IN + (i * (W - 2 * IN)) / (d.length - 1) })); }, [mandi]);
  const open = days.map((d, i) => ({ ...d, i })).filter((d) => d.open);
  const best = open.reduce((a, b) => (b.rupees > a.rupees ? b : a)), worst = open.reduce((a, b) => (b.rupees < a.rupees ? b : a)), pick = open.reduce((a, b) => (Math.abs(b.i - at) < Math.abs(a.i - at) ? b : a));
  const q = SEASON.quintals, money = pick.rupees * q, gap = best.rupees * q - money;

  useNear(root);
  // The row grows out of the ground once, from the first day to the last.
  useEffect(() => {
    if (still) return; const f = field.current; if (!f) return; const st = [...f.querySelectorAll<HTMLElement>("[data-x]")]; const rise = st.map((e, i) => { const a = e.animate([{ transform: "translate3d(0,60%,0)" }, { transform: "translate3d(0,0,0)" }], { duration: 1300, delay: i * 24, easing: "cubic-bezier(.215,.61,.355,1)", fill: "backwards" }); a.pause(); return a; }); /* the stalk with its colours is one finished sheet, and the graphics chip moves it by itself, however busy the page is; moving the picture inside it would colour it anew on every frame */
    const io = new IntersectionObserver(([e]) => { if (!e?.isIntersecting) return; io.disconnect(); rise.forEach((a) => a.play()); }, { threshold: 0.3 });
    io.observe(f); return () => { io.disconnect(); rise.forEach((a) => a.cancel()); };
  }, [still]);

  // Stalks give way to the hand and swing back.
  const lean = (px: number | null) => { if (still) return; field.current?.querySelectorAll<HTMLElement>("[data-x]").forEach((e) => { const d = px === null ? 999 : +e.dataset.x! - px, k = Math.max(0, 1 - Math.abs(d) / 150); if (!k && !e.style.rotate) return; if (!k) { e.style.rotate = ""; return; } e.style.rotate = `${(Math.sign(d || 1) * 5.5 * k * k * Math.min(1, Math.abs(d) / 18)).toFixed(2)}deg`; }); };
  const move = (clientX: number) => { const r = box.current!.getBoundingClientRect(), px = ((clientX - r.left) / r.width) * W; lean(px); setAt(Math.round(((px - IN) / (W - 2 * IN)) * (days.length - 1))); };
  const step = (v: number) => { const dir = v >= pick.i ? 1 : -1; let k = v; while (days[k] && !days[k]!.open) k += dir; if (days[k]) setAt(k); };

  return (
    <section ref={root} id="market" data-rest="0" className={s.market} aria-labelledby="market-h">
      <div className={s.scene}>
      <picture className={s.air}><source media={UPRIGHT} srcSet="/grain/market/morning-tall.webp" /><img src="/grain/market/morning.webp" width={2560} height={1280} alt="" loading="lazy" decoding="async" /></picture>
      <div className={s.head}>
        <h2 id="market-h" className="g-title"><span>Same paddy.</span> <span>Pick another day.</span></h2>
        <div className={s.read} aria-live="polite">
          <p><span>{q} quintals sold at {short(mandi)} on {day(pick.date)}</span><strong className="g-num">{rupee(money)}</strong></p>
          <p className={s.gap}>{gap < 1 ? "The best day of these five weeks." : <>{rupee(gap)} less than on {day(best.date)}.</>}</p>
        </div>
      </div>
      <div className={s.plot} onPointerMove={(e) => { if (e.pointerType === "mouse" || e.buttons) move(e.clientX); }} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => lean(null)}>
        <div ref={box} className={s.row} role="img" aria-label={`Daily paddy price at ${short(mandi)}, sample data: from ${rupee(worst.rupees)} to ${rupee(best.rupees)} a quintal over five weeks.`}>
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">{marks.map((r) => <line key={r} className={s.grid} x1="0" x2={W} y1={y(r)} y2={y(r)} />)}</svg>
          <div ref={field} className={s.field} style={{ height: `${(BASE / H) * 100}%` }}>
            {open.map((d) => { const k = (d.i * 7 + (d.i >> 2)) % STALKS.length, t = STALKS[k]!, w = t.cm * CM; return (
              <span key={d.i} data-x={d.x} data-on={d.i === pick.i || undefined} style={{ left: `${((d.x - w * t.tip) / W) * 100}%`, top: `${(y(d.rupees) / BASE) * 100}%`, width: `${(w / W) * 100}%`, zIndex: d.i === pick.i ? 2 : undefined }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/grain/market/stalk-${k}.webp`} width={t.w} height={t.h} alt="" loading="lazy" draggable={false} />
              </span>); })}
          </div>
          <span className={s.at} aria-hidden="true" style={{ transform: `translate(${(pick.x / W) * 100}%, ${(y(pick.rupees) / H) * 100}%)` }}><i className={s.dot} /></span>
          <span className={s.at} style={{ transform: `translateX(${(pick.x / W) * 100}%)` }}><span className={s.now} data-side={pick.i < 4 ? "l" : pick.i > days.length - 5 ? "r" : undefined}><b>{day(pick.date)}</b> {rupee(pick.rupees)} a quintal</span></span>
        </div>
        <div className={s.marks} aria-hidden="true">{marks.map((r) => <span key={r} className="g-num" style={{ top: `${(y(r) / H) * 100}%` }}>{rupee(r)}</span>)}</div>
        <input type="range" min={0} max={days.length - 1} value={pick.i} aria-label="Selling day" aria-valuetext={`${day(pick.date)}, ${rupee(pick.rupees)} a quintal`} onChange={(e) => step(+e.target.value)} />
      </div>
      <div className={s.near} aria-hidden="true" />
      </div>
      <div className={s.foot}>
        <div role="group" aria-label="Mandi" className={s.mandis}>{MARKETS.map((m) => <button key={m.id} type="button" aria-pressed={m.id === mandi} onClick={() => setMandi(m.id)}>{short(m.id)}<span>{m.distanceKm} km</span></button>)}</div>
        <p><span className="g-status" data-kind="sample">Sample prices</span>The app reads the government&rsquo;s daily mandi report, takes off transport and fees, and shows what reaches the farm.</p>
      </div>
    </section>
  );
}
