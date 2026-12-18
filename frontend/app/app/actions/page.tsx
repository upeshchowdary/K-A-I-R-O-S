"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n, fmt } from "@/lib/i18n";
import { useHydrated } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDateTime } from "@/lib/format";
import { PillGroup } from "@/components/ui/PillGroup";
import { Money, Status, EmptyState, Notice } from "@/components/ui/primitives";
import { useActionRecords, IN_PROGRESS, DONE, toneOf } from "@/components/features/actions";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { useMotion } from "@/components/layout/Prefs";

type Tab = "review" | "progress" | "history";

/**
 * An inbox: the actions on the left, the chosen one's exact terms and status trail on the right (stacked on
 * narrow screens). Nothing is approved here; approval happens on the action's own page.
 */
export default function ActionsPage() {
  const { d, locale } = useI18n();
  const hydrated = useHydrated();
  const full = useMotion() === "full";
  const all = useActionRecords();
  const pending = all.filter((x) => x.rec.state === "PREVIEWED");
  const progress = all.filter((x) => IN_PROGRESS.includes(x.rec.state));
  const history = all.filter((x) => DONE.includes(x.rec.state));
  const [tab, setTab] = useState<Tab>("review");
  const [picked, setPicked] = useState<string | null>(null);

  usePageControl("actions", (patch) => {
    if (patch.tab === "review" || patch.tab === "progress" || patch.tab === "history") setTab(patch.tab);
  });
  const rows = tab === "review" ? pending : tab === "progress" ? progress : history;
  const sel = rows.find((x) => x.a.id === picked) ?? rows[0];

  return (
    <>
      <PageHeader actions={pending[0] ? <TactileButton variant="primary" tactical href={`/app/actions/${pending[0].a.id}`}>{d.actions.reviewNext}</TactileButton>
        : <button type="button" className="btn btn-primary" aria-disabled="true">{d.actions.reviewNext}</button>} />
      <div className="wrap stack">
        <Notice tone="info" title={d.actions.demoNote} />
        {!hydrated ? <p className="meta">{d.common.loading}</p> : (
          <>
            <PillGroup label={d.routes.actions.title} value={tab} onChange={(v) => { setTab(v); setPicked(null); }} options={[
              ["review", `${d.actions.tabs.review} (${pending.length})`], ["progress", `${d.actions.tabs.progress} (${progress.length})`], ["history", `${d.actions.tabs.history} (${history.length})`],
            ] as const} />
            {rows.length === 0 ? <EmptyState title={d.actions.none} /> : (
              <div className="ax">
                <ul className="ax-list">
                  {rows.map(({ a, rec }) => {
                    const on = sel?.a.id === a.id;
                    return (
                      <li key={a.id}>
                        <button type="button" className="ax-row" aria-pressed={on} aria-label={fmt(d.actions.previewOf, { title: lt(a.title, locale) })} onClick={() => setPicked(a.id)}>
                          <span className="ax-t">{lt(a.title, locale)}</span>
                          <span className="ax-m meta">{lt(a.origin.label, locale)} · {formatDateTime(rec.history.at(-1)!.at, locale)}</span>
                          <span className="ax-s">
                            <Status tone={toneOf(rec.state)}>{d.actions.states[rec.state]}</Status>
                            {a.terms.total > 0 && <b className="num"><Money value={a.terms.total} exact /></b>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {sel && (
                  <section className="ax-pane" aria-label={d.actions.preview} aria-live="polite">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div key={sel.a.id} initial={full ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }} exit={full ? { opacity: 0, y: -6 } : undefined}
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
                        <p className="ax-k"><Status tone={toneOf(sel.rec.state)}>{d.actions.states[sel.rec.state]}</Status></p>
                        <h2 className="ax-h">{lt(sel.a.title, locale)}</h2>
                        <p className="meta">{lt(sel.a.origin.label, locale)}</p>
                        {sel.a.terms.total > 0 && <p className="ax-total num"><Money value={sel.a.terms.total} exact /></p>}
                        <dl className="kv ax-kv">
                          <dt>{d.actions.recipient}</dt><dd>{lt(sel.a.terms.recipient, locale)}</dd>
                          <dt>{d.actions.item}</dt><dd>{lt(sel.a.terms.item, locale)}</dd>
                          <dt>{d.actions.qty}</dt><dd className="num">{sel.a.terms.qty}</dd>
                          <dt>{d.actions.unitCost}</dt><dd className="num"><Money value={sel.a.terms.unitCost} exact /></dd>
                          <dt>{d.actions.fees}</dt><dd className="num"><Money value={sel.a.terms.fees} exact /></dd>
                          <dt>{d.actions.delivery}</dt><dd>{lt(sel.a.terms.delivery, locale)}</dd>
                          <dt>{d.actions.expiry}</dt><dd className="num">{formatDateTime(sel.a.terms.expires, locale)}</dd>
                        </dl>
                        <h3 className="ax-sub">{d.actions.statusTrail}</h3>
                        <ol className="ax-trail">
                          {sel.rec.history.map((h, i) => (
                            <li key={i} data-tone={toneOf(h.state)}><span>{d.actions.states[h.state]}</span><span className="meta num">{formatDateTime(h.at, locale)}</span></li>
                          ))}
                        </ol>
                        <TactileButton variant={sel.rec.state === "PREVIEWED" ? "primary" : "secondary"} href={`/app/actions/${sel.a.id}`}>
                          {sel.rec.state === "PREVIEWED" ? d.actions.openReview : d.actions.openAction}<ArrowUpRight aria-hidden />
                        </TactileButton>
                      </motion.div>
                    </AnimatePresence>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
