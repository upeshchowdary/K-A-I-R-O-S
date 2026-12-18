"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { Camera, Scale, ShieldCheck, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatNumber, formatDate } from "@/lib/format";
import { SectionHead, Status } from "@/components/ui/primitives";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";

const kg = (g: number, l: "en" | "te" | "hi") => `${formatNumber(g / 1000, l, 2)} kg`;

export default function InputsHub() {
  const { INVENTORY, PRODUCTS, SAMPLE_DOCS, additionalNeedG } = useCatalog();
  const { d, locale } = useI18n();
  return (
    <>
      <PageHeader actions={<>
        <TactileButton variant="primary" tactical href="/app/inputs/check">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><ShieldCheck aria-hidden />{d.inputs.checkPurchase}</span>
        </TactileButton>
        <TactileButton variant="secondary" href="/app/inputs/documents">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Camera aria-hidden />{d.inputs.scanReceipt}</span>
        </TactileButton>
      </>} />
      <div className="wrap stack">
        <Reveal>
          <section id="inventory" className="surface" style={{ overflowX: "auto" }} tabIndex={0} aria-label={d.inputs.inventory}>
            <div style={{ padding: "18px 20px 0" }}><SectionHead title={d.inputs.inventory} sub={d.inputs.needFormula} /></div>
            <table className="table">
              <thead><tr><th scope="col">{d.inputs.product}</th><th scope="col">{d.inputs.coverage}</th><th scope="col" className="r">{d.inputs.required}</th><th scope="col" className="r">{d.inputs.onHand}</th><th scope="col" className="r">{d.inputs.committed}</th><th scope="col" className="r">{d.inputs.additional}</th><th scope="col">{d.common.asOf}</th></tr></thead>
              <tbody>{INVENTORY.filter((i) => i.requiredG > 0).map((i) => { const p = PRODUCTS.find((x) => x.id === i.productId)!; const need = additionalNeedG(i); return (
                <tr key={i.productId}><th scope="row">{lt(p.name, locale)}</th>
                  <td><Coverage req={i.requiredG} have={i.onHandG} committed={i.committedG} need={need} /></td><td className="r num">{kg(i.requiredG, locale)}</td><td className="r num">{kg(i.onHandG, locale)}</td><td className="r num">{kg(i.committedG, locale)}</td>
                  <td className="r num" style={{ fontWeight: 800 }}>{need === 0 ? <Status tone="ok">0 kg</Status> : kg(need, locale)}</td><td className="num">{formatDate(i.asOf, locale)}</td></tr>); })}</tbody>
            </table>
            <div className="legend cov-legend">
              <span><i className="sw" style={{ background: "var(--paddy)", borderRadius: 999 }} />{d.inputs.onHand}</span>
              <span><i className="sw" style={{ background: "var(--water-ink)", borderRadius: 999 }} />{d.inputs.committed}</span>
              <span><i className="sw" style={{ background: "var(--amber)", borderRadius: 999 }} />{d.inputs.additional}</span>
            </div>
          </section>
        </Reveal>
        <Reveal delay={0.05}>
          <div className="grid-3">
            <Link href="/app/inputs/quotes" className="surface surface-pad link-card"><Scale aria-hidden /><span className="dir-name">{d.inputs.compareQuotes}</span><span className="meta">{d.routes.quotes.intro}</span></Link>
            <Link href="/app/inputs/groups" className="surface surface-pad link-card"><Users aria-hidden /><span className="dir-name">{d.inputs.groupBuying}</span><span className="meta">{d.routes.groups.intro}</span></Link>
            <Link href="/app/inputs/documents" className="surface surface-pad link-card"><Camera aria-hidden /><span className="dir-name">{d.inputs.scanReceipt}</span><span className="meta">{d.routes.documents.intro}</span></Link>
          </div>
        </Reveal>
        <Reveal delay={0.08}>
          <section className="surface surface-pad">
            <SectionHead title={d.inputs.recentChecks} />
            <ul className="row-list">{SAMPLE_DOCS.map((doc) => <li key={doc.id}><Link className="row-item" href={`/app/inputs/check?sample=${doc.id}`}><span style={{ flex: 1 }}>{lt(doc.title, locale)}</span><span className="meta num">{formatDate(doc.date, locale)}</span></Link></li>)}</ul>
          </section>
        </Reveal>
      </div>
    </>
  );
}

/** what is needed this season, split into on hand (green), already committed (water) and still to buy (amber);
 *  the numbers sit in the same row, so the bar is a picture of them, not a replacement */
function Coverage({ req, have, committed, need }: { req: number; have: number; committed: number; need: number }) {
  if (req <= 0) return null;
  const pct = (g: number) => `${Math.max(0, Math.min(100, (g / req) * 100)).toFixed(1)}%`;
  const h = Math.min(have, req), c = Math.min(committed, Math.max(0, req - h));
  return (
    <span className="cov" aria-hidden>
      <i data-k="have" style={{ width: pct(h) }} /><i data-k="committed" style={{ width: pct(c) }} /><i data-k="need" style={{ width: pct(need) }} />
    </span>
  );
}
