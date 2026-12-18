"use client";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useCatalog } from "@/lib/data";
import { useI18n, fmt } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatDate, type Paise } from "@/lib/format";
import { Money } from "@/components/ui/primitives";
import { TrendSpark } from "./TrendSpark";

/**
 * The sample mandis as a board: last modal price, its last 14 reports and the 7-day forecast range after them.
 * Shown when the live report cannot be read, so the page still explains how a report reads. Every value is sample data
 * and the heading says so.
 */
export function SampleMandiBoard() {
  const { MARKETS, priceSeries, lastReported, forecast } = useCatalog();
  const { d } = useI18n();
  return (
    <section className="smb" aria-labelledby="smb-h">
      <div className="smb-head">
        <h2 id="smb-h" className="sh-t">{d.markets.sampleBoard}</h2>
        <p className="meta">{d.markets.sampleBoardSub}</p>
      </div>
      <ul className="smb-grid">
        {MARKETS.map((m) => {
          const series = priceSeries(m.id);
          const last = lastReported(series);
          const recent = series.filter((p) => p.status === "reported" && p.modal !== undefined).slice(-14).map((p) => p.modal!);
          const fc = forecast(m.id).points.slice(0, 7);
          const lo = fc.length ? Math.min(...fc.map((p) => p.p10)) : undefined;
          const hi = fc.length ? Math.max(...fc.map((p) => p.p90)) : undefined;
          return (
            <li key={m.id}>
              <Link href={`/app/markets/${m.id}`} className="smb-card">
                <span className="smb-name">{lt(m.name, "en")}<ArrowUpRight aria-hidden /></span>
                <span className="meta">{fmt(d.markets.distance, { km: m.distanceKm })}</span>
                <span className="smb-price num"><Money value={last?.modal} /><small> / {d.units.quintal}</small></span>
                {recent.length > 1 && <TrendSpark values={recent} band={fc.map((p) => ({ lo: p.p10, mid: p.p50, hi: p.p90 }))} height={56} label={fmt(d.today.priceTrend, { n: recent.length, f: fc.length })} />}
                <span className="smb-foot">
                  <span className="meta">{last ? formatDate(last.date, "en") : d.common.notRecorded}</span>
                  {lo !== undefined && hi !== undefined && <span className="smb-range num"><Money value={lo as Paise} /> – <Money value={hi as Paise} /></span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
