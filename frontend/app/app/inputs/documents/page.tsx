"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FileUp, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { Notice, Status, SectionHead } from "@/components/ui/primitives";
import { Tabs } from "@/components/ui/Tabs";
import { SyntheticDoc } from "@/components/features/inputs";

const MAX = 5 * 1024 * 1024;
const OK_TYPES = ["image/jpeg", "image/png", "application/pdf"];

export default function DocumentsPage() {
  const { SAMPLE_DOCS } = useCatalog();
  const { d, locale } = useI18n();
  const [docId, setDocId] = useState(SAMPLE_DOCS[0]!.id);
  const doc = SAMPLE_DOCS.find((x) => x.id === docId)!;
  const [values, setValues] = useState<Record<string, string>>({});
  const [state, setState] = useState<"draft" | "confirmed" | "rejected">("draft");
  const [file, setFile] = useState<{ url: string | null; name: string; type: string } | null>(null);
  const [fileErr, setFileErr] = useState("");
  const urlRef = useRef<string | null>(null);
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const pick = (id: string) => { setDocId(id); setValues({}); setState("draft"); };
  const val = (k: string) => values[k] ?? doc.fields.find((f) => f.key === k)?.value ?? "";
  const onFile = (f: File | undefined) => {
    setFileErr("");
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
    if (!f) { setFile(null); return; }
    if (f.size > MAX) { setFileErr(d.inputs.docs.fileTooBig); setFile(null); return; }
    if (!OK_TYPES.includes(f.type)) { setFileErr(d.inputs.docs.fileType); setFile(null); return; }
    const url = f.type.startsWith("image/") ? URL.createObjectURL(f) : null; // preview only — bytes never leave the browser
    urlRef.current = url;
    setFile({ url, name: f.name.slice(0, 80), type: f.type });
  };
  const expenseHref = `/app/money/entries/new?amount=${encodeURIComponent(val("price"))}&desc=${encodeURIComponent(val("product").slice(0, 60))}&qty=${encodeURIComponent(val("qty"))}&receipt=1`;

  const draftPanel = (
    <section className="surface surface-pad stack">
      <SectionHead title={d.inputs.docs.draft} sub={state === "confirmed" ? d.inputs.docs.confirmed : state === "rejected" ? d.inputs.docs.rejected : undefined} />
      {doc.duplicateOf && <Notice tone="warn" title={d.inputs.docs.duplicate} action={<Link className="btn btn-secondary btn-sm" href="/app/money/ledger">{d.inputs.docs.duplicateReview}</Link>} />}
      {state !== "rejected" && doc.fields.map((f) => (
        <label key={f.key} className="fld">
          <span className="label">{d.inputs.docs.fields[f.key]} {f.confidence === "low" && <Status tone="warn">{d.inputs.docs.lowConfidence}</Status>}</span>
          <input className={`input ${f.confidence === "low" && state === "draft" ? "uncertain" : ""}`} value={val(f.key)} disabled={state === "confirmed"} onChange={(e) => setValues({ ...values, [f.key]: e.target.value.slice(0, 80) })} aria-describedby={f.note ? `n-${f.key}` : undefined} />
          {f.note && <span id={`n-${f.key}`} className="meta">{lt(f.note, locale)}</span>}
        </label>
      ))}
      <div className="form-actions">
        {state === "draft" && <><button type="button" className="btn btn-primary" onClick={() => setState("confirmed")}>{d.inputs.docs.confirm}</button><button type="button" className="btn btn-quiet" onClick={() => setState("rejected")}>{d.inputs.docs.reject}</button></>}
        {state === "confirmed" && doc.kind === "receipt" && !doc.duplicateOf && <Link className="btn btn-primary" href={expenseHref}>{d.inputs.docs.createExpense}</Link>}
        {state !== "draft" && <button type="button" className="btn btn-secondary" onClick={() => setState("draft")}>{d.common.edit}</button>}
        <Link className="btn btn-quiet" href={`/app/inputs/check?sample=${doc.id}`}>{d.inputs.checkPurchase}</Link>
      </div>
    </section>
  );

  return (
    <>
      <PageHeader actions={<button type="button" className="btn btn-primary" onClick={() => pick(SAMPLE_DOCS[0]!.id)}>{d.inputs.docs.useSample}</button>} />
      <div className="wrap stack">
        <div className="toolbar" role="radiogroup" aria-label={d.inputs.docs.library}>
          {SAMPLE_DOCS.map((x) => <label key={x.id} className="chip" aria-checked={x.id === docId}><input className="sr-only" type="radio" name="doc" checked={x.id === docId} onChange={() => pick(x.id)} />{lt(x.title, locale)}</label>)}
        </div>
        <div className="desk-only grid-2">
          <section className="surface surface-pad"><SectionHead title={d.inputs.docs.original} sub={formatDate(doc.date, locale)} /><SyntheticDoc doc={doc} highlight={state === "draft" ? doc.fields.filter((f) => f.confidence === "low").map((f) => f.key) : []} /></section>
          {draftPanel}
        </div>
        <div className="mob-only">
          <Tabs label={lt(doc.title, locale)} tabs={[{ id: "o", label: d.inputs.docs.tabsPreview, content: <SyntheticDoc doc={doc} /> }, { id: "e", label: d.inputs.docs.tabsEdit, content: draftPanel }]} />
        </div>
        <section className="surface surface-pad">
          <SectionHead title={d.inputs.docs.yourFile} sub={d.inputs.docs.fileHint} />
          <label className="btn btn-secondary" style={{ cursor: "pointer" }}><FileUp aria-hidden />{d.inputs.docs.yourFile}
            <input type="file" accept="image/jpeg,image/png,application/pdf" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} /></label>
          {fileErr && <p role="alert" className="field-err">{fileErr}</p>}
          {file && (<div className="stack" style={{ marginTop: 14 }}>
            <p style={{ margin: 0 }}><b>{file.name}</b> <button type="button" className="btn btn-quiet btn-sm" onClick={() => onFile(undefined)}><X aria-hidden />{d.common.clear}</button></p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {file.url ? <img src={file.url} alt={file.name} style={{ maxHeight: 320, width: "auto", borderRadius: 12, border: "1px solid var(--border)" }} /> : <p className="meta">{d.inputs.docs.pdfNoPreview}</p>}
            <Notice tone="info" title={d.inputs.docs.noExtraction} action={<Link className="btn btn-secondary btn-sm" href="/app/money/entries/new">{d.money.addExpense}</Link>} />
          </div>)}
        </section>
      </div>
    </>
  );
}
