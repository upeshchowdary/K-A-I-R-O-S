"use client";
/** Today as a place: the farm itself fills the screen, and the business floats over it on glass. */
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDemo } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { useFieldRows } from "../board/data";
import { Icon } from "../Icon";
import { useAir, useDayJobs, useMoved, type DayJob } from "../today/data";
import { HourStrip } from "../today/HourStrip";
import { clock, dayIst, dayTag, dayWord, fill, HOUR, hourIst, hourStart, istMs } from "../words";
import { Business } from "./Business";
import { FIELDS, middle } from "./place";
import { Profit } from "./Profit";
import { Scene } from "./scene";
import { Top } from "./Top";
import s from "./live.module.css";

/** The reading that decides a job, where there is one: what it is, what it should become. */
const READING: Record<string, { now: number; aim: [number, number]; scale: [number, number]; unit: string }> = { "tsk-drain": { now: 5, aim: [2, 3], scale: [0, 8], unit: " cm" }, "tsk-moisture": { now: 21, aim: [14, 20], scale: [10, 26], unit: "%" } };
const enter = (i: number) => ({ initial: { opacity: 0, y: 26, scale: 0.97 }, animate: { opacity: 1, y: 0, scale: 1 }, transition: { type: "spring" as const, stiffness: 120, damping: 22, delay: 0.75 + i * 0.11 } });

