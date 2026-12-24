"use client";
/** The next twenty-four hours on one line. Solid stretches are good for spraying, the ring is where your job stands, the sun is in your hand. */
import { useEffect, useMemo, useRef } from "react";
import { clock, HOUR } from "../words";
import type { Spray } from "./data";
import s from "./hourstrip.module.css";

const N = 48;
const SIX = 6 * HOUR;
const IST = 5.5 * HOUR;
/** 6 am, noon, 6 pm and midnight, wherever they fall, but never at the very edge. */
const quarters = (start: number) => { const first = Math.ceil((start + IST) / SIX) * SIX - IST; return Array.from({ length: 5 }, (_, i) => first + i * SIX).filter((t) => t - start > 0.8 * HOUR && t - start < 23.2 * HOUR); };
/** Stretches of good half hours, as [from, to] in half hours. */
export const windows = (start: number, spray: (t: number) => Spray | null) => { const out: [number, number][] = []; for (let i = 0; i <= N; i += 1) if (spray(start + (i * HOUR) / 2) === "good") { const last = out.at(-1); if (last && last[1] === i - 1) last[1] = i; else out.push([i, i]); } return out; };

export function HourStrip({ start, value, spray, job, night, label, text, onChange }: { start: number; value: number; spray: (t: number) => Spray | null; job: { t: number; label: string } | null; night: boolean; label: string; text: string; onChange: (halfHours: number) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const seen = useRef(value);
  const raf = useRef(0);
  const good = useMemo(() => windows(start, spray), [start, spray]);
  useEffect(() => {
    const el = row.current!;
    const marks = [...el.querySelectorAll<HTMLElement>("i")];
    const quiet = matchMedia("(prefers-reduced-motion: reduce)").matches;
    cancelAnimationFrame(raf.current);
    const paint = () => {
      const d = value - seen.current;
      seen.current = quiet || Math.abs(d) < 0.01 ? value : seen.current + d * 0.26;
      el.style.setProperty("--at", String(seen.current / N));
      // the marks rise round the sun like grass round a hand, and step aside where it stands
      marks.forEach((m, i) => { const g = Math.abs(i - seen.current); m.style.transform = `scaleY(${(0.3 + 0.7 * Math.exp(-((g / 2.4) ** 2))).toFixed(3)})`; m.style.opacity = String(Math.min(1, Math.max(0, (g - 0.7) * 1.6))); });
      if (seen.current !== value) raf.current = requestAnimationFrame(paint);
    };
    paint();
    return () => cancelAnimationFrame(raf.current);
  }, [value]);
  const before = useRef(value); // a page scroll that began on the line must not move the hour
  const at = job ? (job.t - start) / (24 * HOUR) : -1;
  return (
    <div className={s.hours}>
      <div ref={row} className={s.row} data-night={night || undefined} aria-hidden="true">
        {Array.from({ length: N + 1 }, (_, i) => <i key={i} />)}
        {good.map(([a, b]) => <u key={a} style={{ left: `${(a / N) * 100}%`, width: `${((b - a) / N) * 100}%` }} />)}
        {at > 0 && at < 1 && <em style={{ left: `${at * 100}%` }} />}
        <b />
      </div>
      <div className={s.names} aria-hidden="true">{quarters(start).map((t) => <span key={t} style={{ left: `${((t - start) / (24 * HOUR)) * 100}%` }}>{clock(t)}</span>)}</div>
      <input type="range" min={0} max={N} step={1} value={value} aria-label={label} aria-valuetext={text} onPointerDown={() => { before.current = value; }} onPointerCancel={() => onChange(before.current)} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}
