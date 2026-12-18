"use client";
import { useCatalog } from "@/lib/data";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { lt, type SupplyRegion } from "@/lib/demo/types";
import { formatDate, formatNumber } from "@/lib/format";
import { RegionMap, PRESSURE_FILL } from "@/components/data/RegionMap";
import { Notice, Status, SectionHead, Evidence } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";
import { MarketReports } from "@/components/data/MarketReports";

type CropFilter = "all" | "bpt-5204" | "mtu-1010";

const CROP_FILTERS: { id: CropFilter; label: string; share: number }[] = [
  { id: "all", label: "All", share: 1 },
  { id: "bpt-5204", label: "Paddy — BPT 5204", share: 0.62 },
  { id: "mtu-1010", label: "Paddy — MTU 1010", share: 0.38 },
];

export default function SupplyPage() {
  const [sample, setSample] = useState(false);
  return sample ? <SampleSupply close={() => setSample(false)} /> : <MarketReports view="supply" openDemo={() => setSample(true)} />;
}

function SampleSupply({ close }: { close: () => void }) {
  const { SUPPLY_REGIONS, SUPPLY_WEEKS: WEEKS, SUPPLY_SOURCE: SUP_SRC, supplyForWeek } = useCatalog();
  const { d } = useI18n();
  const [sel, setSel] = useState<string>(SUPPLY_REGIONS[0]!.id);
  const [cropFilter, setCropFilter] = useState<CropFilter>("all");
  const [week, setWeek] = useState<string>(WEEKS[0]!);
  const [view, setView] = useState<"map" | "table">("map");

  usePageControl("supply", (patch) => {
    if (typeof patch.regionId === "string" && SUPPLY_REGIONS.some((x) => x.id === patch.regionId)) setSel(patch.regionId);
    if (typeof patch.cropFilter === "string" && (patch.cropFilter === "all" || patch.cropFilter === "bpt-5204" || patch.cropFilter === "mtu-1010")) {
      setCropFilter(patch.cropFilter);
    }
    if (typeof patch.week === "string" && WEEKS.includes(patch.week)) setWeek(patch.week);
    if (patch.view === "map" || patch.view === "table") setView(patch.view);
  });

  const activeCrop = CROP_FILTERS.find((c) => c.id === cropFilter)!;
  const regions: SupplyRegion[] = useMemo(() => {
    const base = supplyForWeek(week);
    if (cropFilter === "all") return base;
    const scaleRange = (rng: [number, number] | null): [number, number] | null =>
      rng ? [Math.round(rng[0] * activeCrop.share), Math.round(rng[1] * activeCrop.share)] : null;
    return base.map((reg) => ({
      ...reg,
      cropAreaHa: scaleRange(reg.cropAreaHa),
      productionT: scaleRange(reg.productionT),
      arrivalsT: scaleRange(reg.arrivalsT),
      pressure: cropFilter === "mtu-1010" && reg.pressure === "HIGH_PRESSURE" ? "NORMAL_RANGE" : reg.pressure,
    }));
  }, [supplyForWeek, week, cropFilter, activeCrop.share]);

  const r = regions.find((x) => x.id === sel) ?? regions[0]!;
  const tone = { HIGH_PRESSURE: "warn", NORMAL_RANGE: "ok", LOW_PRESSURE: "info", INSUFFICIENT_EVIDENCE: "none" } as const;
  const rng = (v: [number, number] | null, u: string, f = 0) =>
    v ? `${formatNumber(v[0], "en", f)} – ${formatNumber(v[1], "en", f)} ${u}` : d.markets.supply.notReleased;

  return (
    <>
      <PageHeader
        title="Sample regional supply outlook"
        intro="Illustrative arrival volumes and weekly supply scenarios."
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={close}>View regional reports</button>
            <TactileButton variant="primary" href="/app/markets">
              {d.markets.supply.viewMarkets}
            </TactileButton>
          </>
        }
      />
      <div className="wrap stack">
        <div className="toolbar">
          <label className="fld">
            <span className="label">{d.markets.supply.region}</span>
            <select className="select" value={sel} onChange={(e) => setSel(e.target.value)}>
              {regions.map((x) => <option key={x.id} value={x.id}>{lt(x.name, "en")}</option>)}
            </select>
          </label>
          <label className="fld">
            <span className="label">{d.markets.crop}</span>
            <select className="select" value={cropFilter} onChange={(e) => setCropFilter(e.target.value as CropFilter)}>
              {CROP_FILTERS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label className="fld">
            <span className="label">{d.markets.supply.week}</span>
            <select className="select" value={week} onChange={(e) => setWeek(e.target.value)}>
              {WEEKS.map((w) => <option key={w} value={w}>{formatDate(w, "en")}</option>)}
            </select>
          </label>
          <div role="group" aria-label={`${d.common.map} / ${d.common.table}`} style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
            <button type="button" className="chip" aria-pressed={view === "map"} onClick={() => setView("map")}>{d.common.map}</button>
            <button type="button" className="chip" aria-pressed={view === "table"} onClick={() => setView("table")}>{d.common.table}</button>
          </div>
        </div>
        <Notice tone="info" title={d.markets.supply.demandUnknown}>{d.markets.supply.demandNote}</Notice>
        <div className="grid-main">
          <section className="surface surface-pad">
            {view === "map" ? (
              <>
                <RegionMap
                  selected={sel}
                  onSelect={setSel}
                  label={regions.map((x) => `${lt(x.name, "en")}: ${d.markets.supply.classes[x.pressure]}`).join("; ")}
                  regionLabel={(id) => lt(regions.find((x) => x.id === id)!.name, "en")}
                  showMarkets={false}
                />
                <div className="legend" aria-label={d.markets.supply.legend}>
                  {(Object.keys(PRESSURE_FILL) as SupplyRegion["pressure"][]).map((k) => (
                    <span key={k}>
                      <i className={`sw ${k === "INSUFFICIENT_EVIDENCE" ? "hatch" : ""}`} style={k === "INSUFFICIENT_EVIDENCE" ? undefined : { background: PRESSURE_FILL[k] }} />
                      {d.markets.supply.classes[k]}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="ct-table">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">{d.markets.supply.region}</th>
                      <th scope="col">{d.markets.supply.pressure}</th>
                      <th scope="col" className="r">{d.markets.supply.production}</th>
                      <th scope="col" className="r">{d.markets.supply.arrivals}</th>
                      <th scope="col">{d.markets.supply.confidence}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {regions.map((x) => (
                      <tr key={x.id}>
                        <th scope="row">
                          <button type="button" className="link-btn" onClick={() => setSel(x.id)}>{lt(x.name, "en")}</button>
                        </th>
                        <td><Status tone={tone[x.pressure]}>{d.markets.supply.classes[x.pressure]}</Status></td>
                        <td className="r num">{rng(x.productionT, d.markets.tonnes)}</td>
                        <td className="r num">{rng(x.arrivalsT, d.markets.tonnes)}</td>
                        <td>{d.markets.supply.conf[x.confidence]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="surface surface-pad" aria-live="polite">
            <SectionHead title={lt(r.name, "en")} sub={cropFilter === "all" ? "All paddy varieties" : activeCrop.label} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
              <Status tone={tone[r.pressure]}>{d.markets.supply.classes[r.pressure]}</Status>
              <Status tone="none">{d.markets.supply.demandUnknown}</Status>
            </div>
            <dl className="kv">
              <dt>{d.markets.supply.cropArea}</dt><dd className="num">{rng(r.cropAreaHa, d.units.ha)}</dd>
              <dt>{d.markets.supply.yield}</dt><dd className="num">{rng(r.yieldTPerHa, "t/ha", 1)}</dd>
              <dt>{d.markets.supply.production}</dt><dd className="num">{rng(r.productionT, d.markets.tonnes)}</dd>
              <dt>{d.markets.supply.arrivals}</dt><dd className="num">{rng(r.arrivalsT, `${d.markets.tonnes} / ${d.markets.supply.week.toLowerCase()}`)}</dd>
              <dt>{d.markets.supply.confidence}</dt><dd>{d.markets.supply.conf[r.confidence]}</dd>
              <dt>{d.markets.supply.release}</dt><dd>{formatDate(r.release, "en")}</dd>
            </dl>
            <p className="meta">{lt(r.caveat, "en")}</p>
            <Evidence source={SUP_SRC} />
          </section>
        </div>
      </div>
    </>
  );
}
