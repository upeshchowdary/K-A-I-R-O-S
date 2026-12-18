"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { ArrowUpRight, Camera, ReceiptText, ShieldCheck, Tag } from "lucide-react";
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
          <section id="inventory" className="inv" aria-labelledby="inv-h">
            <SectionHead id="inv-h" title={d.inputs.inventory} sub={d.inputs.needFormula} />
            <ul className="inv-grid">
              {INVENTORY.filter((i) => i.requiredG > 0).map((i) => {
                const p = PRODUCTS.find((x) => x.id === i.productId)!;
                const need = additionalNeedG(i);
                return (
                  <li key={i.productId} className="inv-card" data-covered={need === 0 || undefined}>
                    <div className="inv-top">
                      <h3>{lt(p.name, locale)}</h3>
                      <span className="meta num">{d.common.asOf} {formatDate(i.asOf, locale)}</span>
                    </div>
                    <p className="inv-fig">
                      {need === 0
                        ? <Status tone="ok">{d.inputs.covered}</Status>
                        : <><span className="inv-big num">{kg(need, locale)}</span><span className="inv-lbl">{d.inputs.toBuy}</span></>}
                    </p>
                    <Coverage req={i.requiredG} have={i.onHandG} committed={i.committedG} need={need} />
                    <dl className="inv-parts">
                      <div data-k="have"><dt>{d.inputs.onHand}</dt><dd className="num">{kg(i.onHandG, locale)}</dd></div>
                      <div data-k="committed"><dt>{d.inputs.committed}</dt><dd className="num">{kg(i.committedG, locale)}</dd></div>
                      <div data-k="need"><dt>{d.inputs.additional}</dt><dd className="num">{kg(need, locale)}</dd></div>
                      <div data-k="req"><dt>{d.inputs.required}</dt><dd className="num">{kg(i.requiredG, locale)}</dd></div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          </section>
        </Reveal>
        <Reveal delay={0.08}>
          <section className="surface surface-pad">
            <SectionHead title={d.inputs.recentChecks} />
            <ul className="doc-list">
              {SAMPLE_DOCS.map((doc) => {
                const dup = !!doc.duplicateOf;
                const look = doc.fields.some((f) => f.confidence === "low");
                const Icon = doc.kind === "receipt" ? ReceiptText : Tag;
                return (
                  <li key={doc.id}>
                    <Link className="doc-row" href={`/app/inputs/check?sample=${doc.id}`}>
                      <span className="doc-ico" data-kind={doc.kind}><Icon aria-hidden /></span>
                      <span className="doc-main">
                        <span className="doc-t">{lt(doc.title, locale)}</span>
                        <span className="meta">{doc.kind === "receipt" ? d.inputs.kindReceipt : d.inputs.kindLabel} · {doc.seller}</span>
                      </span>
                      <Status tone={dup ? "bad" : look ? "warn" : "ok"}>{dup ? d.inputs.docDup : look ? d.inputs.docLook : d.inputs.docClear}</Status>
                      <span className="meta num doc-date">{formatDate(doc.date, locale)}</span>
                      <ArrowUpRight aria-hidden className="doc-go" />
                    </Link>
                  </li>
                );
              })}
            </ul>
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
