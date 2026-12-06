"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { useState } from "react";
import { Eye, EyeOff, Layers } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { type Paise, formatDate, formatShort } from "@/lib/format";
import { Money, Status, Notice, SectionHead } from "@/components/ui/primitives";

export default function MarketsPage() {
  const { MARKETS, CROPS, priceSeries, lastReported, forecast, BIDS, MARKET_DEFAULTS } = useCatalog();
  const { d, locale } = useI18n();
  const st = useDemo();
  const watch = st.bookmarks;
  const crop = CROPS[0];
  const [variety, setVariety] = useState<string>(MARKET_DEFAULTS.variety);
  const [grade, setGrade] = useState<string>(MARKET_DEFAULTS.grade);
  const [district, setDistrict] = useState("all");
  const districts = [...new Set(MARKETS.map((m) => lt(m.district, "en")))];
  const shown = MARKETS.filter((m) => district === "all" || lt(m.district, "en") === district);
  const toggleWatch = (id: string) => st.set("bookmarks", watch.includes(id) ? watch.filter((x) => x !== id) : [...watch, id]);

  return (
    <>
      <PageHeader actions={<>
        <Link className="btn btn-primary" href="/app/markets/harvest">{d.markets.compareOptions}</Link>
        <Link className="btn btn-secondary" href="/app/markets/supply"><Layers aria-hidden />{d.markets.regionalOutlook}</Link>
      </>} />
      <div className="wrap stack">
        <div className="toolbar" aria-label={d.common.filters} role="group">
          <label className="fld"><span className="label">{d.markets.crop}</span><select className="select" value={crop.id} disabled><option value={crop.id}>{lt(crop.name, locale)}</option></select></label>
          <label className="fld"><span className="label">{d.markets.variety}</span><select className="select" value={variety} onChange={(e) => setVariety(e.target.value)}>{crop.varieties.map((v) => <option key={v}>{v}</option>)}</select></label>
          <label className="fld"><span className="label">{d.markets.grade}</span><select className="select" value={grade} onChange={(e) => setGrade(e.target.value)}>{crop.grades.map((g) => <option key={g}>{g}</option>)}</select></label>
          <label className="fld"><span className="label">{d.markets.district}</span><select className="select" value={district} onChange={(e) => setDistrict(e.target.value)}><option value="all">{d.markets.allDistricts}</option>{districts.map((x) => <option key={x}>{x}</option>)}</select></label>
        </div>
        <Notice tone="info" title={d.markets.forecastNote} />
        <section className="surface" aria-labelledby="obs-h" style={{ overflowX: "auto" }}>
          <div style={{ padding: "18px 20px 0" }}><SectionHead id="obs-h" title={d.markets.observed} sub={`${lt(crop.name, locale)} · ${variety} · ${grade} · ${d.markets.perQ}`} /></div>
          <table className="table">
            <thead><tr>
              <th scope="col">{d.routes.marketDetail.title}</th><th scope="col">{d.markets.lastReport}</th>
              <th scope="col" className="r">{d.markets.min}</th><th scope="col" className="r">{d.markets.modal}</th><th scope="col" className="r">{d.markets.max}</th>
              <th scope="col" className="r">{d.markets.forecastRange}</th><th scope="col">{d.markets.bids}</th><th scope="col"><span className="sr-only">{d.markets.watch}</span></th>
            </tr></thead>
            <tbody>
              {shown.map((m) => {
                const series = priceSeries(m.id, variety, grade);
                const today = series.at(-1)!;
                const last = lastReported(series);
                const fc = forecast(m.id, variety, grade).points.slice(0, 7);
                const bid = BIDS[m.id]?.[0];
                const w = watch.includes(m.id);
                return (
                  <tr key={m.id}>
                    <th scope="row"><Link className="link" href={`/app/markets/${m.id}`}>{lt(m.name, locale)}</Link><span className="meta" style={{ display: "block", fontWeight: 400 }}>{fmt(d.markets.distance, { km: m.distanceKm })}</span></th>
                    <td>{last ? formatDate(last.date, locale) : "—"}{today.status !== "reported" && <><br /><Status tone="none">{today.status === "closed" ? d.markets.statusClosed : d.markets.statusNotReported} · {formatShort(today.date, locale)}</Status></>}</td>
                    <td className="r"><Money value={last?.min} /></td>
                    <td className="r" style={{ fontWeight: 750 }}><Money value={last?.modal} /></td>
                    <td className="r"><Money value={last?.max} /></td>
                    <td className="r" style={{ color: "var(--water)" }}><Money value={Math.min(...fc.map((p) => p.p10)) as Paise} /> – <Money value={Math.max(...fc.map((p) => p.p90)) as Paise} /></td>
                    <td>{bid ? <><Money value={bid.price} /> <span className="meta">· {fmt(d.markets.bidValid, { date: formatShort(bid.validTo, locale) })}</span></> : <span className="meta">{d.markets.noBids}</span>}</td>
                    <td><button type="button" className="btn btn-quiet btn-sm" aria-pressed={w} onClick={() => toggleWatch(m.id)}>{w ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{w ? d.markets.watching : d.markets.watch}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="meta" style={{ padding: "0 20px 16px" }}>{d.markets.statusNote}</p>
        </section>
      </div>
    </>
  );
}
