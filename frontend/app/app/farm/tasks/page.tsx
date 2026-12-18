"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CalendarDays, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate, DEMO_NOW } from "@/lib/format";
import { PillGroup } from "@/components/ui/PillGroup";
import { useMotion } from "@/components/layout/Prefs";
import { Dialog } from "@/components/ui/Dialog";
import { Evidence, Status, EmptyState } from "@/components/ui/primitives";
import { useFarmFields } from "@/components/features/farm";
import { usePageControl } from "@/lib/assistant/store";

const TODAY = DEMO_NOW.toISOString().slice(0, 10);
const WEEK = new Date(DEMO_NOW.getTime() + 2 * 86400000).toISOString().slice(0, 10);
const TOMORROW = new Date(DEMO_NOW.getTime() + 86400000).toISOString().slice(0, 10);
/** Fourteen days from today, as ISO dates, for the day strip. */
const STRIP = Array.from({ length: 14 }, (_, i) => new Date(DEMO_NOW.getTime() + i * 86400000).toISOString().slice(0, 10));

export default function TasksPage() {
  const { TASKS, FIELDS } = useCatalog();
  const { d, locale } = useI18n();
  const hydrated = useHydrated();
  const st = useDemo();
  const fields = useFarmFields();
  const [filter, setFilter] = useState<"today" | "upcoming" | "done">("today");
  const [addOpen, setAddOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [title, setTitle] = useState("");
  const [fieldId, setFieldId] = useState(fields[0]?.id ?? "");
  const [due, setDue] = useState(TODAY);
  const [err, setErr] = useState("");
  const [resched, setResched] = useState<Record<string, string>>({});
  const [ticking, setTicking] = useState<string[]>([]);
  const full = useMotion() === "full";

  usePageControl("tasks", (patch) => {
    if (patch.filter === "today" || patch.filter === "upcoming" || patch.filter === "done") setFilter(patch.filter);
    if (patch.openAdd === true) setAddOpen(true);
  });

  const all = [
    ...TASKS.filter((t) => fields.some((f) => f.id === t.fieldId)).map((t) => ({ id: t.id, fieldId: t.fieldId, title: lt(t.title, locale), reason: lt(t.reason, locale), due: resched[t.id] ?? t.due, basis: d.farm.tasks.basis[t.basis], source: t.source, status: st.taskStatus[t.id] ?? t.status, priority: t.priority, local: false })),
    ...st.localTasks.map((t) => ({ id: t.id, fieldId: t.fieldId, title: t.title, reason: "", due: t.due, basis: d.farm.tasks.local, source: undefined, status: st.taskStatus[t.id] ?? "todo" as const, priority: "normal" as const, local: true })),
  ].sort((a, b) => a.due.localeCompare(b.due));
  const shown = all.filter((t) => filter === "done" ? t.status === "done" : t.status !== "done" && (filter === "today" ? t.due <= WEEK : t.due > WEEK));
  // (a task being ticked stays "todo" in the store for ~0.6 s, so it stays listed while its check draws)

  // grouped by due date: overdue first, then today, then each following day
  const byDay = new Map<string, typeof shown>();
  for (const t of shown) byDay.set(t.due, [...(byDay.get(t.due) ?? []), t]);
  const groups = [...byDay.entries()];
  const tag = locale === "en" ? "en-IN" : locale;
  const weekday = (day: string, style: "long" | "short" | "narrow") => new Date(`${day}T12:00:00`).toLocaleDateString(tag, { weekday: style });
  const dayName = (day: string) => filter !== "done" && day < TODAY ? d.farm.tasks.overdue : day === TODAY ? d.farm.tasks.dueToday : day === TOMORROW ? d.farm.tasks.tomorrow : weekday(day, "long");
  const dayLabel = (day: string) => `${dayName(day)} · ${formatDate(day, locale)}`;
  // the strip counts open tasks per day across all filters; overdue ones gather on its first cell
  const open = all.filter((t) => t.status !== "done");
  const overdueN = open.filter((t) => t.due < TODAY).length;
  const goDay = (day: string) => {
    setFilter(day <= WEEK ? "today" : "upcoming");
    window.setTimeout(() => document.getElementById(`day-${day}`)?.scrollIntoView({ behavior: full ? "smooth" : "auto", block: "start" }), 60);
  };

  const addTask = () => {
    if (!title.trim()) { setErr(d.farm.obs.errValue); return; }
    st.set("localTasks", [...st.localTasks, { id: `ltask-${Date.now()}`, fieldId, title: title.trim().slice(0, 120), due }]);
    setTitle(""); setErr(""); setAddOpen(false); setMsg(d.farm.tasks.saved);
  };

  return (
    <>
      <PageHeader actions={<button type="button" className="btn btn-primary" onClick={() => setAddOpen(true)}><Plus aria-hidden />{d.farm.tasks.addTask}</button>} />
      <div className="wrap">
        <div className="toolbar">
          <PillGroup label={d.common.filters} value={filter} onChange={setFilter}
            options={[["today", d.farm.tasks.filterToday], ["upcoming", d.farm.tasks.filterUpcoming], ["done", d.farm.tasks.filterDone]] as const} />
        </div>
        {hydrated ? (
          <nav className="tk-strip" aria-label={d.farm.tasks.strip}>
            {STRIP.map((day, i) => {
              const n = open.filter((t) => t.due === day).length + (i === 0 ? overdueN : 0);
              return (
                <button key={day} type="button" className="tk-cell" data-today={i === 0 || undefined} data-has={n > 0 || undefined}
                  data-late={i === 0 && overdueN > 0 || undefined} disabled={n === 0}
                  aria-label={fmt(d.farm.tasks.stripDay, { date: formatDate(day, locale), n })} onClick={() => goDay(i === 0 && overdueN > 0 ? (open.find((t) => t.due < TODAY)?.due ?? day) : day)}>
                  <span className="tk-wd" aria-hidden>{weekday(day, "short")}</span>
                  <span className="tk-dn num" aria-hidden>{Number(day.slice(8, 10))}</span>
                  <span className="tk-dots" aria-hidden>{Array.from({ length: Math.min(n, 3) }, (_, k) => <i key={k} />)}</span>
                </button>
              );
            })}
          </nav>
        ) : null}
        {msg && <p role="status" className="meta">{msg}</p>}
        {!hydrated ? <p className="meta">{d.common.loading}</p> : shown.length === 0 ? <EmptyState title={d.farm.tasks.empty} /> : (
          <div className="tk">
            {groups.map(([day, list]) => (
              <section key={day} id={`day-${day}`} className="tk-day" aria-label={dayLabel(day)}>
                <h2 className="tk-h" data-overdue={filter !== "done" && day < TODAY || undefined}>
                  <span>{dayName(day)}</span><span className="tk-hd num">{formatDate(day, locale)}</span>
                  {filter !== "done" ? <span className="tk-hn num">{fmt(d.farm.tasks.count, { n: list.length })}</span> : null}
                </h2>
                <ul className="tk-list">
                  <AnimatePresence initial={false}>
                    {list.map((t) => {
                      const f = FIELDS.find((x) => x.id === t.fieldId);
                      const done = t.status === "done" || ticking.includes(t.id);
                      return (
                        <motion.li key={t.id} id={t.id} className="tk-row" data-done={done || undefined}
                          layout={full ? "position" : false}
                          exit={full ? { opacity: 0, height: 0, marginTop: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0, transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } } : undefined}>
                          <button type="button" className="tk-check" aria-pressed={done}
                            aria-label={fmt(done ? d.farm.tasks.undoOf : d.farm.tasks.markDoneOf, { title: t.title })}
                            onClick={() => {
                              if (t.status === "done") { st.setTask(t.id, "todo"); return; }
                              if (!full) { st.setTask(t.id, "done"); setMsg(d.farm.tasks.doneMsg); return; }
                              setTicking((v) => [...v, t.id]);
                              window.setTimeout(() => { st.setTask(t.id, "done"); setTicking((v) => v.filter((x) => x !== t.id)); setMsg(d.farm.tasks.doneMsg); }, 620);
                            }}>
                            <svg viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="12" r="10" /><path d="M7.5 12.4l3 3 6-6.4" pathLength={1} /></svg>
                          </button>
                          <div className="tk-main">
                            <p className="tk-title">{t.title}{t.priority === "high" && !done ? <span className="tk-pri">{d.farm.tasks.highPriority}</span> : null}</p>
                            <p className="meta tk-meta"><Link className="link" href={`/app/farm/fields/${t.fieldId}`}>{lt(f?.name, locale)}</Link> · {t.basis}{t.local && ` · ${d.farm.tasks.local}`}</p>
                            {t.reason && <details className="disclose tk-why"><summary>{d.farm.tasks.viewReason}</summary><p>{t.reason}</p>{t.source && <Evidence source={t.source} />}</details>}
                          </div>
                          {!done && !t.local && (
                            <label className="tk-date" title={d.farm.tasks.reschedule}>
                              <CalendarDays aria-hidden /><span aria-hidden className="num">{formatDate(t.due, "en")}</span>
                              <input type="date" value={t.due} min={TODAY} onChange={(e) => setResched({ ...resched, [t.id]: e.target.value })}
                                onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* picker needs a user gesture; the native control still works */ } }}
                                aria-label={`${d.farm.tasks.reschedule}: ${t.title}`} /></label>
                          )}
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
      <Dialog open={addOpen} onOpenChange={setAddOpen} title={d.farm.tasks.addTask} variant="sheet" description={d.common.demoBadge}
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setAddOpen(false)}>{d.common.cancel}</button><button type="button" className="btn btn-primary" onClick={addTask}>{d.common.save}</button></>}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); addTask(); }}>
          <label className="fld"><span className="label">{d.farm.tasks.title}</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!err} />{err && <span className="field-err">{err}</span>}</label>
          <label className="fld"><span className="label">{d.farm.tasks.field}</span><select className="select" value={fieldId} onChange={(e) => setFieldId(e.target.value)}>{fields.map((f) => <option key={f.id} value={f.id}>{lt(f.name, locale)}</option>)}</select></label>
          <label className="fld"><span className="label">{d.farm.tasks.due}</span><input type="date" className="input" value={due} min={TODAY} onChange={(e) => setDue(e.target.value)} /></label>
          <Status tone="info">{d.farm.tasks.reminderOptIn}</Status>
        </form>
      </Dialog>
    </>
  );
}
