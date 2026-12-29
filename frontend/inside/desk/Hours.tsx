"use client";
/** The hours from now until tomorrow evening on one ribbon: warmth, sky, rain, when spraying is good, and the jobs standing at their hour. */
import { Cloud, CloudMoon, CloudRain, CloudSun, Moon, Sun } from "lucide-react";
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import type { DayJob } from "../today/data";
import { clock, dayTag } from "../words";
import { useHours } from "./data";
import { HOUR } from "./look";
import s from "./stage.module.css";

export function Hours({ jobs }: { jobs: DayJob[] }) {
  const { d } = useI18n();
  const t = d.inside.stage.hours;
  const now = useNow().getTime();
  const { hours: all, status, reload } = useHours();
  const w = d.inside.desk.weather;
  if (all.length < 6) return <div className={s.hours} data-empty=""><p role="status">{status === "error" ? w.fail : w.wait}{status === "error" && <button type="button" onClick={reload}>{w.again}</button>}</p></div>;
  const hour = (ms: number) => new Date(ms + 5.5 * HOUR).getUTCHours();
  const end = all.findIndex((h, i) => i > 20 && hour(h.t) === 20);
  const hours = all.slice(0, end < 0 || end > 32 ? 30 : end);
  const n = hours.length, from = hours[0]!.t;
  const dark = (ms: number) => hour(ms) >= 18 || hour(ms) < 6;
  const runs: { from: number; to: number }[] = [];
  hours.forEach((h, i) => { if (!h.ok) return; const r = runs.at(-1); if (r && r.to === i) r.to = i + 1; else runs.push({ from: i, to: i + 1 }); });
  const pins = jobs.filter((j) => j.when >= from - HOUR && j.when < from + n * HOUR);
  return (
    <div className={s.hours} tabIndex={0} role="region" aria-label={t.title}>
      <div className={s.ribbon} style={{ "--n": n } as React.CSSProperties}>
        {pins.map((j) => <span key={j.id} className={s.pin} style={{ left: `${((j.when - from) / HOUR / n) * 100}%` }}><b>{d.inside.jobs[j.id]?.short ?? j.job.title.en}</b><small>{clock(j.when)}</small></span>)}
        <ol>{hours.map((h, i) => { const Sky = (h.rain ?? 0) >= 50 ? CloudRain : (h.cloud ?? 0) > 70 ? Cloud : (h.cloud ?? 0) > 30 ? (dark(h.t) ? CloudMoon : CloudSun) : dark(h.t) ? Moon : Sun; const big = i % 3 === 0; return (
          <li key={h.t} data-dark={dark(h.t) || undefined} data-big={big || undefined} data-day={(hour(h.t) === 0 && i > 0) || undefined}>
            {big && <><Sky size={19} strokeWidth={1.8} aria-hidden="true" /><strong>{h.temp === null ? "–" : `${Math.round(h.temp)}°`}</strong></>}
            <span className={s.bars} aria-hidden="true">{[0, 1, 2, 3].map((k) => <i key={k} data-ok={h.ok || undefined} />)}</span>
            {big && <small>{i === 0 ? t.now : clock(h.t)}</small>}
          </li>); })}</ol>
        {/* two good hours are framed as well: the sentence above the ribbon names them. Their frame is too narrow for the words. */}
        {runs.map((r) => (r.to - r.from >= 2 || r.from === 0) && <span key={r.from} className={s.good} style={{ left: `${(r.from / n) * 100}%`, width: `${((r.to - r.from) / n) * 100}%` }}>{(r.to - r.from > 2 || r.from === 0) && <b>{t.good}</b>}</span>)}
        <span className="sr">{hours.filter((_, i) => i % 3 === 0).map((h) => `${dayTag(h.t, now)} ${clock(h.t)}: ${[h.temp === null ? "–" : `${Math.round(h.temp)}°`, h.ok && t.good, (h.rain ?? 0) >= 50 && t.rain].filter(Boolean).join(", ")}`).join(". ")}</span>
      </div>
    </div>
  );
}
