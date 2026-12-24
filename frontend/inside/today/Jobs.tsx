"use client";
/** This week's work. Press the ring to finish a job, the words to bring it up on the picture. */
import { AnimatePresence, motion } from "motion/react";
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { Icon } from "../Icon";
import { Card, PillLink } from "../ui";
import { clock, dayTag, fill, HOUR } from "../words";
import type { DayJob } from "./data";
import s from "./jobs.module.css";

export function Jobs({ jobs, on, onPick, onDone }: { jobs: DayJob[]; on?: string; onPick: (id: string) => void; onDone: (id: string) => void }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const now = useNow().getTime();
  return (
    <Card id="week" title={t.week}>
      <ul className={s.list}>
        <AnimatePresence initial={false} mode="popLayout">
          {jobs.slice(0, 5).map((j) => {
            const w = d.inside.jobs[j.id];
            return (
              <motion.li key={j.id} layout exit={{ opacity: 0, x: 24 }} transition={{ type: "spring", stiffness: 420, damping: 36 }} data-on={j.id === on || undefined}>
                <button type="button" className={s.tick} aria-label={fill(t.markDone, { job: w?.short ?? j.job.title.en })} onClick={() => onDone(j.id)}><Icon name="check" size={16} /></button>
                <button type="button" className={s.pick} aria-pressed={j.id === on} onClick={() => onPick(j.id)}><span>{w?.short ?? j.job.title.en}<small>{j.job.field?.name.en}</small></span><span data-late={j.when < now - 12 * HOUR || undefined}>{j.when < now - 12 * HOUR ? t.late : dayTag(j.when, now)}<small>{j.when < now - 12 * HOUR ? dayTag(j.when, now) : clock(j.when)}</small></span></button>
              </motion.li>
            );
          })}
        </AnimatePresence>
        {!jobs.length && <li className={s.empty}>{t.weekEmpty}</li>}
      </ul>
      <div className={s.foot}><PillLink quiet href="/app/farm/tasks">{t.allJobs}</PillLink></div>
    </Card>
  );
}
