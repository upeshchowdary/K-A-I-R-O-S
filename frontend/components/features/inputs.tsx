"use client";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import type { SampleDoc } from "@/lib/demo/inputs";
import { lt } from "@/lib/demo/types";
import { formatMoney } from "@/lib/format";

/** Synthetic receipt/label artwork drawn in HTML (crisp, clearly marked SAMPLE, no real brand). */
export function SyntheticDoc({ doc, highlight }: { doc: SampleDoc; highlight?: string[] }) {
  const { PRODUCTS } = useCatalog();
  const { d, locale } = useI18n();
  const p = PRODUCTS.find((x) => x.id === doc.productId);
  const low = (k: string) => highlight?.includes(k) || undefined;
  return (
    <figure className="sdoc" data-kind={doc.kind} aria-label={lt(doc.title, locale)}>
      <div className="sdoc-stamp" aria-hidden>{d.inputs.docs.sampleStamp}</div>
      {doc.kind === "receipt" ? (<>
        <p className="sdoc-shop">{doc.seller}</p>
        <p className="sdoc-meta">Invoice {doc.invoice ?? "—"} · {doc.date}</p>
        <table className="table sdoc-t"><tbody>
          <tr><td data-low={low("product")}>{p ? lt(p.name, "en").split(" (")[0] : "—"}</td><td /></tr>
          <tr><td data-low={low("pack")} className={low("pack") ? "smudge" : undefined}>{doc.packG >= 1000 ? `${doc.packG / 1000} kg` : `${doc.packG} g`} × <span className="num" data-low={low("qty")}>{doc.packs}</span></td><td className="r num" data-low={low("price")}>{formatMoney(doc.price, "en", { exact: true })}</td></tr>
          <tr><td>Delivery</td><td className="r num" data-low={low("delivery")}>{formatMoney(doc.delivery, "en", { exact: true })}</td></tr>
          <tr className="sdoc-total"><td>TOTAL</td><td className="r num">{formatMoney((doc.price + doc.delivery) as typeof doc.price, "en", { exact: true })}</td></tr>
        </tbody></table>
        <p className="sdoc-foot">Thank you · Illustrative document</p>
      </>) : (<>
        <p className="sdoc-shop" data-low={low("product")}>{doc.fields.find((f) => f.key === "product")?.value || "—"}</p>
        <p className="sdoc-meta">{p?.formulation}</p>
        <div className="sdoc-label-body" aria-hidden><span /><span /><span /><span /></div>
        <p className="sdoc-meta" data-low={low("pack")}>{doc.fields.find((f) => f.key === "pack")?.value || "· · ·"}</p>
        <p className="sdoc-foot">Read the full printed label before use</p>
      </>)}
    </figure>
  );
}
