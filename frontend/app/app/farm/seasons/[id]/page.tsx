"use client";
import Link from "next/link";
import { useAllFields, useCatalog } from "@/lib/data";
import { notFound, useParams } from "next/navigation";
import { useState } from "react";
import { PenLine, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate, formatShort } from "@/lib/format";
import { Tabs } from "@/components/ui/Tabs";
import { Status, Notice, SectionHead, Money } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { ObservationDialog } from "@/components/features/farm";

export default function SeasonPage() {
  const { SEASONS } = useCatalog();
  const { id } = useParams<{ id: string }>();
  const s = SEASONS.find((x) => x.id === id);
  if (!s) notFound();
  return <SeasonView id={s.id} />;
}

function SeasonView({ id }: { id: string }) {
  const { SEASONS, TASKS, OBSERVATIONS, margin } = useCatalog();
  const allFields = useAllFields().data ?? [];
  const { d } = useI18n();
  const s = SEASONS.find((x) => x.id === id)!;
  const ledger = useDemo((st) => st.ledger);
  const savedNote = useDemo((st) => st.seasonNotes[id]);
  const saveSeasonNote = useDemo((st) => st.saveSeasonNote);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [sowDate, setSowDate] = useState(savedNote?.sowDate ?? s.start);
  const [targetMoisture, setTargetMoisture] = useState(savedNote?.targetMoisture ?? "20");
  const [noteText, setNoteText] = useState(savedNote?.note ?? "");

  const fields = allFields.filter((f) => f.seasonId === s.id);
  const closed = s.status === "closed";
  const tasks = TASKS.filter((t) => fields.some((f) => f.id === t.fieldId)).sort((a, b) => a.due.localeCompare(b.due));
  const events = OBSERVATIONS.filter((o) => fields.some((f) => f.id === o.fieldId));
  const m = margin(ledger, s.id, "actual");
  const planned = margin(ledger, s.id, "planned");
  const committed = margin(ledger, s.id, "committed");

  const openEditor = () => {
    setSowDate(savedNote?.sowDate ?? s.start);
    setTargetMoisture(savedNote?.targetMoisture ?? "20");
    setNoteText(savedNote?.note ?? "");
    setSavedBanner(false);
    setEditing((v) => !v);
  };

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    saveSeasonNote(s.id, {
      sowDate: sowDate.trim() || undefined,
      targetMoisture: targetMoisture.trim() || undefined,
      note: noteText.trim() || undefined,
    });
    setEditing(false);
    setSavedBanner(true);
  };

  const plan = (
    <div className="grid-2">
      <section className="surface surface-pad">
        <SectionHead title={d.farm.season.fields} />
        {fields.length ? (
          <ul className="row-list">
            {fields.map((f) => (
              <li key={f.id}>
                <Link className="row-item" href={`/app/farm/fields/${f.id}`}>
                  <span style={{ flex: 1 }}>
                    <b>{lt(f.name, "en")}</b>
                    <span className="meta num" style={{ display: "block" }}>
                      {f.areaAcres} {d.units.acre} · {d.farm.stages[f.stage]}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="meta">{d.common.notRecorded}</p>}
      </section>
      <section className="surface surface-pad">
        <SectionHead title={d.farm.season.planned} />
        <ul className="task-list">
          {tasks.map((t) => (
            <li key={t.id}>
              <span className="task-date num">{formatShort(t.due, "en")}</span>
              <span style={{ flex: 1 }}>
                {lt(t.title, "en")} <span className="meta">· {d.farm.tasks.basis[t.basis]}</span>
              </span>
            </li>
          ))}
        </ul>
        {!tasks.length && <p className="meta">{d.farm.tasks.empty}</p>}
      </section>
    </div>
  );

  const ev = (
    <section className="surface surface-pad">
      <SectionHead
        title={d.farm.season.events}
        action={
          !closed ? (
            <TactileButton variant="secondary" size="sm" onClick={() => setOpen(true)}>
              <Plus aria-hidden />{d.farm.season.addEvent}
            </TactileButton>
          ) : undefined
        }
      />
      {events.length ? (
        <ol className="timeline">
          {events.sort((a, b) => b.date.localeCompare(a.date)).map((o) => (
            <li key={o.id}>
              <b>{lt(o.type, "en")}</b>: <span className="num">{o.value}{o.unit ? ` ${o.unit}` : ""}</span>{" "}
              <span className="meta">· {formatDate(o.date, "en")} · {lt(allFields.find((f) => f.id === o.fieldId)?.name, "en")}</span>
            </li>
          ))}
        </ol>
      ) : <p className="meta">{d.farm.obs.none}</p>}
    </section>
  );

  const res = (
    <div className="grid-3">
      {([
        ["status.observed", m.totalCost, d.money.actual],
        ["planned", planned.totalCost, d.money.planned],
        ["committed", committed.totalCost, d.money.committed],
      ] as const).map(([k, v, l]) => (
        <section key={k} className="surface surface-pad">
          <p className="label">{l} · {d.money.costs}</p>
          <p className="kpi num"><Money value={v} /></p>
        </section>
      ))}
      <section className="surface surface-pad" style={{ gridColumn: "1 / -1", display: "flex", gap: 12, flexWrap: "wrap" }}>
        <TactileButton variant="secondary" href="/app/money/ledger">{d.farm.season.viewLedger}</TactileButton>
        <TactileButton variant="quiet" href="/app/inputs">{d.farm.season.inventory}</TactileButton>
        <TactileButton variant="quiet" href="/app/farm/scenarios">{d.farm.season.comparePlans}</TactileButton>
      </section>
    </div>
  );

  return (
    <>
      <PageHeader
        title={lt(s.name, "en")}
        intro={`${lt(s.crop, "en")} · ${formatDate(s.start, "en")} – ${formatDate(s.end, "en")}`}
        actions={
          closed ? (
            <TactileButton variant="primary" disabled ariaDescribedBy="closed-r">
              {d.farm.season.addEvent}
            </TactileButton>
          ) : (
            <>
              <TactileButton variant="primary" magnetic onClick={() => setOpen(true)}>
                <Plus aria-hidden />{d.farm.season.addEvent}
              </TactileButton>
              <TactileButton variant="secondary" onClick={openEditor}>
                <PenLine aria-hidden />{d.farm.season.editDraft}
              </TactileButton>
            </>
          )
        }
      >
        <div className="ctx-bar">
          <Status tone={s.status === "active" ? "ok" : "none"}>{d.farm.season.status[s.status]}</Status>
          {closed && <span id="closed-r" className="meta">{d.farm.season.closedNote}</span>}
        </div>
      </PageHeader>
      <div className="wrap stack">
        {savedBanner && (
          <Notice
            tone="ok"
            title={d.farm.draft.saved}
            action={<TactileButton variant="quiet" size="sm" onClick={() => setSavedBanner(false)}>{d.common.close}</TactileButton>}
          />
        )}

        {editing && !closed && (
          <form className="surface surface-pad stack" onSubmit={handleSaveNote}>
            <SectionHead
              title={d.farm.season.editDraft}
              sub="Saved locally on this device for your seasonal planning notes."
            />
            <div className="form-grid">
              <label className="fld">
                <span className="label">Sow / transplant date</span>
                <input type="date" className="input" value={sowDate} onChange={(e) => setSowDate(e.target.value)} />
              </label>
              <label className="fld">
                <span className="label">Target harvest moisture (%)</span>
                <input
                  className="input num"
                  inputMode="decimal"
                  value={targetMoisture}
                  onChange={(e) => setTargetMoisture(e.target.value.replace(/[^0-9.]/g, "").slice(0, 6))}
                  placeholder="20"
                />
              </label>
            </div>
            <label className="fld">
              <span className="label">Season sow &amp; harvest note</span>
              <textarea
                className="textarea"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value.slice(0, 280))}
                placeholder="Notes on variety timing, canal schedule, or target moisture at harvest..."
              />
            </label>
            <div className="form-actions">
              <TactileButton type="submit" variant="primary" tactical>
                {d.common.saveDraft}
              </TactileButton>
              <TactileButton variant="secondary" onClick={() => setEditing(false)}>
                {d.common.cancel}
              </TactileButton>
            </div>
          </form>
        )}

        {!editing && (savedNote?.sowDate || savedNote?.targetMoisture || savedNote?.note) && (
          <section className="surface surface-pad">
            <SectionHead
              title="Season draft notes"
              action={
                !closed ? (
                  <TactileButton variant="quiet" size="sm" onClick={openEditor}>
                    <PenLine aria-hidden />{d.common.edit}
                  </TactileButton>
                ) : undefined
              }
            />
            <dl className="kv">
              {savedNote.sowDate && <><dt>Sow / transplant target</dt><dd className="num">{formatDate(savedNote.sowDate, "en")}</dd></>}
              {savedNote.targetMoisture && <><dt>Target harvest moisture</dt><dd className="num">{savedNote.targetMoisture}%</dd></>}
              {savedNote.note && <><dt>Season note</dt><dd>{savedNote.note}</dd></>}
            </dl>
          </section>
        )}

        <Tabs
          label={lt(s.name, "en")}
          tabs={[
            { id: "plan", label: d.farm.season.tabs.plan, content: plan },
            { id: "events", label: d.farm.season.tabs.events, content: ev },
            { id: "res", label: d.farm.season.tabs.resources, content: res },
          ]}
        />
      </div>
      <ObservationDialog open={open} onOpenChange={setOpen} fieldId={fields[0]?.id} />
    </>
  );
}
