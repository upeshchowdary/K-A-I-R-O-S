"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { useState } from "react";
import { Map as MapIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { lt, type SupplyRegion } from "@/lib/demo/types";
import { formatDate, formatNumber } from "@/lib/format";
import { RegionMap, PRESSURE_FILL } from "@/components/data/RegionMap";
import { Notice, Status, SectionHead, Evidence } from "@/components/ui/primitives";


export default function SupplyPage() {
  const { SUPPLY_REGIONS, SUPPLY_WEEKS: WEEKS, SUPPLY_SOURCE: SUP_SRC, supplyForWeek, CROPS, MARKET_DEFAULTS } = useCatalog();
  const { d, locale } = useI18n();
  const [sel, setSel] = useState<string>(SUPPLY_REGIONS[0]!.id);
  const [week, setWeek] = useState<string>(WEEKS[0]!);
  const [view, setView] = useState<"map" | "table">("map");
  const regions: SupplyRegion[] = supplyForWeek(week);
  const r = regions.find((x) => x.id === sel)!;
  const tone = { HIGH_PRESSURE: "warn", NORMAL_RANGE: "ok", LOW_PRESSURE: "info", INSUFFICIENT_EVIDENCE: "none" } as const;
  const rng = (v: [number, number] | null, u: string, f = 0) => (v ? `${formatNumber(v[0], locale, f)} – ${formatNumber(v[1], locale, f)} ${u}` : d.markets.supply.notReleased);

  return (
    <>
      <PageHeader actions={<>
        <Link className="btn btn-primary" href="/app/markets">{d.markets.supply.viewMarkets}</Link>
        <Link className="btn btn-secondary" href={`/app/maps?mode=regional&selected=${sel}`}><MapIcon aria-hidden />{d.markets.supply.openMaps}</Link>
      </>} />
      <div className="wrap stack">
        <div className="toolbar">
          <label className="fld"><span className="label">{d.markets.supply.region}</span><select className="select" value={sel} onChange={(e) => setSel(e.target.value)}>{regions.map((x) => <option key={x.id} value={x.id}>{lt(x.name, locale)}</option>)}</select></label>
          <label className="fld"><span className="label">{d.markets.crop}</span><select className="select" disabled><option>{lt(CROPS[0].name, locale)} · {lt(MARKET_DEFAULTS.seasonLabel, locale)}</option></select></label>
          <label className="fld"><span className="label">{d.markets.supply.week}</span><select className="select" value={week} onChange={(e) => setWeek(e.target.value)}>{WEEKS.map((w) => <option key={w} value={w}>{formatDate(w, locale)}</option>)}</select></label>
          <div role="group" aria-label={`${d.common.map} / ${d.common.table}`} style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
            <button type="button" className="chip" aria-pressed={view === "map"} onClick={() => setView("map")}>{d.common.map}</button>
            <button type="button" className="chip" aria-pressed={view === "table"} onClick={() => setView("table")}>{d.common.table}</button>
          </div>
        </div>
        <Notice tone="info" title={d.markets.supply.demandUnknown}>{d.markets.supply.demandNote}</Notice>
        <div className="grid-main">
          <section className="surface surface-pad">
            {view === "map" ? (<>
              <RegionMap selected={sel} onSelect={setSel} label={regions.map((x) => `${lt(x.name, locale)}: ${d.markets.supply.classes[x.pressure]}`).join("; ")} regionLabel={(id) => lt(regions.find((x) => x.id === id)!.name, locale)} showMarkets={false} />
              <div className="legend" aria-label={d.markets.supply.legend}>
                {(Object.keys(PRESSURE_FILL) as SupplyRegion["pressure"][]).map((k) => <span key={k}><i className={`sw ${k === "INSUFFICIENT_EVIDENCE" ? "hatch" : ""}`} style={k === "INSUFFICIENT_EVIDENCE" ? undefined : { background: PRESSURE_FILL[k] }} />{d.markets.supply.classes[k]}</span>)}
              </div>
            </>) : (
              <div className="ct-table"><table className="table">
                <thead><tr><th scope="col">{d.markets.supply.region}</th><th scope="col">{d.markets.supply.pressure}</th><th scope="col" className="r">{d.markets.supply.production}</th><th scope="col" className="r">{d.markets.supply.arrivals}</th><th scope="col">{d.markets.supply.confidence}</th></tr></thead>
                <tbody>{regions.map((x) => <tr key={x.id}><th scope="row"><button type="button" className="link-btn" onClick={() => setSel(x.id)}>{lt(x.name, locale)}</button></th><td><Status tone={tone[x.pressure]}>{d.markets.supply.classes[x.pressure]}</Status></td><td className="r">{rng(x.productionT, d.markets.tonnes)}</td><td className="r">{rng(x.arrivalsT, d.markets.tonnes)}</td><td>{d.markets.supply.conf[x.confidence]}</td></tr>)}</tbody>
              </table></div>
            )}
          </section>
          <section className="surface surface-pad" aria-live="polite">
            <SectionHead title={lt(r.name, locale)} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
              <Status tone={tone[r.pressure]}>{d.markets.supply.classes[r.pressure]}</Status>
              <Status tone="none">{d.markets.supply.demandUnknown}</Status>
            </div>
            <dl className="kv">
              <dt>{d.markets.supply.cropArea}</dt><dd>{rng(r.cropAreaHa, d.units.ha)}</dd>
              <dt>{d.markets.supply.yield}</dt><dd>{rng(r.yieldTPerHa, "t/ha", 1)}</dd>
              <dt>{d.markets.supply.production}</dt><dd>{rng(r.productionT, d.markets.tonnes)}</dd>
              <dt>{d.markets.supply.arrivals}</dt><dd>{rng(r.arrivalsT, `${d.markets.tonnes} / ${d.markets.supply.week.toLowerCase()}`)}</dd>
              <dt>{d.markets.supply.confidence}</dt><dd>{d.markets.supply.conf[r.confidence]}</dd>
              <dt>{d.markets.supply.release}</dt><dd>{formatDate(r.release, locale)}</dd>
            </dl>
            <p className="meta">{lt(r.caveat, locale)}</p>
            <Evidence source={SUP_SRC} />
          </section>
        </div>
      </div>
    </>
  );
}
