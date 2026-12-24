"use client";
/** Today, whole: the header, the job and the week, then the business behind them. */
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { useDemo } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { Costs } from "../board/Costs";
import { Fields } from "../board/Fields";
import { Prices } from "../board/Prices";
import { SeasonChart } from "../board/SeasonChart";
import { Sell } from "../board/Sell";
import { Week } from "../board/Week";
import { PillLink, rise } from "../ui";
import { clock, dayIst, dayWord, fill, fullDay, HOUR, hourIst, istMs } from "../words";
import { useDayJobs, useMoved, type DayJob } from "./data";
import { Hero } from "./Hero";
import { Jobs } from "./Jobs";
import s from "./desk.module.css";

export function Desk() {
  const { d } = useI18n();
  const t = d.inside.today;
  const now = useNow().getTime();
  const setTask = useDemo((x) => x.setTask);
  const [moved, setMoved] = useMoved();
  const [pick, setPick] = useState<string | null>(null);
  const [slip, setSlip] = useState<{ said: string; back: () => void } | null>(null);
  const [held, setHeld] = useState(false);
  const jobs = useDayJobs(moved);
  const job = jobs.find((j) => j.id === pick) ?? jobs[0];
  const name = (j: DayJob) => d.inside.jobs[j.id]?.short ?? j.job.title.en;
  // the button that was pressed is gone, so the keyboard goes to the next job, not to the top of the page
  const toJob = () => setTimeout(() => { if (document.activeElement === document.body || !document.activeElement) document.getElementById("job")?.focus({ preventScroll: true }); }, 420);
  const finish = (id: string) => { const j = jobs.find((x) => x.id === id); if (!j) return; setTask(id, "done"); setPick(null); setSlip({ said: fill(t.didJob, { job: name(j) }), back: () => { setTask(id, "todo"); setPick(id); } }); toJob(); };
  const later = () => { if (!job) return; const when = istMs(dayIst(Math.max(job.when, now) + 24 * HOUR), hourIst(job.when)); const was = moved[job.id]; setMoved(job.id, when); setPick(job.id); setSlip({ said: fill(t.movedTo, { when: `${dayWord(when, now).replace(/^T/, "t")}, ${clock(when)}` }), back: () => setMoved(job.id, was) }); };
  useEffect(() => { if (!slip || held) return; const x = setTimeout(() => setSlip(null), 8000); return () => clearTimeout(x); }, [slip, held]);
  return (
    <div className={s.desk}>
      <header className={s.head}>
        <div><h1 className="loud">{fullDay(now)}</h1><p>{t.farm}</p></div>
        <div className={s.acts}><PillLink quiet href="/app/money/entries/new">{t.addSale}</PillLink><PillLink href="/app/money/entries/new">{t.addExpense}</PillLink></div>
      </header>
      <motion.div className={`${s.w8} ${s.first}`} {...rise(0)}><Hero job={job} said={slip?.said ?? null} onHold={setHeld} onDone={() => job && finish(job.id)} onLater={later} onUndo={() => { slip?.back(); setSlip(null); setHeld(false); toJob(); }} /></motion.div>
      <motion.div className={s.w4} {...rise(1)}><Jobs jobs={jobs} on={job?.id} onPick={setPick} onDone={finish} /></motion.div>
      <motion.div className={s.w8} {...rise(2)}><SeasonChart /></motion.div>
      <motion.div className={s.w4} {...rise(3)}><Sell /></motion.div>
      <div className={s.w8}><Prices /></div>
      <div className={s.w4}><Costs /></div>
      <div className={s.w8}><Fields /></div>
      <div className={s.w4}><Week /></div>
    </div>
  );
}
