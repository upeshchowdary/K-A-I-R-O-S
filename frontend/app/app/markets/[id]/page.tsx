"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { notFound, useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { MarketReports } from "@/components/data/MarketReports";
import { marketDay, marketReport } from "@/lib/market-report";
import { Eye, EyeOff } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { type Paise, formatDate, formatDateTime, formatShort } from "@/lib/format";
import { ChartTable, TimeSeriesChart } from "@/components/data/charts";
import { Money, Notice, SectionHead, Status, Evidence } from "@/components/ui/primitives";
import { usePageControl } from "@/lib/assistant/store";


export default function MarketDetail() {
  const { MARKETS } = useCatalog();
  const { id } = useParams<{ id: string }>();
  if (/^IN-AP\.mkt\.[a-z0-9-]+$/.test(id)) {
    return <Suspense fallback={<p>Loading mandi report…</p>}><ReportedMandi key={id} id={id} /></Suspense>;
  }
  const m = MARKETS.find((x) => x.id === id);
  if (!m) notFound();
  return <View id={m.id} />;
}

function ReportedMandi({ id }: { id: string }) {
  const day = useSearchParams()?.get("day");
  const valid = day && marketReport.shape.day.safeParse(day).success && day >= marketDay(35) && day <= marketDay();
  return <MarketReports view="detail" marketId={id} initialDay={valid ? day : "latest"} />;
}

