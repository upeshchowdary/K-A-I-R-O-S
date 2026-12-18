"use client";
import Link from "next/link";
import { notFound, useParams, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { useDemo, useHydrated } from "@/lib/store";
import { lt, type ActionState } from "@/lib/demo/types";
import { formatDateTime, DEMO_NOW, type Paise } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";
import { Money, Notice, Status, SectionHead, DisabledReason } from "@/components/ui/primitives";
import { useActionRecords, toneOf } from "@/components/features/actions";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";

export default function ActionDetail() {
  const { ACTIONS } = useCatalog();
  const { id } = useParams<{ id: string }>();
  if (!ACTIONS.some((a) => a.id === id)) notFound();
  return <Suspense><View id={id} /></Suspense>;
}

function View({ id }: { id: string }) {
  const { NEXT_STATES, QUOTES, PRODUCTS, termsHash } = useCatalog();
  const { d, locale } = useI18n();
  const params = useSearchParams();
  const hydrated = useHydrated();
  const setAction = useDemo((s) => s.setAction);
  const { a, rec } = useActionRecords().find((x) => x.a.id === id)!;
  const [ack, setAck] = useState(false);
  const [msg, setMsg] = useState("");
  const [recon, setRecon] = useState(false);
  const [busy, setBusy] = useState(false);
  const liveRef = useRef<HTMLParagraphElement>(null);

  const getEffectiveTerms = () => {
    if (a.id !== "act-input-order") return a.terms;
    const quoteId = params.get("quoteId");
    if (quoteId) {
      const q = QUOTES.find((x) => x.id === quoteId);
      if (q) {
        const prod = PRODUCTS.find((p) => p.id === q.productId);
        return {
          ...a.terms,
          recipient: q.seller,
          item: prod ? prod.name : a.terms.item,
          qty: `${q.packs} × ${q.packG} g`,
          unitCost: q.price,
          fees: q.delivery,
          total: (q.price + q.delivery) as Paise,
          delivery: q.terms,
          versions: `quote ${q.id} · rule table sample-v3`,
          expires: q.validTo,
        };
      }
    }
    if (params.get("from") === "check") {
      const prod = PRODUCTS.find((p) => p.id === params.get("productId"));
      const qtyG = Number(params.get("qty"));
      const totalP = Number(params.get("total"));
      if (prod && Number.isSafeInteger(totalP) && totalP >= 0) {
        return {
          ...a.terms,
          item: prod.name,
          qty: qtyG > 0 ? `${qtyG >= 1000 ? `${(qtyG / 1000).toFixed(2)} kg` : `${qtyG} g`}` : a.terms.qty,
          unitCost: totalP as Paise,
          fees: 0 as Paise,
          total: totalP as Paise,
          versions: `purchase-check · ${prod.id}`,
        };
      }
    }
    return a.terms;
  };
  const t = getEffectiveTerms();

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
      <PageHeader title={lt(a.title, locale)}
        actions={rec.state === "RECONCILIATION_REQUIRED" ? <TactileButton variant="primary" tactical onClick={() => setRecon(true)}>{d.actions.reviewRecon}</TactileButton> : undefined}>
        <div className="ctx-bar ax-ctx"><Status tone={toneOf(rec.state)}>{d.actions.states[rec.state]}</Status><Link className="ax-origin" href={a.origin.href}>{lt(a.origin.label, locale)}<ArrowUpRight aria-hidden /></Link></div>
      </PageHeader>
      <div className="wrap stack">
        <p ref={liveRef} role="status" className={msg ? "notice notice-ok" : "sr-only"} style={{ margin: 0 }}>{msg}</p>
        <div className="grid-main">
          <Reveal>
            <section className="surface surface-pad stack" aria-labelledby="terms-h">
              <header className="ax-head">
                <h2 id="terms-h" className="ax-h">{d.actions.terms}</h2>
                <div className="ax-total">
                  <span className="ax-k">{d.actions.toPay}</span>
                  <span className="ax-sum num"><Money value={t.total} exact /></span>
                </div>
              </header>
              <div className="ax-groups">
                <section className="ax-group" aria-label={d.actions.groupOrder}>
                  <h3>{d.actions.groupOrder}</h3>
                  <dl className="kv">
                    <dt>{d.actions.recipient}</dt><dd>{lt(t.recipient, locale)}</dd>
                    <dt>{d.actions.item}</dt><dd>{lt(t.item, locale)}</dd>
                    <dt>{d.actions.qty}</dt><dd className="num">{t.qty}</dd>
                    <dt>{d.actions.unitCost}</dt><dd className="num"><Money value={t.unitCost} exact /></dd>
                    <dt>{d.actions.fees}</dt><dd className="num"><Money value={t.fees} exact /></dd>
                    <dt className="ax-tot">{d.actions.total}</dt><dd className="num ax-tot"><Money value={t.total} exact /></dd>
                  </dl>
                </section>
                <section className="ax-group" aria-label={d.actions.groupTerms}>
                  <h3>{d.actions.groupTerms}</h3>
                  <dl className="kv">
                    <dt>{d.actions.delivery}</dt><dd>{lt(t.delivery, locale)}</dd>
                    <dt>{d.actions.cancellation}</dt><dd>{lt(t.cancellation, locale)}</dd>
                    <dt>{d.actions.shared}</dt><dd>{lt(t.sharedData, locale)}</dd>
                  </dl>
                </section>
                <section className="ax-group ax-record" aria-label={d.actions.groupRecord}>
                  <h3>{d.actions.groupRecord}</h3>
                  <dl className="kv">
                    <dt>{d.actions.versions}</dt><dd className="num">{t.versions}</dd>
                    <dt>{d.actions.expiry}</dt><dd className="num">{formatDateTime(t.expires, locale)}</dd>
                    <dt>{d.actions.fingerprint}</dt><dd className="num mono">{hash}</dd>
                  </dl>
                </section>
              </div>
              {rec.state === "PREVIEWED" && (expired ? <Notice tone="bad" title={d.actions.expiredBlock} /> : (
                <div className="stack approve-box">
                  <label className="check"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /><span>{d.actions.ack}</span></label>
                  <div className="form-actions">
                    <TactileButton variant="primary" tactical busy={busy} disabled={!ack || busy} ariaDescribedBy={!ack ? "ack-r" : undefined} onClick={approve}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><ShieldCheck aria-hidden />{d.actions.approve}</span>
                    </TactileButton>
                    <span style={{ width: 8 }} aria-hidden />
                    <TactileButton variant="secondary" onClick={() => { move("CANCELLED", "rejected"); setMsg(d.actions.rejected); }}>{d.actions.reject}</TactileButton>
                  </div>
                  {!ack && <DisabledReason id="ack-r">{d.actions.ack}</DisabledReason>}
                </div>
              ))}
              {rec.state !== "PREVIEWED" && cancellable && <div><TactileButton variant="secondary" onClick={() => { move("CANCELLED"); setMsg(d.actions.cancelled); }}>{d.actions.cancel}</TactileButton></div>}
              {next && rec.state !== "PREVIEWED" && rec.state !== "RECONCILIATION_REQUIRED" && (
                <div><TactileButton variant="quiet" size="sm" className="demo-ctl" onClick={() => move(next)}>{d.actions.simulate}: {d.actions.states[next]}</TactileButton></div>
              )}
              <p className="meta">{d.common.noRealTransactions}</p>
            </section>
          </Reveal>
          <aside className="stack">
            <Reveal delay={0.05}>
              <section className="surface surface-pad">
                <SectionHead title={d.actions.timeline} />
                <ol className="timeline ax-steps">{rec.history.map((h, i) => <li key={i}><Status tone={toneOf(h.state)}>{d.actions.states[h.state]}</Status> <span className="meta num">{formatDateTime(h.at, locale)}</span>{h.note && h.note !== "rejected" && <p className="meta" style={{ margin: "4px 0 0" }}>{h.note}</p>}</li>)}</ol>
              </section>
            </Reveal>
            {a.receipts && <section className="surface surface-pad"><SectionHead title={d.actions.receipts} /><ul className="bullets">{a.receipts.map((r, i) => <li key={i}>{lt(r, locale)}</li>)}</ul></section>}
            <section className="surface surface-pad"><SectionHead title={d.actions.policy} /><p className="meta" style={{ margin: 0 }}>{d.actions.policyBody}</p></section>
          </aside>
        </div>
      </div>
      <Dialog open={recon} onOpenChange={setRecon} variant="sheet" title={d.actions.reconTitle} description={d.actions.reconBody}
        footer={<><TactileButton variant="secondary" onClick={() => setRecon(false)}>{d.actions.keepOpen}</TactileButton><TactileButton variant="primary" tactical onClick={() => { move("RECONCILED", "accepted provider change"); setRecon(false); setMsg(d.actions.reconciled); }}>{d.actions.acceptChange}</TactileButton></>}>
        {rec.history.filter((h) => h.note).map((h, i) => <Notice key={i} tone="warn" title={d.actions.states[h.state]}>{h.note}</Notice>)}
      </Dialog>
    </>
  );
}
