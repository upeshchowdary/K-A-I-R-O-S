"use client";
/** What has to be done, and on which day. Jobs stand on a strip of ten days over the live weather and can be carried to another day; below, each job with its reason. */
import { ArrowRight, CalendarClock, Check, CheckCheck, CloudDrizzle, CloudRain, Plus, Sprout, Sun, Trash2, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "@/inside/Link";
import { useRef, useState } from "react";
import { useDemo, useHydrated } from "@/grain/app/data";
import { addDays, useNow, useToday } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { useDaysAhead, type Wet } from "../desk/data";
import { Badge, Button, Drawer, Empty, Field, Ghost, Input, kit, PageHead, Panel, say, Tabs } from "../kit";
import { clock, dayIst, dayWord, fill, shortDay } from "../words";
import { moveJob, removeJob, useWork } from "./data";
import { JobForm } from "./forms";
import { byDay, goodDay, needsDry } from "./sums";
import { useSay } from "./words";
import f from "./farm.module.css";
import s from "./jobs.module.css";

type Row = ReturnType<typeof useWork>["open"][number];
type Sky = { wet: Wet | null; max: number | null } | undefined;
const week = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
const SkyIcon = ({ wet, size = 20 }: { wet: Wet | null; size?: number }) => { const I = !wet ? Sun : wet === "drops" ? CloudDrizzle : CloudRain; return <I size={size} strokeWidth={1.8} aria-hidden="true" />; };

export function Jobs() {
  const { t, job } = useSay();
  const o = t.jobs;
  const ready = useHydrated();
  const now = useNow().getTime(), today = useToday();
  const { open, done, moved, move } = useWork();
  const { days } = useDaysAhead();
  const [tab, setTab] = useState<"open" | "done">("open");
  const [only, setOnly] = useState<string | null>(null);
  const [add, setAdd] = useState<string | null>(null);
  const [carry, setCarry] = useState<string | null>(null);
  usePageControl("tasks", (p) => { if (p.filter === "done") setTab("done"); if (p.filter === "today") { setTab("open"); setOnly(today); } if (p.filter === "upcoming") { setTab("open"); setOnly(null); } if (p.openAdd === true) setAdd(today); });
  const sky = (day: string): Sky => { const d = days.find((x) => x.day === day); return d && { wet: d.wet, max: d.max }; };
  const strip = Array.from({ length: 10 }, (_, i) => addDays(today, i));
  const late = open.filter((j) => dayIst(j.when) < today), due = open.filter((j) => dayIst(j.when) === today), next = open.find((j) => dayIst(j.when) > today);
  const small = (x: string) => x.charAt(0).toLowerCase() + x.slice(1);
  const lead = !open.length ? o.none : [late.length ? (late.length === 1 ? o.lateOne : fill(o.late, { n: late.length })) : "", due.length === 1 ? fill(o.today, { job: small(job(due[0]!.job).title) }) : due.length ? fill(o.todayMany, { n: due.length }) : "", !due.length && next ? fill(o.next, { job: small(job(next.job).title), day: dayWord(next.when, now).replace(/^To/, "to") }) : ""].filter(Boolean).join(" ");
  const put = (j: Row, day: string) => { if (dayIst(j.when) !== day) say(fill(o.moved, { day: shortDay(day) }), moveJob(move, moved, j, day)); };
  const groups = byDay(open.filter((j) => !only || dayIst(j.when) === only || (only === today && dayIst(j.when) < today)), today, dayIst);
  const carried = open.find((j) => j.id === carry);
  if (!ready) return <><PageHead title={o.title} back={{ href: "/app/farm", label: o.back }} /><Ghost h="26rem" /></>;
  return (
    <>
      <PageHead title={o.title} note={lead} back={{ href: "/app/farm", label: o.back }}><Button look="main" icon={Plus} onClick={() => setAdd(only ?? today)}>{o.add}</Button></PageHead>
      <Strip days={strip} jobs={open} sky={sky} only={only} pick={(d) => { setTab("open"); setOnly((x) => (x === d ? null : d)); }} put={put} />
      <div className={s.bar}><Tabs name={o.tabs.name} on={tab} set={setTab} items={[{ id: "open", label: `${o.tabs.open} ${open.length}` }, { id: "done", label: `${o.tabs.done} ${done.length}` }]} />{only && tab === "open" && <Button onClick={() => setOnly(null)}>{o.all}</Button>}</div>
      {tab === "open" ? (
        groups.length ? <div className={s.groups}>{groups.map((g) => { const air = g.late ? undefined : sky(g.day); return <section key={`${g.day}${g.late}`} aria-label={g.late ? o.groups.late : shortDay(g.day)}>
          <h2 data-late={g.late || undefined}>{g.late ? o.groups.late : g.day === today ? o.groups.today : g.day === addDays(today, 1) ? o.groups.tomorrow : week(g.day)}{!g.late && <small>{shortDay(g.day)}</small>}{air && <span className={s.sky} data-wet={air.wet ? "" : undefined}><SkyIcon wet={air.wet} size={17} />{air.wet ? o.wet[air.wet] : o.dry}</span>}</h2>
          <ul><AnimatePresence initial={false} mode="popLayout">{g.jobs.map((j) => <Job key={j.id} j={j} late={g.late} wet={g.late ? null : air?.wet ?? null} carry={() => setCarry(j.id)} />)}</AnimatePresence></ul>
        </section>; })}</div>
          : <Panel id="jobs-none" title={only ? shortDay(only) : o.title}><Empty icon={only ? CalendarClock : CheckCheck} title={only ? o.dayNone : o.none} note={only ? o.dayNoneNote : o.noneNote}><Button look="main" icon={Plus} onClick={() => setAdd(only ?? today)}>{o.add}</Button></Empty></Panel>
      ) : <Finished done={done} />}
      {add && <JobForm day={add} close={() => setAdd(null)} saved={(d) => { if (only && d !== only) setOnly(null); setTab("open"); }} />}
      {carried && <Move j={carried} days={strip} sky={sky} put={put} close={() => setCarry(null)} />}
    </>
  );
}

/** Ten days with their weather. A job is a small card on its day; carry it to another one. On the phone each day shows how many jobs it holds. */
function Strip({ days, jobs, sky, only, pick, put }: { days: string[]; jobs: Row[]; sky: (d: string) => Sky; only: string | null; pick: (d: string) => void; put: (j: Row, day: string) => void }) {
  const { t, job, count } = useSay();
  const o = t.jobs;
  const [over, setOver] = useState<string | null>(null);
  const dragged = useRef(false);
  const at = (e: MouseEvent | TouchEvent | PointerEvent) => { const p = "clientX" in e ? e : e.changedTouches[0]!; return document.elementsFromPoint(p.clientX, p.clientY).map((x) => (x as HTMLElement).dataset?.day).find((d) => d !== undefined) ?? null; };
  return (
    <Panel id="jobs-strip" title={o.strip} note={<><span className={s.mouse}>{o.stripNote}</span><span className={s.touch}>{o.stripTouch}</span></>} flush className={s.panel}>
      <ol className={s.strip} data-carrying={over !== null || undefined}>{days.map((d, i) => {
        const mine = jobs.filter((j) => (i === 0 ? dayIst(j.when) <= d : dayIst(j.when) === d)), w = sky(d);
        return (
          <li key={d} data-day={d} data-over={over === d || undefined} data-on={only === d || undefined} data-today={i === 0 || undefined}>
            <button type="button" className={s.head} aria-pressed={only === d} aria-label={`${shortDay(d)}, ${mine.length ? count(mine.length, o.one, o.count) : o.empty}${w ? `, ${w.wet ? o.wet[w.wet] : o.dry}` : ""}`} onClick={() => pick(d)}>
              <span>{i ? week(d) : o.groups.today}</span><strong>{Number(d.slice(8))}</strong>
              <span className={s.air} data-wet={w?.wet ? "" : undefined}>{w ? <><SkyIcon wet={w.wet} size={18} />{w.max !== null && `${Math.round(w.max)}°`}</> : null}</span>
              <span className={s.dots}>{mine.slice(0, 5).map((j) => <i key={j.id} data-late={dayIst(j.when) < d || undefined} />)}</span>
            </button>
            <div className={s.stand}>{mine.map((j) => { const words = job(j.job), wet = w?.wet && w.wet !== "drops" && needsDry(words.title); return (
              <motion.button key={j.id} type="button" layout layoutId={`job-${j.id}`} className={s.chip} data-late={dayIst(j.when) < d || undefined} data-wet={wet || undefined} drag dragSnapToOrigin dragMomentum={false} whileDrag={{ scale: 1.05, zIndex: 20 }} transition={{ type: "spring", stiffness: 420, damping: 36 }}
                onDragStart={() => { dragged.current = true; }} onDrag={(e) => setOver(at(e))} onDragEnd={(e) => { const to = at(e); setOver(null); setTimeout(() => { dragged.current = false; }, 0); if (to) put(j, to); }}
                onClick={() => { if (!dragged.current) document.getElementById(`job-${j.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>
                <strong>{words.short}</strong><small>{j.job.field?.name.en}</small></motion.button>); })}</div>
          </li>);
      })}</ol>
    </Panel>
  );
}

function Job({ j, late, wet, carry }: { j: Row; late: boolean; wet: Wet | null; carry: () => void }) {
  const { t, job } = useSay();
  const o = t.jobs, w = job(j.job);
  const setTask = useDemo((x) => x.setTask);
  return (
    <motion.li id={`job-${j.id}`} layout exit={{ opacity: 0, x: 24 }} transition={{ type: "spring", stiffness: 480, damping: 40 }}>
      <button type="button" className={f.tick} aria-label={fill(t.home.finish, { job: w.short })} onClick={() => { setTask(j.id, "done"); say(fill(t.home.didIt, { job: w.short }), () => setTask(j.id, "todo")); }}><Check size={13} strokeWidth={3} aria-hidden="true" /></button>
      <div className={s.what}><strong>{w.title}</strong><p>{w.why}</p>
        {wet && wet !== "drops" && needsDry(w.title) && <p className={s.warn}><TriangleAlert size={16} aria-hidden="true" />{o.rain}</p>}
        <p className={s.meta}><Link href={`/app/farm/fields/${j.job.fieldId}`}><Sprout size={15} aria-hidden="true" />{j.job.field?.name.en}</Link><span>{late ? fill(o.was, { day: shortDay(dayIst(j.when)) }) : clock(j.when)}</span></p></div>
      <div className={s.acts}><Button icon={CalendarClock} aria-label={fill(o.moveOf, { job: w.short })} onClick={carry}>{o.move}</Button>{j.job.local && <button type="button" className={s.bin} aria-label={fill(o.removeOf, { job: w.short })} title={o.remove} onClick={() => say(t.job.removed, removeJob(j.id))}><Trash2 size={17} aria-hidden="true" /></button>}</div>
    </motion.li>
  );
}

function Finished({ done }: { done: Row[] }) {
  const { t, job } = useSay();
  const o = t.jobs;
  const setTask = useDemo((x) => x.setTask);
  if (!done.length) return <Panel id="jobs-done" title={o.tabs.done}><Empty icon={CheckCheck} title={o.noDone} /></Panel>;
  return (
    <Panel id="jobs-done" title={o.tabs.done} flush><ul className={s.done}>{done.map((j) => { const w = job(j.job); return (
      <li key={j.id}><button type="button" className={f.tick} aria-pressed="true" aria-label={fill(o.undoOf, { job: w.short })} title={o.undo} onClick={() => { setTask(j.id, "todo"); say(fill(t.home.undone, { job: w.short }), () => setTask(j.id, "done")); }}><Check size={13} strokeWidth={3} aria-hidden="true" /></button><span><strong>{w.title}</strong><small>{j.job.field?.name.en}</small></span><time dateTime={dayIst(j.when)}>{shortDay(dayIst(j.when))}</time></li>); })}</ul></Panel>
  );
}

/** The same ten days as large buttons with their weather, and any later day by date. */
function Move({ j, days, sky, put, close }: { j: Row; days: string[]; sky: (d: string) => Sky; put: (j: Row, day: string) => void; close: () => void }) {
  const { t, job } = useSay();
  const o = t.jobs, w = job(j.job);
  const [day, setDay] = useState("");
  const [bad, setBad] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const go = (d: string) => { put(j, d); box.current?.closest("dialog")?.querySelector<HTMLButtonElement>("header button")?.click(); };
  return (
    <Drawer title={o.moveTitle} note={w.title} close={close}>
      <div ref={box}>
        <ul className={s.pick}>{days.map((d, i) => { const x = sky(d), here = dayIst(j.when) === d, poor = x?.wet && x.wet !== "drops" && needsDry(w.title); return <li key={d}><button type="button" disabled={here} onClick={() => go(d)}><span><strong>{i === 0 ? o.groups.today : i === 1 ? o.groups.tomorrow : week(d)}</strong><small>{shortDay(d)}</small></span>{here ? <Badge tone="good">{o.now}</Badge> : <em data-wet={x?.wet ? "" : undefined} data-bad={poor || undefined}>{x ? <><SkyIcon wet={x.wet} />{x.wet ? o.wet[x.wet] : o.dry}</> : o.noWeather}</em>}<ArrowRight size={16} aria-hidden="true" /></button></li>; })}</ul>
        <form className={`${kit.form} ${s.other}`} noValidate onSubmit={(e) => { e.preventDefault(); if (!day || day < days[0]!) setBad(o.past); else if (!goodDay(day, days[0]!, addDays(days[0]!, 1096))) setBad(t.job.far); else go(day); }}>
          <Field label={o.other} error={bad}>{(a) => <Input {...a} type="date" min={days[0]} value={day} onChange={(e) => { setDay(e.target.value); setBad(""); }} />}</Field>
          <Button type="submit">{o.otherSet}</Button>
        </form>
      </div>
    </Drawer>
  );
}