function View({ id }: { id: string }) {
  const { MARKETS, priceSeries, forecast, BIDS, lastReported, MARKET_SOURCE: MKT_SRC, MARKET_DEFAULTS: MD } = useCatalog();
  const { d, locale } = useI18n();
  const st = useDemo();
  const m = MARKETS.find((x) => x.id === id)!;
  const [hist, setHist] = useState<14 | 35>(14);
  const [hz, setHz] = useState<7 | 14>(7);
  const series = priceSeries(m.id).slice(-hist);
  const fc = forecast(m.id);
  const pts = fc.points.slice(0, hz);
  const last = lastReported(series);
  const bids = BIDS[m.id] ?? [];
  const w = st.bookmarks.includes(m.id);

  usePageControl("market_detail", (patch) => {
    if (patch.hist === 14 || patch.hist === "14") setHist(14);
    if (patch.hist === 35 || patch.hist === "35") setHist(35);
    if (patch.hz === 7 || patch.hz === "7") setHz(7);
    if (patch.hz === 14 || patch.hz === "14") setHz(14);
    if (patch.toggleWatch === true) {
      st.set("bookmarks", w ? st.bookmarks.filter((x) => x !== m.id) : [...st.bookmarks, m.id]);
    }
  });

  return (
    <>
      <PageHeader title={lt(m.name, locale)} intro={`${lt(m.district, locale)} · ${fmt(d.markets.distance, { km: m.distanceKm })} · ${MD.variety} · ${MD.grade}`}
        actions={<>
          <Link className="btn btn-primary" href="/app/markets/harvest">{d.markets.compareSale}</Link>
          <button type="button" className="btn btn-secondary" aria-pressed={w} onClick={() => st.set("bookmarks", w ? st.bookmarks.filter((x) => x !== m.id) : [...st.bookmarks, m.id])}>{w ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{w ? d.markets.watching : d.markets.watch}</button>
        </>} />
      <div className="wrap stack">
        <div className="grid-3">
          <section className="surface surface-pad"><p className="label">{d.markets.observed} · {d.markets.modal}</p><p className="kpi"><Money value={last?.modal} /><span className="kpi-unit"> / {d.units.quintal}</span></p><p className="meta">{last ? formatDate(last.date, locale) : "—"} · {d.markets.min} <Money value={last?.min} /> · {d.markets.max} <Money value={last?.max} /></p></section>
          <section className="surface surface-pad"><p className="label" style={{ color: "var(--water)" }}>{d.markets.forecastRange} · {hz === 7 ? d.markets.days7 : d.markets.days14}</p><p className="kpi" style={{ fontSize: 26 }}><Money value={Math.min(...pts.map((p) => p.p10)) as Paise} /> – <Money value={Math.max(...pts.map((p) => p.p90)) as Paise} /></p><p className="meta">{fmt(d.markets.issued, { date: formatDateTime(fc.issued, locale) })}</p></section>
          <section className="surface surface-pad"><p className="label">{d.markets.bids}</p>
            {bids.length ? bids.map((b) => <div key={b.id}><p className="kpi" style={{ fontSize: 26 }}><Money value={b.price} /></p><p className="meta">{lt(b.buyer, locale)} · {b.qtyQ} q · {fmt(d.markets.bidValid, { date: formatShort(b.validTo, locale) })}</p><p className="meta">{lt(b.note, locale)}</p></div>) : <p className="meta">{d.markets.noBids}</p>}
          </section>
        </div>
        <section className="surface surface-pad">
          <div className="toolbar">
            <div role="group" aria-label={d.markets.history} style={{ display: "flex", gap: 6 }}>
              {([14, 35] as const).map((h) => <button key={h} type="button" className="chip" aria-pressed={hist === h} onClick={() => setHist(h)}>{h === 14 ? d.markets.days14h : d.markets.days35}</button>)}
            </div>
            <div role="group" aria-label={d.markets.horizon} style={{ display: "flex", gap: 6 }}>
              {([7, 14] as const).map((h) => <button key={h} type="button" className="chip" aria-pressed={hz === h} onClick={() => setHz(h)}>{d.markets.horizon}: {h === 7 ? d.markets.days7 : d.markets.days14}</button>)}
            </div>
          </div>
          <ChartTable title={`${d.markets.observed} + ${d.status.forecast}`}
            summary={`${fmt(d.markets.cutoff, { date: last ? formatDate(last.date, locale) : "" })}. ${d.markets.forecastNote}`}
            chart={<TimeSeriesChart unit={d.markets.perQ} obs={series.map((p) => ({ date: p.date, min: p.min, mid: p.modal, max: p.max, status: p.status }))} fc={pts} />}
            table={<table className="table"><thead><tr><th scope="col">{d.markets.date}</th><th scope="col">{d.markets.lastReport}</th><th scope="col" className="r">{d.markets.min}</th><th scope="col" className="r">{d.markets.modal}</th><th scope="col" className="r">{d.markets.max}</th><th scope="col" className="r">P10</th><th scope="col" className="r">P50</th><th scope="col" className="r">P90</th></tr></thead>
              <tbody>
                {series.map((p) => <tr key={p.date}><td>{formatShort(p.date, locale)}</td><td>{p.status === "reported" ? <Status tone="ok">{d.status.observed}</Status> : <Status tone="none">{p.status === "closed" ? d.markets.statusClosed : d.markets.statusNotReported}</Status>}</td><td className="r"><Money value={p.min} /></td><td className="r"><Money value={p.modal} /></td><td className="r"><Money value={p.max} /></td><td /><td /><td /></tr>)}
                {pts.map((p) => <tr key={`f${p.date}`} style={{ color: "var(--water)" }}><td>{formatShort(p.date, locale)}</td><td><Status tone="info">{d.status.forecast}</Status></td><td /><td /><td /><td className="r"><Money value={p.p10} /></td><td className="r"><Money value={p.p50} /></td><td className="r"><Money value={p.p90} /></td></tr>)}
              </tbody></table>} />
          <div className="legend">
            <span><i className="sw" style={{ background: "var(--viz-actual)" }} />{d.markets.legendObs}</span>
            <span><i className="sw" style={{ background: "var(--viz-band)", border: "1px dashed var(--water)" }} />{d.markets.legendFc}</span>
            <span><i className="sw" style={{ borderLeft: "2px dashed #B9C3BB", width: 2 }} />{d.markets.legendClosed}</span>
          </div>
          <p className="meta">{lt(fc.method, locale)}</p>
          <Evidence source={MKT_SRC} />
        </section>
        <Notice tone="info" title={d.markets.forecastNote} />
        <SectionHead title={d.markets.regionalOutlook} action={<Link className="link" href="/app/markets/supply">{d.markets.regionalOutlook}</Link>} />
      </div>
    </>
  );
}
