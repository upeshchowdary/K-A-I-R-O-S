"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { Camera, Scale, ShieldCheck, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatNumber, formatDate } from "@/lib/format";
import { SectionHead, Status } from "@/components/ui/primitives";

const kg = (g: number, l: "en" | "te" | "hi") => `${formatNumber(g / 1000, l, 2)} kg`;

export default function InputsHub() {
  const { INVENTORY, PRODUCTS, SAMPLE_DOCS, additionalNeedG } = useCatalog();
  const { d, locale } = useI18n();
  return (
    <>
      <PageHeader actions={<>
        <Link className="btn btn-primary" href="/app/inputs/check"><ShieldCheck aria-hidden />{d.inputs.checkPurchase}</Link>
        <Link className="btn btn-secondary" href="/app/inputs/documents"><Camera aria-hidden />{d.inputs.scanReceipt}</Link>
      </>} />
      <div className="wrap stack">
        <section id="inventory" className="surface" style={{ overflowX: "auto" }}>
          <div style={{ padding: "18px 20px 0" }}><SectionHead title={d.inputs.inventory} sub={d.inputs.needFormula} /></div>
          <table className="table">
            <thead><tr><th scope="col">{d.inputs.product}</th><th scope="col" className="r">{d.inputs.required}</th><th scope="col" className="r">{d.inputs.onHand}</th><th scope="col" className="r">{d.inputs.committed}</th><th scope="col" className="r">{d.inputs.additional}</th><th scope="col">{d.common.asOf}</th></tr></thead>
            <tbody>{INVENTORY.filter((i) => i.requiredG > 0).map((i) => { const p = PRODUCTS.find((x) => x.id === i.productId)!; const need = additionalNeedG(i); return (
              <tr key={i.productId}><th scope="row">{lt(p.name, locale)}</th><td className="r">{kg(i.requiredG, locale)}</td><td className="r">{kg(i.onHandG, locale)}</td><td className="r">{kg(i.committedG, locale)}</td>
                <td className="r" style={{ fontWeight: 800 }}>{need === 0 ? <Status tone="ok">0 kg</Status> : kg(need, locale)}</td><td>{formatDate(i.asOf, locale)}</td></tr>); })}</tbody>
          </table>
        </section>
        <div className="grid-3">
          <Link href="/app/inputs/quotes" className="surface surface-pad link-card"><Scale aria-hidden /><span className="dir-name">{d.inputs.compareQuotes}</span><span className="meta">{d.routes.quotes.intro}</span></Link>
          <Link href="/app/inputs/groups" className="surface surface-pad link-card"><Users aria-hidden /><span className="dir-name">{d.inputs.groupBuying}</span><span className="meta">{d.routes.groups.intro}</span></Link>
          <Link href="/app/inputs/documents" className="surface surface-pad link-card"><Camera aria-hidden /><span className="dir-name">{d.inputs.scanReceipt}</span><span className="meta">{d.routes.documents.intro}</span></Link>
        </div>
        <section className="surface surface-pad">
          <SectionHead title={d.inputs.recentChecks} />
          <ul className="row-list">{SAMPLE_DOCS.map((doc) => <li key={doc.id}><Link className="row-item" href={`/app/inputs/check?sample=${doc.id}`}><span style={{ flex: 1 }}>{lt(doc.title, locale)}</span><span className="meta">{formatDate(doc.date, locale)}</span></Link></li>)}</ul>
        </section>
      </div>
    </>
  );
}
