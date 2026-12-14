"use client";
import { useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { useHydrated } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDateTime } from "@/lib/format";
import { Tabs } from "@/components/ui/Tabs";
import { Money, Status, EmptyState, Notice } from "@/components/ui/primitives";
import { useActionRecords, IN_PROGRESS, DONE, toneOf } from "@/components/features/actions";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";

export default function ActionsPage() {
  const { d, locale } = useI18n();
  const hydrated = useHydrated();
  const all = useActionRecords();
  const pending = all.filter((x) => x.rec.state === "PREVIEWED");
  const [tab, setTab] = useState("review");

  usePageControl("actions", (patch) => {
    if (patch.tab === "review" || patch.tab === "progress" || patch.tab === "history") setTab(patch.tab);
  });
  const list = (rows: typeof all) => rows.length === 0 ? <EmptyState title={d.actions.none} /> : (
    <ul className="row-list surface" style={{ padding: "0 16px" }}>
      {rows.map(({ a, rec }) => (
        <li key={a.id} className="task-row">
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0 }}><Link className="dir-name" href={`/app/actions/${a.id}`}>{lt(a.title, locale)}</Link></p>
            <p className="meta" style={{ margin: "2px 0" }}>{lt(a.origin.label, locale)} · {formatDateTime(rec.history.at(-1)!.at, locale)}</p>
          </div>
          <div className="task-acts">
            {a.terms.total > 0 && <span className="num" style={{ fontWeight: 800 }}><Money value={a.terms.total} exact /></span>}
            <Status tone={toneOf(rec.state)}>{d.actions.states[rec.state]}</Status>
            <TactileButton variant="secondary" size="sm" href={`/app/actions/${a.id}`}>{d.actions.view}</TactileButton>
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <PageHeader actions={pending[0] ? <TactileButton variant="primary" tactical href={`/app/actions/${pending[0].a.id}`}>{d.actions.reviewNext}</TactileButton>
        : <button type="button" className="btn btn-primary" aria-disabled="true">{d.actions.reviewNext}</button>} />
      <div className="wrap stack">
        <Notice tone="info" title={d.actions.demoNote} />
        {!hydrated ? <p className="meta">{d.common.loading}</p> : (
          <Reveal>
            <Tabs label={d.routes.actions.title} value={tab} onValueChange={setTab} tabs={[
              { id: "review", label: `${d.actions.tabs.review} (${pending.length})`, content: list(pending) },
              { id: "progress", label: `${d.actions.tabs.progress} (${all.filter((x) => IN_PROGRESS.includes(x.rec.state)).length})`, content: list(all.filter((x) => IN_PROGRESS.includes(x.rec.state))) },
              { id: "history", label: d.actions.tabs.history, content: list(all.filter((x) => DONE.includes(x.rec.state))) },
            ]} />
          </Reveal>
        )}
      </div>
    </>
  );
}
