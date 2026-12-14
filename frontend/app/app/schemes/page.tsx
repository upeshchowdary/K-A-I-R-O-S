"use client";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { Notice, SectionHead } from "@/components/ui/primitives";
import { TriStatus, useFacts, useSchemeResult } from "@/components/features/schemes";
import { usePageControl } from "@/lib/assistant/store";

function Row({ id }: { id: string }) {
  const { FACT_LABELS } = useCatalog();
  const { d, locale } = useI18n();
  const r = useSchemeResult(id);
  return (
    <li className="task-row">
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0 }}><Link className="dir-name" href={`/app/schemes/${id}`}>{lt(r.s.title, locale)}</Link></p>
        <p className="meta" style={{ margin: "2px 0" }}>{lt(r.s.kind, locale)} · {d.schemes.version} {r.s.version} · {d.schemes.expires} {formatDate(r.s.expires, locale)}</p>
        {r.missing.length > 0 && <p className="meta" style={{ margin: 0 }}>{d.schemes.missing}: {r.missing.map((k) => lt(FACT_LABELS[k], locale)).join(", ")}</p>}
      </div>
      <div className="task-acts"><TriStatus v={r.overall} /><Link className="btn btn-secondary btn-sm" href={`/app/schemes/${id}`}>{d.schemes.open}</Link></div>
    </li>
  );
}

export default function SchemesPage() {
  const { SCHEMES, FACT_LABELS } = useCatalog();
  const { d, locale } = useI18n();
  const { facts } = useFacts();
  const [kind, setKind] = useState("all");
  const kinds = [...new Set(SCHEMES.map((s) => lt(s.kind, "en")))];
  const rows = SCHEMES.filter((s) => kind === "all" || lt(s.kind, "en") === kind);

  usePageControl("schemes", (patch) => {
    if (typeof patch.kind === "string") {
      if (patch.kind === "all") setKind("all");
      else {
        const matchK = kinds.find((k) => k.toLowerCase().includes(patch.kind!.toString().toLowerCase()));
        if (matchK) setKind(matchK);
      }
    }
  });
  return (
    <>
      <PageHeader actions={<Link className="btn btn-primary" href={`/app/schemes/${rows[0]?.id ?? SCHEMES[0]!.id}`}>{d.schemes.check}</Link>} />
      <div className="wrap stack">
        <Notice tone="info" title={d.schemes.synthetic}>{d.schemes.disclaimer}</Notice>
        <div className="grid-main">
          <section className="surface" style={{ padding: "6px 18px" }}>
            <div className="toolbar" style={{ marginTop: 12 }}>
              <label className="fld" style={{ flexDirection: "row", gap: 8, alignItems: "center" }}><span className="label">{d.schemes.filterType}</span>
                <select className="select" style={{ width: "auto" }} value={kind} onChange={(e) => setKind(e.target.value)}><option value="all">{d.schemes.all}</option>{kinds.map((k) => <option key={k}>{k}</option>)}</select></label>
            </div>
            <ul className="row-list">{rows.map((s) => <Row key={s.id} id={s.id} />)}</ul>
          </section>
          <section className="surface surface-pad">
            <SectionHead title={d.schemes.known} action={<Link className="link" href={`/app/schemes/${SCHEMES[0]!.id}#facts`}>{d.schemes.editFacts}</Link>} />
            <dl className="kv">{Object.entries(FACT_LABELS).map(([k, l]) => <div key={k} style={{ display: "contents" }}><dt>{lt(l, locale)}</dt><dd>{facts[k] === undefined ? d.common.unknown : typeof facts[k] === "boolean" ? (facts[k] ? d.schemes.yes : d.schemes.no) : String(facts[k])}</dd></div>)}</dl>
            <p className="meta">{d.schemes.noAadhaar}</p>
          </section>
        </div>
      </div>
    </>
  );
}
