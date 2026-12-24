"use client";
/** Supply outlook: three choices, one plain answer, then the picture, the test, the season and safe steps. */
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight, Check, CircleHelp, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { harvestMonths, supplyChoices, supplyData, useSupplyOutlook } from "@/lib/data/supply";
import { supplyCrop, supplyDistrict } from "@/lib/supply/crops";
import { harvestMonth } from "@/lib/supply/outlook";
import type { OptionId, PressureClass, SupplyCropId } from "@/lib/supply/types";
import { SeasonChart } from "./SeasonChart";

const ICON: Record<PressureClass, typeof Check> = { HIGH_PRESSURE: TriangleAlert, NORMAL_RANGE: Check, LOW_PRESSURE: Check, INSUFFICIENT_EVIDENCE: CircleHelp };
const never = () => () => {};
const HREF: Partial<Record<OptionId, string>> = { compare: "/app/markets/harvest", support: "/app/schemes/paddy-msp", spread: "/app/farm/grow" };

export function SupplyOutlook({ openReports }: { openReports: () => void }) {
  const { d } = useI18n();
  const t = d.supply;
  const months = harvestMonths();
  const [crop, setCrop] = useState<SupplyCropId>("paddy");
  const [district, setDistrict] = useState<string | null>(null);
  const [when, setWhen] = useState(months[0]!.value);
  // on a slow phone the lists show before the page works: a choice made then would change the list but not the answer
  const ready = useSyncExternalStore(never, () => true, () => false);
  usePageControl("supply", (patch) => {
    const c = supplyCrop(patch.crop), m = harvestMonth(patch.harvestMonth);
    if (c) setCrop(c);
    if (patch.district === "all") setDistrict(null);
    else if (supplyDistrict(patch.district)) setDistrict(supplyDistrict(patch.district));
    if (m !== null) setWhen(months.find((x) => x.month === m)!.value);
    if (patch.view === "reports") openReports();
  });
  const month = (months.find((x) => x.value === when) ?? months[0]!).month;
  const { data } = useSupplyOutlook(crop, district, month);
  if (!data) return <p className="wrap">{t.empty}</p>;
  const { answer: a, words: w } = data;
  const Mark = ICON[a.cls];
  const lines = (id: string, title: string, rows: string[]) => (
    <section aria-labelledby={id} className="surface sup-card"><h2 id={id}>{title}</h2><ul>{rows.map((x) => <li key={x}>{x}</li>)}</ul></section>
  );
  return (
    <>
      <PageHeader actions={<button type="button" className="btn btn-secondary" onClick={openReports}>{t.showReports}</button>} />
      <div className="wrap sup">
        <section className="surface sup-ask">
          <div className="sup-pick">
            <label className="fld"><span className="label">{t.crop}</span>
              <select className="select" disabled={!ready} value={crop} onChange={(e) => setCrop(e.target.value as SupplyCropId)}>{supplyChoices.crops.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className="fld"><span className="label">{t.when}</span>
              <select className="select" disabled={!ready} value={when} onChange={(e) => setWhen(e.target.value)}>{months.map((m) => <option key={m.value} value={m.value}>{t.months[m.month]} {m.year}</option>)}</select></label>
            <label className="fld"><span className="label">{t.district}</span>
              <select className="select" disabled={!ready} value={district ?? ""} onChange={(e) => setDistrict(e.target.value || null)}><option value="">{t.anyDistrict}</option>{supplyChoices.districts.map((x) => <option key={x}>{x}</option>)}</select></label>
          </div>
          <div className="sup-answer" data-c={a.cls} aria-live="polite">
            <span className="sup-mark" aria-hidden><Mark /></span>
            <div><p className="sup-lead">{w.lead}</p>{w.where.map((x) => <p key={x}>{x}</p>)}<p>{w.price}</p></div>
          </div>
        </section>
        <div className="sup-cols">
          <div>
            <section aria-labelledby="sup-pic" className="surface sup-card"><h2 id="sup-pic">{t.head.picture}</h2><SeasonChart answer={a} /></section>
            {lines("sup-why", t.head.why, w.why)}
            {lines("sup-right", t.head.right, w.right.length ? w.right : [t.right.noMonths])}
          </div>
          <div>
            <section aria-labelledby="sup-do" className="surface sup-card"><h2 id="sup-do">{t.head.options}</h2>
              <ul className="sup-do">{a.options.map((o) => { const x = t.options[o] as { t: string; b: string; link?: string }; return (
                <li key={o}><b>{x.t}</b><p>{x.b}</p>{x.link && HREF[o] && <Link className="link" href={HREF[o]}>{x.link}<ArrowRight aria-hidden /></Link>}</li>); })}</ul>
            </section>
            <section aria-labelledby="sup-now" className="surface sup-card"><h2 id="sup-now">{t.head.now}</h2><ul>{w.now.map((x) => <li key={x}>{x}</li>)}</ul>
              {a.area && <p className="sup-src">{t.areaSource}: <a className="link" href={supplyData.signs.area.url} target="_blank" rel="noreferrer">{supplyData.signs.area.source}</a></p>}</section>
            {lines("sup-unk", t.head.unknown, w.unknown)}
          </div>
        </div>
        <p className="surface sup-foot">{w.source} {t.method}</p>
      </div>
    </>
  );
}
