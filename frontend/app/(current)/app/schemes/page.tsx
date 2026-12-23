"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Check, HelpCircle, X } from "lucide-react";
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
  const pass = r.clauses.filter((x) => x.v === true).length;
  return (
    <li>
      <Link className="sc-card" href={`/app/schemes/${id}`}>
        <span className="sc-top">
          <span className="sc-name">{lt(r.s.title, locale)}</span>
          <TriStatus v={r.overall} />
        </span>
        <span className="meta">{lt(r.s.kind, locale)} · {d.schemes.version} {r.s.version} · {d.schemes.expires} <span className="num">{formatDate(r.s.expires, locale)}</span></span>
        <span className="sc-track" aria-hidden>{r.clauses.map(({ c, v }) => <i key={c.id} data-v={String(v)} />)}</span>
        <span className="sc-count num">{pass} / {r.clauses.length}</span>
        <ul className="sc-rules">
          {r.clauses.map(({ c, v }) => (
            <li key={c.id} data-v={String(v)}>{v === true ? <Check aria-hidden /> : v === false ? <X aria-hidden /> : <HelpCircle aria-hidden />}<span>{lt(c.text, locale)}</span><span className="sr-only"> — {d.schemes.results[String(v) as "true"]}</span></li>
          ))}
        </ul>
        {r.missing.length > 0 && <span className="sc-miss">{d.schemes.missing}: {r.missing.map((k) => lt(FACT_LABELS[k], locale)).join(", ")}</span>}
        <span className="sc-open">{d.schemes.open}<ArrowRight aria-hidden /></span>
      </Link>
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
          <section className="sc-main">
            <div className="sc-kinds" role="group" aria-label={d.schemes.filterType}>
              {["all", ...kinds].map((k) => <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "all" ? d.schemes.all : k}</button>)}
            </div>
            <ul className="sc-list">{rows.map((s) => <Row key={s.id} id={s.id} />)}</ul>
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
