"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { notFound, useParams } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate, formatShort } from "@/lib/format";
import { Tabs } from "@/components/ui/Tabs";
import { Status, Notice, SectionHead, Money } from "@/components/ui/primitives";
import { ObservationDialog } from "@/components/features/farm";

export default function SeasonPage() {
  const { SEASONS } = useCatalog();
  const { id } = useParams<{ id: string }>();
  const s = SEASONS.find((x) => x.id === id);
  if (!s) notFound();
  return <SeasonView id={s.id} />;
}

function SeasonView({ id }: { id: string }) {
  const { SEASONS, FIELDS, TASKS, OBSERVATIONS, margin } = useCatalog();
  const { d, locale } = useI18n();
  const s = SEASONS.find((x) => x.id === id)!;
  const ledger = useDemo((st) => st.ledger);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(false);
  const fields = FIELDS.filter((f) => f.seasonId === s.id);
  const closed = s.status === "closed";
  const tasks = TASKS.filter((t) => fields.some((f) => f.id === t.fieldId)).sort((a, b) => a.due.localeCompare(b.due));
  const events = OBSERVATIONS.filter((o) => fields.some((f) => f.id === o.fieldId));
  const m = margin(ledger, s.id, "actual");
  const planned = margin(ledger, s.id, "planned");
  const committed = margin(ledger, s.id, "committed");

  const plan = (
    <div className="grid-2">
      <section className="surface surface-pad">
        <SectionHead title={d.farm.season.fields} />
        {fields.length ? <ul className="row-list">{fields.map((f) => <li key={f.id}><Link className="row-item" href={`/app/farm/fields/${f.id}`}><span style={{ flex: 1 }}><b>{lt(f.name, locale)}</b><span className="meta" style={{ display: "block" }}>{f.areaAcres} {d.units.acre} · {d.farm.stages[f.stage]}</span></span></Link></li>)}</ul>
          : <p className="meta">{d.common.notRecorded}</p>}
      </section>
      <section className="surface surface-pad">
        <SectionHead title={d.farm.season.planned} />
        <ul className="task-list">{tasks.map((t) => <li key={t.id}><span className="task-date num">{formatShort(t.due, locale)}</span><span style={{ flex: 1 }}>{lt(t.title, locale)} <span className="meta">· {d.farm.tasks.basis[t.basis]}</span></span></li>)}</ul>
        {!tasks.length && <p className="meta">{d.farm.tasks.empty}</p>}
      </section>
    </div>
  );
  const ev = (
    <section className="surface surface-pad">
      <SectionHead title={d.farm.season.events} action={!closed ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}><Plus aria-hidden />{d.farm.season.addEvent}</button> : undefined} />
      {events.length ? <ol className="timeline">{events.sort((a, b) => b.date.localeCompare(a.date)).map((o) => <li key={o.id}><b>{lt(o.type, locale)}</b>: {o.value}{o.unit ? ` ${o.unit}` : ""} <span className="meta">· {formatDate(o.date, locale)} · {lt(FIELDS.find((f) => f.id === o.fieldId)?.name, locale)}</span></li>)}</ol>
        : <p className="meta">{d.farm.obs.none}</p>}
    </section>
  );
  const res = (
    <div className="grid-3">
      {([["status.observed", m.totalCost, d.money.actual], ["planned", planned.totalCost, d.money.planned], ["committed", committed.totalCost, d.money.committed]] as const).map(([k, v, l]) => (
        <section key={k} className="surface surface-pad"><p className="label">{l} · {d.money.costs}</p><p className="kpi"><Money value={v} /></p></section>
      ))}
      <section className="surface surface-pad" style={{ gridColumn: "1 / -1", display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link className="btn btn-secondary" href="/app/money/ledger">{d.farm.season.viewLedger}</Link>
        <Link className="btn btn-quiet" href="/app/inputs">{d.farm.season.inventory}</Link>
        <Link className="btn btn-quiet" href="/app/farm/scenarios">{d.farm.season.comparePlans}</Link>
      </section>
    </div>
  );

  return (
    <>
      <PageHeader title={lt(s.name, locale)} intro={`${lt(s.crop, locale)} · ${formatDate(s.start, locale)} – ${formatDate(s.end, locale)}`}
        actions={closed ? <><button type="button" className="btn btn-primary" aria-disabled="true" aria-describedby="closed-r">{d.farm.season.addEvent}</button></>
          : <><button type="button" className="btn btn-primary" onClick={() => setOpen(true)}><Plus aria-hidden />{d.farm.season.addEvent}</button>
            <button type="button" className="btn btn-quiet" onClick={() => setDraft(true)}>{d.farm.season.editDraft}</button></>}>
        <div className="ctx-bar"><Status tone={s.status === "active" ? "ok" : "none"}>{d.farm.season.status[s.status]}</Status>
          {closed && <span id="closed-r" className="meta">{d.farm.season.closedNote}</span>}</div>
      </PageHeader>
      <div className="wrap stack">
        {draft && <Notice tone="info" title={d.farm.draft.saved} action={<button className="btn btn-quiet btn-sm" type="button" onClick={() => setDraft(false)}>{d.common.close}</button>} />}
        <Tabs label={lt(s.name, locale)} tabs={[{ id: "plan", label: d.farm.season.tabs.plan, content: plan }, { id: "events", label: d.farm.season.tabs.events, content: ev }, { id: "res", label: d.farm.season.tabs.resources, content: res }]} />
      </div>
      <ObservationDialog open={open} onOpenChange={setOpen} fieldId={fields[0]?.id} />
    </>
  );
}
