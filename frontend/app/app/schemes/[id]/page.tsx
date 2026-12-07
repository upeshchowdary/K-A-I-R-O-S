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
import { Notice, SectionHead } from "@/components/ui/primitives";
import { TriStatus, useFacts, useSchemeResult } from "@/components/features/schemes";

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
  const [evaluated, setEvaluated] = useState(false);
  const [saved, setSaved] = useState(false);
  const checked = st.checklist[id] ?? [];
  const toggleDoc = (k: string) => st.set("checklist", { ...st.checklist, [id]: checked.includes(k) ? checked.filter((x) => x !== k) : [...checked, k] });
  const factKeys = [...r.known, ...r.missing];

  return (
    <>
      <PageHeader title={lt(r.s.title, locale)} intro={lt(r.s.summary, locale)}
        actions={<button type="button" className="btn btn-primary" onClick={() => setEvaluated(true)}>{d.schemes.evaluate}</button>} />
      <div className="wrap stack">
        <Notice tone="info" title={d.schemes.synthetic}>{d.schemes.disclaimer}</Notice>
        <section className="surface surface-pad focal-soft" aria-live="polite">
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}><TriStatus v={r.overall} />{evaluated && <span className="meta">{lt(r.s.authority, locale)} · {d.schemes.version} {r.s.version} · {d.schemes.effective} {formatDate(r.s.effective, locale)} → {formatDate(r.s.expires, locale)}</span>}</div>
          {r.missing.length > 0 && <p style={{ margin: "10px 0 0" }}><b>{d.schemes.nextFact}:</b> {lt(FACT_LABELS[r.missing[0]!], locale)}</p>}
        </section>
        <div className="grid-main">
          <section className="surface surface-pad">
            <SectionHead title={d.schemes.trace} />
            <table className="table"><thead><tr><th scope="col">{d.schemes.clause}</th><th scope="col">{d.schemes.outcome}</th></tr></thead>
              <tbody>{r.clauses.map(({ c, v }) => <tr key={c.id}><td>{lt(c.text, locale)}</td><td><TriStatus v={v} /></td></tr>)}</tbody></table>
          </section>
          <section id="facts" className="surface surface-pad stack">
            <SectionHead title={d.schemes.supplyFact} sub={d.schemes.noAadhaar} />
            {factKeys.map((k) => {
              const v = r.facts[k];
              if (typeof v === "number") return <p key={k} style={{ margin: 0 }}><b>{lt(FACT_LABELS[k], locale)}:</b> {v}</p>;
              return (
                <label key={k} className="fld"><span className="label">{lt(FACT_LABELS[k], locale)}</span>
                  <select className="select" value={v === undefined ? "" : v ? "yes" : "no"} onChange={(e) => setFact(k, e.target.value === "" ? undefined : e.target.value === "yes")}>
                    <option value="">{d.schemes.notSure}</option><option value="yes">{d.schemes.yes}</option><option value="no">{d.schemes.no}</option>
                  </select></label>
              );
            })}
          </section>
        </div>
        <div className="grid-2">
          <section className="surface surface-pad">
            <SectionHead title={d.schemes.documents} />
            {r.s.documents.map((doc, i) => <label key={i} className="check"><input type="checkbox" checked={checked.includes(String(i))} onChange={() => toggleDoc(String(i))} /><span>{lt(doc, locale)}</span></label>)}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSaved(true)}>{d.schemes.saveChecklist}</button>
            {saved && <p role="status" className="meta">{d.schemes.checklistSaved}</p>}
          </section>
          <section className="surface surface-pad">
            <SectionHead title={d.schemes.official} />
            <a className="btn btn-secondary" href={r.s.officialUrl} target="_blank" rel="noopener noreferrer">myscheme.gov.in <ExternalLink aria-hidden /></a>
            <p className="meta">{d.schemes.officialNote}</p>
          </section>
        </div>
      </div>
    </>
  );
}
