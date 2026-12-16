"use client";
import { notFound, useParams } from "next/navigation";
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { Notice, SectionHead, Status } from "@/components/ui/primitives";
import { TriStatus, useFacts, useSchemeResult } from "@/components/features/schemes";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

export default function SchemeDetail() {
  const { SCHEMES } = useCatalog();
  const { id } = useParams<{ id: string }>();
  if (!SCHEMES.some((s) => s.id === id)) notFound();
  return <View id={id} />;
}

function View({ id }: { id: string }) {
  const { FACT_LABELS } = useCatalog();
  const { d, locale } = useI18n();
  const st = useDemo();
  const { setFact } = useFacts();
  const r = useSchemeResult(id);
  const [evalAt, setEvalAt] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const checked = st.checklist[id] ?? [];
  const toggleDoc = (k: string) => st.set("checklist", { ...st.checklist, [id]: checked.includes(k) ? checked.filter((x) => x !== k) : [...checked, k] });
  const factKeys = [...r.known, ...r.missing];
  const passingCount = r.clauses.filter((c) => c.v === true).length;
  const blockingCount = r.clauses.filter((c) => c.v === false).length;
  const unknownCount = r.clauses.filter((c) => c.v === null).length;

  const handleEvaluate = () => {
    setEvalAt(new Date().toLocaleTimeString("en-IN", { hour12: false }));
  };

  usePageControl("scheme_detail", (patch) => {
    if (patch.evaluate === true) handleEvaluate();
  });

  const handleSaveChecklist = () => {
    st.set("checklist", { ...st.checklist, [id]: [...checked] });
    setSavedAt(new Date().toLocaleTimeString("en-IN", { hour12: false }));
  };

  return (
    <>
      <PageHeader title={lt(r.s.title, locale)} intro={lt(r.s.summary, locale)}
        actions={<TactileButton variant="primary" tactical onClick={handleEvaluate}>{d.schemes.evaluate}</TactileButton>} />
      <div className="wrap stack">
        <Notice tone="info" title={d.schemes.synthetic}>{d.schemes.disclaimer}</Notice>
        <Reveal>
          <section className="surface surface-pad focal-soft stack" aria-live="polite" style={{ gap: 10 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <TriStatus v={r.overall} />
              <Status tone="ok"><span className="num">{passingCount}</span> passing</Status>
              {blockingCount > 0 && <Status tone="bad"><span className="num">{blockingCount}</span> blocking</Status>}
              {unknownCount > 0 && <Status tone="none"><span className="num">{unknownCount}</span> unknown</Status>}
            </div>
            {evalAt && (
              <p role="status" className="meta" style={{ margin: 0 }}>
                Evaluated at <span className="num">{evalAt}</span> · {lt(r.s.authority, locale)} · {d.schemes.version} {r.s.version} · {d.schemes.effective} {formatDate(r.s.effective, locale)} → {formatDate(r.s.expires, locale)}
              </p>
            )}
            {r.missing.length > 0 && <p style={{ margin: 0 }}><b>{d.schemes.nextFact}:</b> {lt(FACT_LABELS[r.missing[0]!], locale)}</p>}
          </section>
        </Reveal>
        <Reveal delay={0.05}>
          <div className="grid-main">
            <section className="surface surface-pad">
              <SectionHead title={d.schemes.trace} />
              <table className="table"><thead><tr><th scope="col">{d.schemes.clause}</th><th scope="col">{d.schemes.outcome}</th></tr></thead>
                <tbody>{r.clauses.map(({ c, v }) => <tr key={c.id} style={evalAt ? { background: v === false ? "var(--danger-surface)" : v === true ? "rgba(239, 245, 235, 0.55)" : undefined } : undefined}><td>{lt(c.text, locale)}</td><td><TriStatus v={v} /></td></tr>)}</tbody></table>
            </section>
            <section id="facts" className="surface surface-pad stack">
              <SectionHead title={d.schemes.supplyFact} sub={d.schemes.noAadhaar} />
              {factKeys.map((k) => {
                const v = r.facts[k];
                if (typeof v === "number") return <p key={k} className="num" style={{ margin: 0 }}><b>{lt(FACT_LABELS[k], locale)}:</b> {v}</p>;
                return (
                  <label key={k} className="fld"><span className="label">{lt(FACT_LABELS[k], locale)}</span>
                    <select className="select" value={v === undefined ? "" : v ? "yes" : "no"} onChange={(e) => setFact(k, e.target.value === "" ? undefined : e.target.value === "yes")}>
                      <option value="">{d.schemes.notSure}</option><option value="yes">{d.schemes.yes}</option><option value="no">{d.schemes.no}</option>
                    </select></label>
                );
              })}
            </section>
          </div>
        </Reveal>
        <Reveal delay={0.08}>
          <div className="grid-2">
            <section className="surface surface-pad stack" style={{ gap: 10 }}>
              <SectionHead title={d.schemes.documents} />
              {r.s.documents.map((doc, i) => <label key={i} className="check"><input type="checkbox" checked={checked.includes(String(i))} onChange={() => toggleDoc(String(i))} /><span>{lt(doc, locale)}</span></label>)}
              <div>
                <TactileButton variant="secondary" size="sm" onClick={handleSaveChecklist}>{d.schemes.saveChecklist}</TactileButton>
              </div>
              {savedAt && <p role="status" className="notice notice-ok" style={{ margin: 0 }}>{d.schemes.checklistSaved} <span className="num">({checked.length}/{r.s.documents.length} · {savedAt})</span></p>}
            </section>
            <section className="surface surface-pad">
              <SectionHead title={d.schemes.official} />
              <a className="btn btn-secondary" href={r.s.officialUrl} target="_blank" rel="noopener noreferrer">myscheme.gov.in <ExternalLink aria-hidden /></a>
              <p className="meta">{d.schemes.officialNote}</p>
            </section>
          </div>
        </Reveal>
      </div>
    </>
  );
}
