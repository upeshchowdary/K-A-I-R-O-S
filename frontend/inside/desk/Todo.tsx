"use client";
/** Everything that waits for the farmer, jobs first. Done in one press, and one press takes it back. */
import { Check, FileWarning, Landmark, PackageOpen, Undo2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "@/inside/Link";
import { useState } from "react";
import { useDemo } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { useDayJobs, useMoved } from "../today/data";
import { clock, dayTag, fill, rupee, shortDay } from "../words";
import { useStock, type Books } from "./data";
import { HOUR } from "./look";
import { useMarked } from "../land/own";
import { Badge, Panel } from "./parts";
import s from "./desk.module.css";

export function Todo({ b }: { b: Books }) {
  const { d } = useI18n();
  const t = d.inside.desk.todo;
  const now = useNow().getTime();
  const setTask = useDemo((x) => x.setTask);
  const [moved] = useMoved();
  const stock = useStock();
  const [last, setLast] = useState<string | null>(null);
  const own = useMarked().length > 0; // then the shed, the bill and the loan are not this farmer's
  const jobs = useDayJobs(moved).slice(1); // the first one stands on the stage above
  const others = [
    ...stock.filter((x) => x.short > 0).map((x) => ({ id: `stock-${x.id}`, icon: PackageOpen, tone: "bad", title: fill(t.stock, { name: x.name, n: x.short < 1 ? `${Math.round(x.short * 1000)} g` : `${x.short} kg` }), note: t.stockNote, href: "/app/inputs", when: "" })),
    ...(b.missing ? [{ id: "bill", icon: FileWarning, tone: "warn", title: fill(t.bill, { amount: rupee(b.missing.amount / 100) }), note: t.billNote, href: "/app/money/ledger", when: "" }] : []),
    ...(b.loan ? [{ id: "loan", icon: Landmark, tone: "info", title: fill(t.loan, { amount: rupee(b.loan.amount) }), note: t.loanNote, href: "/app/money/cashflow", when: shortDay(b.loan.day) }] : []),
  ];
  const name = (id: string, or: string) => d.inside.jobs[id]?.short ?? or;
  return (
    <Panel id="todo" title={t.title} className={s.w4} flush tools={<Badge tone="plain">{fill(t.count, { n: jobs.length + others.length })}</Badge>}>
      <ul className={s.todo}>
        <AnimatePresence initial={false} mode="popLayout">
          {jobs.map((j) => <motion.li key={j.id} layout exit={{ opacity: 0, x: 24 }} transition={{ type: "spring", stiffness: 480, damping: 40 }}><button type="button" className={s.tick} aria-label={`${t.done}: ${name(j.id, j.job.title.en)}`} onClick={() => { setTask(j.id, "done"); setLast(j.id); }}><Check size={13} strokeWidth={3} /></button><span><strong>{name(j.id, j.job.title.en)}</strong><small>{j.job.field?.name.en}</small></span><span className={s.due} data-soon={j.when - now < 36 * HOUR || undefined}>{j.when < now - 12 * HOUR ? t.late : dayTag(j.when, now)}<small>{clock(j.when)}</small></span></motion.li>)}
          {others.map((x) => <motion.li key={x.id} layout><span className={s.sign} data-tone={x.tone}><x.icon size={15} /></span><span><strong>{x.title}</strong><small>{own ? fill(t.sample, { note: x.note }) : x.note}</small></span>{x.when ? <span className={s.due}>{x.when}</span> : <Link href={x.href} className={s.open} aria-label={`${t.check}: ${x.title}`}>{t.check}</Link>}</motion.li>)}
        </AnimatePresence>
        {!jobs.length && !others.length && <li className={s.none}>{t.empty}</li>}
      </ul>
      <p className={s.undo} role="status" data-on={last !== null || undefined}>{last && <>{t.didIt}: {name(last, last)}<button type="button" onClick={() => { setTask(last, "todo"); setLast(null); }}><Undo2 size={14} />{t.undo}</button></>}</p>
    </Panel>
  );
}
