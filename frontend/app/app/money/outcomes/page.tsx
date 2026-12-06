"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { useState } from "react";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { Dialog } from "@/components/ui/Dialog";
import { Status, SectionHead } from "@/components/ui/primitives";

export default function OutcomesPage() {
  const { OUTCOMES } = useCatalog();
  const { d, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [cmp, setCmp] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [value, setValue] = useState("");
  const [drafts, setDrafts] = useState<{ title: string; value: string }[]>([]);
  const [msg, setMsg] = useState("");
  const tone = { verified: "ok", reported: "warn", partial: "info", estimated: "none" } as const;
  const sel = OUTCOMES.find((o) => o.id === cmp);

  return (
    <>
      <PageHeader actions={<button type="button" className="btn btn-primary" onClick={() => setOpen(true)}><Plus aria-hidden />{d.money.outcome.record}</button>} />
      <div className="wrap stack">
        {msg && <p role="status" className="notice notice-ok" style={{ margin: 0 }}>{msg}</p>}
        <ul className="row-list surface" style={{ padding: "0 16px" }}>
          {OUTCOMES.map((o) => (
            <li key={o.id} className="task-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ margin: 0, fontWeight: 760 }}>{lt(o.title, locale)} — <span className="num">{o.value}</span></p>
                <p className="meta" style={{ margin: "2px 0" }}>{d.money.outcome.evidence}: {lt(o.evidence, locale)}</p>
              </div>
              <div className="task-acts">
                <Status tone={tone[o.state]}>{d.money.outcome.states[o.state]}</Status>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setCmp(o.id)}>{d.money.outcome.compare}</button>
                {o.ledgerId && <Link className="btn btn-quiet btn-sm" href="/app/money/ledger">{d.money.outcome.openLedger}</Link>}
                {o.actionId && <Link className="btn btn-quiet btn-sm" href={`/app/actions/${o.actionId}`}>{d.money.outcome.openAction}</Link>}
              </div>
            </li>
          ))}
          {drafts.map((x, i) => (
            <li key={`dr${i}`} className="task-row"><div style={{ flex: 1 }}><p style={{ margin: 0, fontWeight: 760 }}>{x.title} — {x.value}</p></div>
              <div className="task-acts"><Status tone="info">{d.status.draft}</Status><button type="button" className="btn btn-quiet btn-sm" onClick={() => { setTitle(x.title); setValue(x.value); setDrafts(drafts.filter((_, k) => k !== i)); setOpen(true); }}>{d.money.outcome.correct}</button></div></li>
          ))}
        </ul>
      </div>
      <Dialog open={open} onOpenChange={setOpen} variant="sheet" title={d.money.outcome.record} description={d.common.demoBadge}
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>{d.common.cancel}</button>
          <button type="button" className="btn btn-primary" disabled={!title.trim() || !value.trim()} onClick={() => { setDrafts([...drafts, { title: title.trim().slice(0, 80), value: value.trim().slice(0, 40) }]); setTitle(""); setValue(""); setOpen(false); setMsg(d.money.outcome.recorded); }}>{d.common.saveDraft}</button></>}>
        <div className="stack">
          <label className="fld"><span className="label">{d.money.ledger.description}</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="fld"><span className="label">{d.farm.obs.value}</span><input className="input" value={value} onChange={(e) => setValue(e.target.value)} /></label>
          <p className="meta">{d.money.outcome.draftNote}</p>
        </div>
      </Dialog>
      <Dialog open={!!sel} onOpenChange={(o) => !o && setCmp(null)} variant="sheet" title={d.money.outcome.compare} description={sel ? lt(sel.title, locale) : ""}>
        {sel && (<div className="stack">
          <SectionHead title={d.money.outcome.evidence} />
          <dl className="kv"><dt>{d.money.outcome.states[sel.state]}</dt><dd>{sel.value}</dd><dt>{d.common.source}</dt><dd>{lt(sel.evidence, locale)}</dd></dl>
          <p className="meta">{d.money.outcome.stateHelp[sel.state]}</p>
        </div>)}
      </Dialog>
    </>
  );
}
