"use client";
/** The job, the hour and the sky. One photograph of the hour, one thing to do, one sun to slide. */
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { Icon } from "../Icon";
import { DoneButton, Glass, hero, strip, Words } from "../ui";
import { clock, dayWord, fill, fullDay, HOUR, hourIst, hourStart } from "../words";
import { useAir, type DayJob } from "./data";
import { HourStrip } from "./HourStrip";
import s from "./hero.module.css";

/** One photograph in four lights. Between two of them the later one fades in, so the slider moves the light and never the place. */
const LIGHTS = ["night", "dawn", "day", "dusk"] as const;
function lightAt(h: number): Partial<Record<(typeof LIGHTS)[number], number>> {
  const turn = (a: number, b: number) => Math.min(1, Math.max(0, (h - a) / (b - a)));
  if (h < 6.8) return { night: 1, dawn: turn(4.9, 6.1) };
  if (h < 15.4) return { dawn: 1, day: turn(6.8, 8.6) };
  if (h < 18) return { day: 1, dusk: turn(15.4, 17.4) };
  return { dusk: 1 - turn(18, 19.2), night: 1 };
}

export function Hero({ job, onDone, onLater, said, onUndo, onHold }: { job?: DayJob; onDone: () => void; onLater: () => void; said: string | null; onUndo: () => void; onHold: (on: boolean) => void }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const now = useNow().getTime();
  const [step, setStep] = useState(0);
  const air = useAir();
  const words = job && d.inside.jobs[job.id];
  const at = now + (step * HOUR) / 2;
  const here = air.at(at);
  const light = lightAt(hourIst(at));
  // the light of this minute comes first; the other three wait until the page has settled
  const [all, setAll] = useState(false);
  useEffect(() => { const x = setTimeout(() => setAll(true), 1800); return () => clearTimeout(x); }, []);
  const first = LIGHTS.find((x) => light[x] === 1) ?? "day";
  preload(`/day/${first}-l.webp`, { as: "image", fetchPriority: "high", media: "(min-width: 901px)" } as Parameters<typeof preload>[1]);
  preload(`/day/${first}-s.webp`, { as: "image", fetchPriority: "high", media: "(max-width: 900px)" } as Parameters<typeof preload>[1]);
  const night = hourIst(at) >= 18.4 || hourIst(at) < 5.6;
  const spray = useCallback((x: number) => air.at(x)?.spray ?? null, [air]);
  // not only whether, but until when, or from when
  const turnsAt = (() => { if (!here) return null; const good = here.spray === "good"; for (let i = 1; i < 48; i += 1) { const x = at + (i * HOUR) / 2; const next = spray(x); if (next === null) return null; if ((next === "good") !== good) return hourStart(x); } return null; })();
  const photo = useRef<HTMLDivElement>(null);
  // the picture gives a little when the pointer moves
  const lean = (e: React.PointerEvent<HTMLElement>) => { if (e.pointerType !== "mouse") return; const r = e.currentTarget.getBoundingClientRect(); photo.current?.style.setProperty("translate", `${(0.5 - (e.clientX - r.left) / r.width) * 16}px ${(0.5 - (e.clientY - r.top) / r.height) * 10}px`); };
  const when = `${dayWord(at, now)}, ${clock(Math.round(at / (HOUR / 2)) * (HOUR / 2))}`;
  const says = here ? (here.spray === "good" ? (turnsAt ? fill(t.sprayUntil, { time: clock(turnsAt) }) : t.spray.good) : t.spray[here.spray] + (turnsAt ? `. ${fill(t.sprayFrom, { time: `${dayWord(turnsAt, now).toLowerCase() === "today" ? "" : dayWord(turnsAt, now).toLowerCase().replace(/^(?!tomorrow)/, "") + " "}${clock(turnsAt)}` })}` : "")) : air.status === "loading" ? t.weatherWait : air.status === "error" ? t.weatherFail : t.spray.later;
  const wind = here?.wind == null ? "" : here.gust && step === 0 && here.gust >= here.wind * 1.5 ? fill(t.windGust, { n: Math.round(here.wind), g: Math.round(here.gust) }) : fill(t.wind, { n: Math.round(here.wind) });
  return (
    <section className={`${hero} ${s.hero}`} onPointerMove={lean} aria-labelledby="job">
      <div ref={photo} className={s.photos}>{LIGHTS.filter((x) => all || step > 0 || (light[x] ?? 0) > 0).map((x) => <div key={x} className={s.photo} data-is={x} style={{ opacity: light[x] ?? 0 }} />)}</div>
      <div className={s.shade} />
      <div className={s.job} id="job" tabIndex={-1}>
        <AnimatePresence mode="wait">
          <motion.div key={job?.id ?? "none"} exit={{ opacity: 0, filter: "blur(10px)", y: -10, transition: { duration: 0.2 } }}>
            <p className={s.when} data-late={job && job.when < now - 12 * HOUR ? "" : undefined}>{job ? `${dayWord(job.when, now)}, ${clock(job.when)}` : fullDay(now)}</p>
            <Words className={`loud ${s.title}`} text={job ? words?.title ?? job.job.title.en : t.finished} />
            <p className={s.note}>{job ? words?.note : t.finishedNote}</p>
            {job && <div className={s.acts}><DoneButton key={job.id} label={t.done} onDone={onDone} /><Glass onClick={onLater}>{t.later}</Glass></div>}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className={`${strip} ${s.strip}`}>
        <p className={s.air}><b className="num">{here?.temp == null ? "" : `${Math.round(here.temp)}°`}</b><span><strong>{step === 0 ? t.now : when}{here && here.sky !== null && `, ${t.sky[here.sky]!.toLowerCase()}`}</strong>{wind || "\u00a0"}</span></p>
        <div><p className={s.says}><span aria-live="polite">{says}</span>{air.status === "error" && <button type="button" onClick={air.reload}>{t.again}</button>}{step > 0 && <button type="button" onClick={() => setStep(0)}>{t.backToNow}</button>}</p>
          <HourStrip start={now} value={step} spray={spray} job={job ? { t: job.when, label: words?.short ?? "" } : null} night={night} label={t.slider} text={`${when}. ${says}`} onChange={setStep} /></div>
      </div>
      <AnimatePresence>{said && <motion.div key={said} className={s.undo} role="status" onPointerEnter={() => onHold(true)} onPointerLeave={() => onHold(false)} onFocus={() => onHold(true)} onBlur={() => onHold(false)} initial={{ opacity: 0, y: -14, x: "-50%" }} animate={{ opacity: 1, y: 0, x: "-50%" }} exit={{ opacity: 0, y: -10, x: "-50%" }}><Icon name="check" size={18} />{said}<button type="button" onClick={onUndo}>{t.undo}</button></motion.div>}</AnimatePresence>
    </section>
  );
}
