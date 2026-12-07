"use client";
import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { useDemo, useHydrated } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDateTime, DEMO_NOW } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";
import { Money, Notice, Status, SectionHead, DisabledReason } from "@/components/ui/primitives";
import { useActionRecords, toneOf } from "@/components/features/actions";
import type { ActionState } from "@/lib/demo/types";

export default function ActionDetail() {
  const { ACTIONS } = useCatalog();
  const { id } = useParams<{ id: string }>();
  if (!ACTIONS.some((a) => a.id === id)) notFound();
  return <View id={id} />;
}

function View({ id }: { id: string }) {
  const { NEXT_STATES, termsHash } = useCatalog();
  const { d, locale } = useI18n();
  const hydrated = useHydrated();
  const setAction = useDemo((s) => s.setAction);
  const { a, rec } = useActionRecords().find((x) => x.a.id === id)!;
  const [ack, setAck] = useState(false);
  const [msg, setMsg] = useState("");
  const [recon, setRecon] = useState(false);
  const [busy, setBusy] = useState(false);
  const liveRef = useRef<HTMLParagraphElement>(null);
  const t = a.terms;
  const expired = new Date(t.expires) < DEMO_NOW;
  const hash = termsHash(t);
  const move = (to: ActionState, note?: string) => {
    const allowed = NEXT_STATES[rec.state] ?? [];
    if (!allowed.includes(to)) return; // local state machine: illegal transitions are impossible
    setAction(a.id, { state: to, revision: rec.revision, history: [...rec.history, { state: to, at: new Date(DEMO_NOW.getTime() + rec.history.length * 60000).toISOString(), note }] });
  };
  const approve = () => {
    if (busy || !ack || expired) return;
    setBusy(true);
    move("APPROVED");
    setMsg(d.actions.approved);
    setTimeout(() => setBusy(false), 400);
  };
  const next = (NEXT_STATES[rec.state] ?? []).filter((s) => s !== "CANCELLED" && s !== "EXPIRED" && s !== "FAILED")[0];
  const cancellable = rec.state === "PREVIEWED" || rec.state === "APPROVED" || rec.state === "QUEUED";
  if (!hydrated) return <><PageHeader /><div className="wrap"><p className="meta">{d.common.loading}</p></div></>;

  return (
    <>
      <PageHeader title={lt(a.title, locale)} intro={`${lt(a.origin.label, locale)}`}
        actions={rec.state === "RECONCILIATION_REQUIRED" ? <button type="button" className="btn btn-primary" onClick={() => setRecon(true)}>{d.actions.reviewRecon}</button> : undefined}>
        <div className="ctx-bar"><Status tone={toneOf(rec.state)}>{d.actions.states[rec.state]}</Status><Link className="link" href={a.origin.href}>{d.actions.origin}</Link></div>
      </PageHeader>
      <div className="wrap stack">
        <p ref={liveRef} role="status" className={msg ? "notice notice-ok" : "sr-only"} style={{ margin: 0 }}>{msg}</p>
        <div className="grid-main">
          <section className="surface surface-pad stack" aria-labelledby="terms-h">
            <SectionHead id="terms-h" title={d.actions.terms} />
            <p className="kpi" style={{ fontSize: 36, margin: 0 }}><Money value={t.total} exact /></p>
            <dl className="kv">
              <dt>{d.actions.recipient}</dt><dd>{lt(t.recipient, locale)}</dd>
              <dt>{d.actions.item}</dt><dd>{lt(t.item, locale)}</dd>
              <dt>{d.actions.qty}</dt><dd>{t.qty}</dd>
              <dt>{d.actions.unitCost}</dt><dd><Money value={t.unitCost} exact /></dd>
              <dt>{d.actions.fees}</dt><dd><Money value={t.fees} exact /></dd>
              <dt>{d.actions.delivery}</dt><dd>{lt(t.delivery, locale)}</dd>
              <dt>{d.actions.cancellation}</dt><dd>{lt(t.cancellation, locale)}</dd>
              <dt>{d.actions.shared}</dt><dd>{lt(t.sharedData, locale)}</dd>
              <dt>{d.actions.versions}</dt><dd className="num">{t.versions}</dd>
              <dt>{d.actions.expiry}</dt><dd>{formatDateTime(t.expires, locale)}</dd>
              <dt>{d.actions.fingerprint}</dt><dd className="num" style={{ fontFamily: "ui-monospace, monospace" }}>{hash}</dd>
            </dl>
            {rec.state === "PREVIEWED" && (expired ? <Notice tone="bad" title={d.actions.expiredBlock} /> : (
              <div className="stack approve-box">
                <label className="check"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /><span>{d.actions.ack}</span></label>
                <div className="form-actions">
                  <button type="button" className="btn btn-primary" disabled={!ack || busy} aria-busy={busy} aria-describedby={!ack ? "ack-r" : undefined} onClick={approve}><ShieldCheck aria-hidden />{d.actions.approve}</button>
                  <span style={{ width: 16 }} aria-hidden />
                  <button type="button" className="btn btn-secondary" onClick={() => { move("CANCELLED", "rejected"); setMsg(d.actions.rejected); }}>{d.actions.reject}</button>
                </div>
                {!ack && <DisabledReason id="ack-r">{d.actions.ack}</DisabledReason>}
              </div>
            ))}
            {rec.state !== "PREVIEWED" && cancellable && <button type="button" className="btn btn-secondary" onClick={() => { move("CANCELLED"); setMsg(d.actions.cancelled); }}>{d.actions.cancel}</button>}
            {next && rec.state !== "PREVIEWED" && rec.state !== "RECONCILIATION_REQUIRED" && (
              <button type="button" className="btn btn-quiet btn-sm demo-ctl" onClick={() => move(next)}>{d.actions.simulate}: {d.actions.states[next]}</button>
            )}
            <p className="meta">{d.common.noRealTransactions}</p>
          </section>
          <aside className="stack">
            <section className="surface surface-pad">
              <SectionHead title={d.actions.timeline} />
              <ol className="timeline">{rec.history.map((h, i) => <li key={i}><Status tone={toneOf(h.state)}>{d.actions.states[h.state]}</Status> <span className="meta">{formatDateTime(h.at, locale)}</span>{h.note && h.note !== "rejected" && <p className="meta" style={{ margin: "4px 0 0" }}>{h.note}</p>}</li>)}</ol>
            </section>
            {a.receipts && <section className="surface surface-pad"><SectionHead title={d.actions.receipts} /><ul className="bullets">{a.receipts.map((r, i) => <li key={i}>{lt(r, locale)}</li>)}</ul></section>}
            <section className="surface surface-pad"><SectionHead title={d.actions.policy} /><p className="meta" style={{ margin: 0 }}>{d.actions.policyBody}</p></section>
          </aside>
        </div>
      </div>
      <Dialog open={recon} onOpenChange={setRecon} variant="sheet" title={d.actions.reconTitle} description={d.actions.reconBody}
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setRecon(false)}>{d.actions.keepOpen}</button><button type="button" className="btn btn-primary" onClick={() => { move("RECONCILED", "accepted provider change"); setRecon(false); setMsg(d.actions.reconciled); }}>{d.actions.acceptChange}</button></>}>
        {rec.history.filter((h) => h.note).map((h, i) => <Notice key={i} tone="warn" title={d.actions.states[h.state]}>{h.note}</Notice>)}
      </Dialog>
    </>
  );
}
