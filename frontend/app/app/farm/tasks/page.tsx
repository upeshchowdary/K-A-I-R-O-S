"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { useState } from "react";
import { Check, Plus, Undo2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate, DEMO_NOW } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";
import { Evidence, Status, EmptyState } from "@/components/ui/primitives";
import { useFarmFields } from "@/components/features/farm";
import { usePageControl } from "@/lib/assistant/store";

const TODAY = DEMO_NOW.toISOString().slice(0, 10);
const WEEK = new Date(DEMO_NOW.getTime() + 2 * 86400000).toISOString().slice(0, 10);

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

  usePageControl("tasks", (patch) => {
    if (patch.filter === "today" || patch.filter === "upcoming" || patch.filter === "done") setFilter(patch.filter);
    if (patch.openAdd === true) setAddOpen(true);
  });

  const all = [
    ...TASKS.filter((t) => fields.some((f) => f.id === t.fieldId)).map((t) => ({ id: t.id, fieldId: t.fieldId, title: lt(t.title, locale), reason: lt(t.reason, locale), due: resched[t.id] ?? t.due, basis: d.farm.tasks.basis[t.basis], source: t.source, status: st.taskStatus[t.id] ?? t.status, local: false })),
    ...st.localTasks.map((t) => ({ id: t.id, fieldId: t.fieldId, title: t.title, reason: "", due: t.due, basis: d.farm.tasks.local, source: undefined, status: st.taskStatus[t.id] ?? "todo" as const, local: true })),
  ].sort((a, b) => a.due.localeCompare(b.due));
  const shown = all.filter((t) => filter === "done" ? t.status === "done" : t.status !== "done" && (filter === "today" ? t.due <= WEEK : t.due > WEEK));

  const addTask = () => {
    if (!title.trim()) { setErr(d.farm.obs.errValue); return; }
    st.set("localTasks", [...st.localTasks, { id: `ltask-${Date.now()}`, fieldId, title: title.trim().slice(0, 120), due }]);
    setTitle(""); setErr(""); setAddOpen(false); setMsg(d.farm.tasks.saved);
  };

  return (
    <>
      <PageHeader actions={<button type="button" className="btn btn-primary" onClick={() => setAddOpen(true)}><Plus aria-hidden />{d.farm.tasks.addTask}</button>} />
      <div className="wrap">
        <div className="toolbar" role="group" aria-label={d.common.filters}>
          {([["today", d.farm.tasks.filterToday], ["upcoming", d.farm.tasks.filterUpcoming], ["done", d.farm.tasks.filterDone]] as const).map(([k, l]) => (
            <button key={k} type="button" className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
        {msg && <p role="status" className="meta">{msg}</p>}
        {!hydrated ? <p className="meta">{d.common.loading}</p> : shown.length === 0 ? <EmptyState title={d.farm.tasks.empty} /> : (
          <ul className="row-list surface" style={{ padding: "0 16px" }}>
            {shown.map((t) => {
              const f = FIELDS.find((x) => x.id === t.fieldId);
              const done = t.status === "done";
              return (
                <li key={t.id} id={t.id} className="task-row">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ margin: 0, fontWeight: 760, textDecoration: done ? "line-through" : undefined }}>{t.title}</p>
                    <p className="meta" style={{ margin: "2px 0" }}>{formatDate(t.due, locale)} · <Link className="link" href={`/app/farm/fields/${t.fieldId}`}>{lt(f?.name, locale)}</Link> · {t.basis}{t.local && ` · ${d.farm.tasks.local}`}</p>
                    {t.reason && <details className="disclose"><summary>{d.farm.tasks.viewReason}</summary><p style={{ margin: "6px 0" }}>{t.reason}</p>{t.source && <Evidence source={t.source} />}</details>}
                  </div>
                  <div className="task-acts">
                    {!done && !t.local && (
                      <label className="fld" style={{ minWidth: 150 }}><span className="sr-only">{d.farm.tasks.reschedule}</span>
                        <input type="date" className="input" style={{ minHeight: 40 }} value={t.due} min={TODAY} onChange={(e) => setResched({ ...resched, [t.id]: e.target.value })} aria-label={`${d.farm.tasks.reschedule}: ${t.title}`} /></label>
                    )}
                    {done ? <button type="button" className="btn btn-quiet btn-sm" onClick={() => st.setTask(t.id, "todo")}><Undo2 aria-hidden />{d.farm.tasks.undo}</button>
                      : <button type="button" className="btn btn-secondary btn-sm" onClick={() => { st.setTask(t.id, "done"); setMsg(d.farm.tasks.doneMsg); }}><Check aria-hidden />{d.farm.tasks.markDone}</button>}
                  </div>
                </li>
              );
            })}
          </ul>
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