export function Live() {
  const { d } = useI18n();
  const t = d.inside.today;
  const now = useNow().getTime();
  const setTask = useDemo((x) => x.setTask);
  const [moved, setMoved] = useMoved();
  const jobs = useDayJobs(moved);
  const [pick, setPick] = useState<string | null>(null);
  const job = jobs.find((j) => j.id === pick) ?? jobs[0];
  const [field, setField] = useState<string | null>(null);
  const at = field ?? job?.job.fieldId ?? null;
  const [slip, setSlip] = useState<{ said: string; back: () => void } | null>(null);
  const [step, setStep] = useState(0);
  const air = useAir();
  const moment = now + (step * HOUR) / 2;
  const here = air.at(moment);
  const name = (j: DayJob) => d.inside.jobs[j.id]?.short ?? j.job.title.en;

  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const marks = useRef<Record<string, HTMLElement | null>>({});
  const [live, setLive] = useState<"wait" | "gl" | "css">("wait");
  const [seen, setSeen] = useState(false); // the picture has arrived; until then a small dark one holds its place
  const first = useRef(hourIst(now));
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wide = matchMedia("(min-width: 1101px)");
    let sc: Scene | null = null;
    const start = setTimeout(() => {
      try { sc = new Scene(canvas.current!, { still, small: !wide.matches, glass: wide.matches }); } catch (e) { if (process.env.NODE_ENV !== "production") console.warn(e); setLive("css"); return; }
      scene.current = sc;
      sc.hour(first.current, true);
      sc.glass([...root.current!.querySelectorAll<HTMLElement>("[data-glass]")]);
      let told = false;
      sc.onFrame((to, open) => { if (!told && open > 0) { told = true; setSeen(true); } for (const [id, el] of Object.entries(marks.current)) if (el) { const [x, y] = to(middle(id)); el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`; el.style.opacity = String(Math.max(0, open * 4 - 3)); } });
      setLive(wide.matches ? "gl" : "css");
    }, 0);
    const move = (e: PointerEvent) => { if (e.pointerType === "mouse") sc?.pointer(e.clientX, e.clientY); };
    addEventListener("pointermove", move, { passive: true });
    return () => { clearTimeout(start); removeEventListener("pointermove", move); sc?.dispose(); scene.current = null; };
  }, []);
  // panels come and go: tell the glass which ones there are
  useEffect(() => { scene.current?.glass([...(root.current?.querySelectorAll<HTMLElement>("[data-glass]") ?? [])]); }, [live, slip, jobs.length]);
  const frame = useCallback(() => {
    const sc = scene.current;
    if (!sc) return;
    const wide = innerWidth > 1100;
    const m = at && FIELDS[at] ? middle(at) : ([2060, 1720] as const);
    // the chosen field pulls the camera a little, the whole farm stays in sight
    const to = [2060 + (m[0] - 2060) * 0.42, 1735 + (m[1] - 1735) * 0.42] as const;
    if (wide) sc.look(to, Math.min(2.42, 2840 / innerHeight, 3780 / innerWidth) * (at ? 0.9 : 1), 0.49, 0.5);
    else sc.look([m[0] * 0.8 + 2060 * 0.2, m[1]], Math.min(1.95, 2840 / innerHeight, 3780 / innerWidth), 0.5, 0.28);
    sc.field(at ? FIELDS[at]! : null);
  }, [at]);
  useEffect(() => { frame(); addEventListener("resize", frame); return () => removeEventListener("resize", frame); }, [frame, live]);
  useEffect(() => { scene.current?.hour(hourIst(moment)); }, [moment, live]);
  useEffect(() => { scene.current?.weather({ cloud: here?.sky === 3 ? 0.9 : here?.sky === 2 ? 0.75 : here?.sky === 1 ? 0.4 : 0.12, rain: here?.sky === 3 ? 1 : 0, wind: here?.wind ?? 8 }); }, [here?.sky, here?.wind, live]);
  useEffect(() => { if (!slip) return; const x = setTimeout(() => setSlip(null), 8000); return () => clearTimeout(x); }, [slip]);

  const finish = (id: string) => { const j = jobs.find((x) => x.id === id); if (!j) return; setTask(id, "done"); setPick(null); setField(null); setSlip({ said: fill(t.didJob, { job: name(j) }), back: () => { setTask(id, "todo"); setPick(id); } }); };
  const later = (j: DayJob) => { const when = istMs(dayIst(Math.max(j.when, now) + 24 * HOUR), hourIst(j.when)); const was = moved[j.id]; setMoved(j.id, when); setPick(j.id); setSlip({ said: fill(t.movedTo, { when: `${dayWord(when, now).replace(/^T/, "t")}, ${clock(when)}` }), back: () => setMoved(j.id, was) }); };

  const spray = useCallback((x: number) => air.at(x)?.spray ?? null, [air]);
  const turns = (() => { if (!here) return null; const good = here.spray === "good"; for (let i = 1; i < 48; i += 1) { const x = moment + (i * HOUR) / 2; const n = spray(x); if (n === null) return null; if ((n === "good") !== good) return hourStart(x); } return null; })();
  const says = here ? (here.spray === "good" ? (turns ? fill(t.sprayUntil, { time: clock(turns) }) : t.spray.good) : t.spray[here.spray]) : air.status === "error" ? t.weatherFail : air.status === "loading" ? t.weatherWait : t.spray.later;
  const when = `${dayWord(moment, now)}, ${clock(Math.round(moment / (HOUR / 2)) * (HOUR / 2))}`;
  const r = job && READING[job.id];
  const rows = useFieldRows();
  const pos = (v: number) => `${((v - r!.scale[0]) / (r!.scale[1] - r!.scale[0])) * 100}%`;

  return (
    <MotionConfig reducedMotion="user">
      <div ref={root} className={s.page} data-glass-by={live}>
        <canvas ref={canvas} className={s.land} data-on={seen || undefined} aria-hidden="true" />
        <h1 className="sr">{t.page}</h1>
        <Top here="today" />
        <div className={s.marks}>
          {rows.filter((f) => FIELDS[f.id]).map((f) => (
            <div key={f.id} ref={(el) => { marks.current[f.id] = el; }} className={s.mark}>
              <button type="button" className={s.tag} data-on={f.id === at || undefined} aria-pressed={f.id === at} onClick={() => { setField(f.id); const j = jobs.find((x) => x.job.fieldId === f.id); if (j) setPick(j.id); }}>
                <i /><span>{f.name}<small>{f.crop ? (f.stage === "mature" ? `${f.crop}, ${t.ripe}` : `${f.crop}, ${fill(t.cropDay, { n: f.day ?? 0 })}`) : t.resting}{f.id === at && f.last ? `. ${f.last.value} ${t.readings[f.last.kind] ?? ""}` : ""}</small></span>
              </button>
            </div>
          ))}
        </div>

        <div className={s.left}>
          {job && (
            <motion.section data-glass className={s.panel} aria-labelledby="job" {...enter(0)}>
              <AnimatePresence mode="wait">
                <motion.div key={job.id} initial={{ opacity: 0, x: -14, filter: "blur(8px)" }} animate={{ opacity: 1, x: 0, filter: "blur(0px)" }} exit={{ opacity: 0, x: 14, filter: "blur(8px)", transition: { duration: 0.18 } }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
                  <p className={s.when}><i />{dayWord(job.when, now)}, {clock(job.when)}</p>
                  <h2 id="job" className={`loud ${s.title}`} tabIndex={-1}>{d.inside.jobs[job.id]?.title ?? job.job.title.en}</h2>
                  {r ? (
                    <div className={s.read}>
                      <p><b className="loud">{r.now}{r.unit}</b><span>{fill(t.reads, { now: "", aim: `${r.aim[0]} to ${r.aim[1]}${r.unit}` }).replace(/^Now , a/, "A")}</span></p>
                      <div className={s.level} aria-hidden="true"><u style={{ left: pos(r.aim[0]), right: `calc(100% - ${pos(r.aim[1])})` }} /><motion.i initial={{ left: "0%" }} animate={{ left: pos(r.now) }} transition={{ type: "spring", stiffness: 60, damping: 14, delay: 0.5 }} /></div>
                    </div>
                  ) : <p className={s.note}>{d.inside.jobs[job.id]?.note}</p>}
                  <div className={s.acts}><button type="button" className={s.gold} onClick={() => finish(job.id)}><Icon name="check" size={19} />{t.done}</button><button type="button" className={s.ghost} onClick={() => later(job)}>{t.later}</button></div>
                </motion.div>
              </AnimatePresence>
            </motion.section>
          )}
          <motion.section data-glass className={s.panel} aria-labelledby="week" {...enter(1)}>
            <h2 id="week" className={s.h}>{t.week}</h2>
            <ul className={s.week}>
              <AnimatePresence initial={false} mode="popLayout">
                {jobs.slice(0, 4).map((j) => (
                  <motion.li key={j.id} layout exit={{ opacity: 0, x: 30 }} data-on={j.id === job?.id || undefined}>
                    <button type="button" className={s.ring} aria-label={fill(t.markDone, { job: name(j) })} onClick={() => finish(j.id)}><Icon name="check" size={15} /></button>
                    <button type="button" className={s.pick} aria-pressed={j.id === job?.id} onClick={() => { setPick(j.id); setField(null); }}><span>{name(j)}</span><span>{dayTag(j.when, now)}</span></button>
                  </motion.li>
                ))}
              </AnimatePresence>
              {!jobs.length && <li className={s.note}>{t.weekEmpty}</li>}
            </ul>
          </motion.section>
        </div>

        <div className={s.right}>
          <motion.div {...enter(1)} data-glass className={s.panel}><Profit /></motion.div>
          <motion.div {...enter(2)} data-glass className={`${s.panel} ${s.grow}`}><Business /></motion.div>
        </div>

        <motion.section data-glass className={`${s.panel} ${s.hours}`} aria-label={t.slider} {...enter(3)}>
          <p className={s.air}><b className="loud">{here?.temp == null ? "" : `${Math.round(here.temp)}°`}</b><span><strong>{step ? when : t.now}{here && here.sky !== null && `, ${t.sky[here.sky]!.toLowerCase()}`}</strong>{here?.wind == null ? "" : fill(t.wind, { n: Math.round(here.wind) })}</span></p>
          <div><p className={s.says}><span aria-live="polite">{says}</span>{step > 0 && <button type="button" onClick={() => setStep(0)}>{t.backToNow}</button>}</p>
            <HourStrip start={now} value={step} spray={spray} job={job ? { t: job.when, label: name(job) } : null} night={hourIst(moment) >= 18.4 || hourIst(moment) < 5.6} label={t.slider} text={`${when}. ${says}`} onChange={setStep} /></div>
        </motion.section>

        <AnimatePresence>{slip && <motion.div key={slip.said} className={s.slip} role="status" initial={{ opacity: 0, y: -16, x: "-50%" }} animate={{ opacity: 1, y: 0, x: "-50%" }} exit={{ opacity: 0, y: -12, x: "-50%" }}><Icon name="check" size={18} />{slip.said}<button type="button" onClick={() => { slip.back(); setSlip(null); }}>{t.undo}</button></motion.div>}</AnimatePresence>
      </div>
    </MotionConfig>
  );
}
