"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, FileUp, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { DEMO_NOW, formatDate, parseRupees } from "@/lib/format";
import { Notice, Status, SectionHead } from "@/components/ui/primitives";
import { Tabs } from "@/components/ui/Tabs";
import { SyntheticDoc } from "@/components/features/inputs";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

const MAX = 5 * 1024 * 1024;
const OK_TYPES = ["image/jpeg", "image/png", "application/pdf"];

export default function DocumentsPage() {
  const { SAMPLE_DOCS } = useCatalog();
  const { d, locale } = useI18n();
  const router = useRouter();
  const setDemo = useDemo((s) => s.set);
  const [docId, setDocId] = useState(SAMPLE_DOCS[0]!.id);
  const doc = SAMPLE_DOCS.find((x) => x.id === docId)!;
  const [values, setValues] = useState<Record<string, string>>({});
  const [state, setState] = useState<"draft" | "confirmed" | "rejected">("draft");
  const [file, setFile] = useState<{ url: string | null; name: string; type: string } | null>(null);
  const [fileErr, setFileErr] = useState("");
  const urlRef = useRef<string | null>(null);
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const pick = (id: string) => { setDocId(id); setValues({}); setState("draft"); };

  usePageControl("inputs_documents", (patch) => {
    if (typeof patch.docId === "string" && SAMPLE_DOCS.some((x) => x.id === patch.docId)) {
      pick(patch.docId);
    }
  });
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

  const sendSampleToEntry = () => {
    const priceP = parseRupees(val("price")) ?? 0;
    const delivP = parseRupees(val("delivery")) ?? 0;
    const totalRupees = priceP + delivP > 0 ? ((priceP + delivP) / 100).toFixed(2) : val("price");
    const productLabel = val("product").trim();
    const packLabel = val("pack").trim();
    const invLabel = val("invoice").trim();
    const note = [productLabel, packLabel ? `(${packLabel})` : "", invLabel ? `Inv ${invLabel}` : ""].filter(Boolean).join(" · ");
    setDemo("draftEntry", {
      kind: "expense",
      category: "inputs",
      amount: totalRupees,
      vendor: val("seller") || doc.seller,
      date: val("date") || doc.date,
      note,
      proofFile: file?.name ?? `${doc.id}.jpg`,
    });
    router.push("/app/money/entries/new");
  };

  const sendUploadedFileToEntry = () => {
    if (!file) return;
    setDemo("draftEntry", {
      kind: "expense",
      category: "inputs",
      amount: val("price") || "",
      vendor: "",
      date: DEMO_NOW.toISOString().slice(0, 10),
      note: `Receipt: ${file.name}`,
      proofFile: file.name,
    });
    router.push("/app/money/entries/new");
  };

  const draftPanel = (
    <section className="surface surface-pad stack">
      <SectionHead title={d.inputs.docs.draft} sub={state === "confirmed" ? d.inputs.docs.confirmed : state === "rejected" ? d.inputs.docs.rejected : undefined} />
      {doc.duplicateOf && <Notice tone="warn" title={d.inputs.docs.duplicate} action={<TactileButton variant="secondary" size="sm" href="/app/money/ledger">{d.inputs.docs.duplicateReview}</TactileButton>} />}
      {state !== "rejected" && doc.fields.map((f) => (
        <label key={f.key} className="fld">
          <span className="label">{d.inputs.docs.fields[f.key]} {f.confidence === "low" && <Status tone="warn">{d.inputs.docs.lowConfidence}</Status>}</span>
          <input className={`input ${f.confidence === "low" && state === "draft" ? "uncertain" : ""}`} value={val(f.key)} disabled={state === "confirmed"} onChange={(e) => setValues({ ...values, [f.key]: e.target.value.slice(0, 80) })} aria-describedby={f.note ? `n-${f.key}` : undefined} />
          {f.note && <span id={`n-${f.key}`} className="meta">{lt(f.note, locale)}</span>}
        </label>
      ))}
      <div className="form-actions">
        {state === "draft" && (
          <>
            <TactileButton variant="primary" tactical onClick={() => setState("confirmed")}>{d.inputs.docs.confirm}</TactileButton>
            {doc.kind === "receipt" && !doc.duplicateOf && (
              <TactileButton variant="secondary" onClick={sendSampleToEntry}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Send to Add Entry <ArrowRight aria-hidden width={16} /></span>
              </TactileButton>
            )}
            <TactileButton variant="quiet" onClick={() => setState("rejected")}>{d.inputs.docs.reject}</TactileButton>
          </>
        )}
        {state === "confirmed" && doc.kind === "receipt" && !doc.duplicateOf && (
          <TactileButton variant="primary" tactical onClick={sendSampleToEntry}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Send to Add Entry <ArrowRight aria-hidden width={16} /></span>
          </TactileButton>
        )}
        {state !== "draft" && <TactileButton variant="secondary" onClick={() => setState("draft")}>{d.common.edit}</TactileButton>}
        <TactileButton variant="quiet" href={`/app/inputs/check?sample=${doc.id}`}>{d.inputs.checkPurchase}</TactileButton>
      </div>
    </section>
  );

  return (
    <>
      <PageHeader actions={<TactileButton variant="primary" tactical onClick={() => pick(SAMPLE_DOCS[0]!.id)}>{d.inputs.docs.useSample}</TactileButton>} />
      <div className="wrap stack">
        <div className="toolbar" role="radiogroup" aria-label={d.inputs.docs.library}>
          {SAMPLE_DOCS.map((x) => <label key={x.id} className="chip" aria-checked={x.id === docId}><input className="sr-only" type="radio" name="doc" checked={x.id === docId} onChange={() => pick(x.id)} />{lt(x.title, locale)}</label>)}
        </div>
        <Reveal>
          <div className="desk-only grid-2">
            <section className="surface surface-pad"><SectionHead title={d.inputs.docs.original} sub={formatDate(doc.date, locale)} /><SyntheticDoc doc={doc} highlight={state === "draft" ? doc.fields.filter((f) => f.confidence === "low").map((f) => f.key) : []} /></section>
            {draftPanel}
          </div>
          <div className="mob-only">
            <Tabs label={lt(doc.title, locale)} tabs={[{ id: "o", label: d.inputs.docs.tabsPreview, content: <SyntheticDoc doc={doc} /> }, { id: "e", label: d.inputs.docs.tabsEdit, content: draftPanel }]} />
          </div>
        </Reveal>
        <Reveal delay={0.06}>
          <section className="surface surface-pad">
            <SectionHead title={d.inputs.docs.yourFile} sub={d.inputs.docs.fileHint} />
            <label className="btn btn-secondary" style={{ cursor: "pointer" }}><FileUp aria-hidden />{d.inputs.docs.yourFile}
              <input type="file" accept="image/jpeg,image/png,application/pdf" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} /></label>
            {fileErr && <p role="alert" className="field-err">{fileErr}</p>}
            {file && (<div className="stack" style={{ marginTop: 14 }}>
              <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <b>{file.name}</b>
                <TactileButton variant="quiet" size="sm" onClick={() => onFile(undefined)}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><X aria-hidden width={15} />{d.common.clear}</span>
                </TactileButton>
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {file.url ? <img src={file.url} alt={file.name} style={{ maxHeight: 320, width: "auto", borderRadius: 12, border: "1px solid var(--border)" }} /> : <p className="meta">{d.inputs.docs.pdfNoPreview}</p>}
              <Notice tone="info" title={d.inputs.docs.noExtraction} action={
                <TactileButton variant="primary" size="sm" tactical onClick={sendUploadedFileToEntry}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Send to Add Entry <ArrowRight aria-hidden width={15} /></span>
                </TactileButton>
              } />
            </div>)}
          </section>
        </Reveal>
      </div>
    </>
  );
}
