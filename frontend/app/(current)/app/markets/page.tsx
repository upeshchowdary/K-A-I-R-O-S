"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { voiceCrop } from "@/lib/voice/market";
import { apDistrictNames, marketDay } from "@/lib/market-report";
import { Eye, EyeOff, Layers } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { type Paise, formatDate, formatShort } from "@/lib/format";
import { Money, Status, Notice, SectionHead } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";
import { MarketReports } from "@/components/data/MarketReports";

type CropFilter = "all" | "bpt-5204" | "mtu-1010";

const CROP_OPTIONS: { id: CropFilter; label: string; variety?: string }[] = [
  { id: "all", label: "All" },
  { id: "bpt-5204", label: "Paddy — BPT 5204", variety: "BPT 5204" },
  { id: "mtu-1010", label: "Paddy — MTU 1010", variety: "MTU 1010" },
];

export default function MarketsPage() {
  return <Suspense fallback={null}><MarketsWorkspace /></Suspense>;
}
function MarketsWorkspace() {
  const params = useSearchParams();
  const [sample, setSample] = useState(false);
  const district = apDistrictNames.find(name => name === params.get("district")) ?? "";
  const initialCrop = voiceCrop(params.get("crop") ?? "") ?? "";
  const requestedDay = params.get("day") ?? "latest";
  const day = /^\d{4}-\d{2}-\d{2}$/.test(requestedDay) && requestedDay >= marketDay(35) && requestedDay <= marketDay() ? requestedDay : "latest";
  return sample ? <SampleMarkets close={() => setSample(false)} /> : <MarketReports key={JSON.stringify([district, day, initialCrop])} initialDistrict={district} initialDay={day} initialCrop={initialCrop} openDemo={() => setSample(true)} />;
}

function SampleMarkets({ close }: { close: () => void }) {
  const { MARKETS, CROPS, priceSeries, lastReported, forecast, BIDS, MARKET_DEFAULTS } = useCatalog();
  const { d } = useI18n();
  const st = useDemo();
  const watch = st.bookmarks;
  const crop = CROPS[0];
  const [cropFilter, setCropFilter] = useState<CropFilter>("all");
  const [variety, setVariety] = useState<string>(MARKET_DEFAULTS.variety);
  const [grade, setGrade] = useState<string>(MARKET_DEFAULTS.grade);
  const [district, setDistrict] = useState("all");
  const districts = [...new Set(MARKETS.map((m) => lt(m.district, "en")))];
  const shown = MARKETS.filter((m) => district === "all" || lt(m.district, "en") === district);
  const toggleWatch = (id: string) => st.set("bookmarks", watch.includes(id) ? watch.filter((x) => x !== id) : [...watch, id]);

  const handleCropChange = (val: CropFilter) => {
    setCropFilter(val);
    const opt = CROP_OPTIONS.find((o) => o.id === val);
    if (opt?.variety) setVariety(opt.variety);
  };

  const handleVarietyChange = (val: string) => {
    setVariety(val);
    if (val === "BPT 5204") setCropFilter("bpt-5204");
    else if (val === "MTU 1010") setCropFilter("mtu-1010");
    else setCropFilter("all");
  };

  usePageControl("markets", (patch) => {
    if (patch.viewMode === "reported") {
      close();
      return;
    }
    if (typeof patch.cropFilter === "string" && (patch.cropFilter === "all" || patch.cropFilter === "bpt-5204" || patch.cropFilter === "mtu-1010")) {
      handleCropChange(patch.cropFilter);
    }
    if (typeof patch.variety === "string" && crop.varieties.includes(patch.variety as (typeof crop.varieties)[number])) {
      handleVarietyChange(patch.variety);
    }
    if (typeof patch.grade === "string" && crop.grades.includes(patch.grade as (typeof crop.grades)[number])) {
      setGrade(patch.grade);
    }
    if (typeof patch.district === "string") {
      if (patch.district === "all") setDistrict("all");
      else {
        const matchD = districts.find((x) => x.toLowerCase().includes(patch.district!.toString().toLowerCase()));
        if (matchD) setDistrict(matchD);
      }
    }
    if (typeof patch.toggleWatchMarketId === "string" && MARKETS.some((m) => m.id === patch.toggleWatchMarketId)) {
      toggleWatch(patch.toggleWatchMarketId);
    }
  });

  const activeCropLabel = CROP_OPTIONS.find((o) => o.id === cropFilter)?.label ?? lt(crop.name, "en");

  return (
    <>
      <PageHeader
        title="Sample market scenarios"
        intro="Illustrative prices, forecast ranges and buyer bids."
        actions={
          <>
            <button className="btn btn-secondary" type="button" onClick={close}>View reported prices</button>
            <TactileButton variant="primary" href="/app/markets/harvest">
              {d.markets.compareOptions}
            </TactileButton>
            <TactileButton variant="secondary" href="/app/markets/supply">
              <Layers aria-hidden />{d.markets.regionalOutlook}
            </TactileButton>
          </>
        }
      />
      <div className="wrap stack">
        <div className="toolbar" aria-label={d.common.filters} role="group">
          <label className="fld">
            <span className="label">{d.markets.crop}</span>
            <select className="select" value={cropFilter} onChange={(e) => handleCropChange(e.target.value as CropFilter)}>
              {CROP_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
          </label>
          <label className="fld">
            <span className="label">{d.markets.variety}</span>
            <select className="select" value={variety} onChange={(e) => handleVarietyChange(e.target.value)}>
              {crop.varieties.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <label className="fld">
            <span className="label">{d.markets.grade}</span>
            <select className="select" value={grade} onChange={(e) => setGrade(e.target.value)}>
              {crop.grades.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          <label className="fld">
            <span className="label">{d.markets.district}</span>
            <select className="select" value={district} onChange={(e) => setDistrict(e.target.value)}>
              <option value="all">{d.markets.allDistricts}</option>
              {districts.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
        </div>
        <Notice tone="info" title={d.markets.forecastNote} />
        <section className="surface" aria-labelledby="obs-h" style={{ overflowX: "auto" }}>
          <div style={{ padding: "18px 20px 0" }}>
            <SectionHead
              id="obs-h"
              title={d.markets.observed}
              sub={`${cropFilter === "all" ? lt(crop.name, "en") : activeCropLabel} · ${variety} · ${grade} · ${d.markets.perQ}`}
            />
          </div>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{d.routes.marketDetail.title}</th>
                <th scope="col">{d.markets.lastReport}</th>
                <th scope="col" className="r">{d.markets.min}</th>
                <th scope="col" className="r">{d.markets.modal}</th>
                <th scope="col" className="r">{d.markets.max}</th>
                <th scope="col" className="r">{d.markets.forecastRange}</th>
                <th scope="col">{d.markets.bids}</th>
                <th scope="col"><span className="sr-only">{d.markets.watch}</span></th>
              </tr>
            </thead>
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
                    <th scope="row">
                      <Link className="link" href={`/app/markets/${m.id}`}>{lt(m.name, "en")}</Link>
                      <span className="meta" style={{ display: "block", fontWeight: 400 }}>{fmt(d.markets.distance, { km: m.distanceKm })}</span>
                    </th>
                    <td>
                      {last ? formatDate(last.date, "en") : "—"}
                      {today.status !== "reported" && (
                        <>
                          <br />
                          <Status tone="none">
                            {today.status === "closed" ? d.markets.statusClosed : d.markets.statusNotReported} · {formatShort(today.date, "en")}
                          </Status>
                        </>
                      )}
                    </td>
                    <td className="r num"><Money value={last?.min} /></td>
                    <td className="r num" style={{ fontWeight: 750 }}><Money value={last?.modal} /></td>
                    <td className="r num"><Money value={last?.max} /></td>
                    <td className="r num" style={{ color: "var(--water)" }}>
                      <Money value={Math.min(...fc.map((p) => p.p10)) as Paise} /> – <Money value={Math.max(...fc.map((p) => p.p90)) as Paise} />
                    </td>
                    <td>
                      {bid ? (
                        <>
                          <Money value={bid.price} />{" "}
                          <span className="meta">· {fmt(d.markets.bidValid, { date: formatShort(bid.validTo, "en") })}</span>
                        </>
                      ) : <span className="meta">{d.markets.noBids}</span>}
                    </td>
                    <td>
                      <TactileButton variant={w ? "secondary" : "quiet"} size="sm" onClick={() => toggleWatch(m.id)}>
                        {w ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{w ? d.markets.watching : d.markets.watch}
                      </TactileButton>
                    </td>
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
