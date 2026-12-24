"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CloudOff, Star } from "lucide-react";
import { SampleMandiBoard } from "./SampleMandiBoard";
import { PriceOutlook } from "@/components/forecast/PriceOutlook";
import { PageHeader } from "@/components/layout/PageHeader";
import { useMarketReport } from "@/lib/data/live";
import { divRound, formatDate, formatDateTime, formatMoney, parseRupees, type Paise } from "@/lib/format";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n, fmt } from "@/lib/i18n";
import { apDistrictNames, canonicalDistrict, marketDay } from "@/lib/market-report";
import { useDemo } from "@/lib/store";

const dataset = "https://data.gov.in/resource/variety-wise-daily-market-prices-data-commodity";
const label = (id: string | null) => id?.split(".").at(-1)?.replaceAll("-", " ") ?? "Unspecified";
const columns = ["district", "crop", "variety", "grade"] as const;
type Filter = (typeof columns)[number];
import { reportedVoiceCrop, voiceCrop } from "@/lib/voice/market";
const initialFilters = { district: "", crop: "", variety: "", grade: "" };
const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

type ReportView = "markets" | "harvest" | "supply" | "detail";
export function MarketReports({ openDemo, view = "markets", marketId, initialDay = "latest", initialDistrict = "", initialCrop = "" }: {
  openDemo?: () => void; view?: ReportView; marketId?: string; initialDay?: string; initialDistrict?: string; initialCrop?: string;
}) {
  const { d, locale } = useI18n();
  const [day, setDay] = useState(initialDay);
  const [filters, setFilters] = useState({ ...initialFilters, district: initialDistrict, crop: initialCrop });
  const [market, setMarket] = useState(marketId ?? "");
  const [watchedOnly, setWatchedOnly] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [cost, setCost] = useState("0");
  const [delivery, setDelivery] = useState<Record<string, string>>({});
  const watch = useDemo(s => s.bookmarks);
  const update = useDemo(s => s.set);
  const { data, status, reload } = useMarketReport(day);
  // the "latest" lookup can try several report days before it answers: after 8 s, say so and offer the sample
  const [slowFor, setSlowFor] = useState<string | null>(null);
  useEffect(() => {
    if (status !== "loading") return;
    const t = window.setTimeout(() => setSlowFor(day), 8000);
    return () => clearTimeout(t);
  }, [status, day]);
  const slow = status === "loading" && slowFor === day;
  const all = data?.rows ?? [];
  // the long report shows 30 rows at a time; any change of filters starts again from the top
  const [limit, setLimit] = useState({ sig: "", n: 30 });
  usePageControl(view === "detail" ? "market_detail" : view, patch => {
    if (patch.viewMode === "sample" && openDemo) {
      openDemo();
      return;
    }
    if (typeof patch.day === "string" && patch.day) {
      setDay(patch.day);
    }
    setFilters(previous => {
      const next = { ...previous };
      for (const field of columns) {
        const value = patch[field];
        if (typeof value === "string") next[field] = value === "all" ? "" : field === "district" ? canonicalDistrict(value) : value;
      }
      if (typeof patch.cropFilter === "string" && !patch.variety) {
        next.variety = patch.cropFilter === "all" ? "" : patch.cropFilter;
      }
      return next;
    });
    if (typeof patch.market === "string" && !marketId) {
      setMarket(patch.market === "all" ? "" : patch.market);
    }
    if (typeof patch.watchedOnly === "boolean") {
      setWatchedOnly(patch.watchedOnly);
    }
    if (typeof patch.quantity === "string" || typeof patch.quantity === "number") {
      setQuantity(String(patch.quantity));
    }
    if (typeof patch.cost === "string" || typeof patch.cost === "number") {
      setCost(String(patch.cost));
    }
    const id = view === "detail" && patch.toggleWatch === true ? marketId : patch.toggleWatchMarketId;
    if (typeof id === "string" && id) {
      const curWatch = useDemo.getState().bookmarks;
      update("bookmarks", curWatch.includes(id) ? curWatch.filter(v => v !== id) : [...curWatch, id]);
    }
  });
  const matches = (row: typeof all[number], field: Filter) =>
    !filters[field] || (row[field] ?? "Unspecified") === filters[field] ||
    normalized(label(row[field])) === normalized(filters[field]) || (field==="crop" && !!row.crop && !!voiceCrop(filters.crop) && reportedVoiceCrop(row.crop,voiceCrop(filters.crop)!));
  const rows = all.filter(row => columns.every(field => matches(row, field)) &&
    (!market || row.id === market) && (!watchedOnly || watch.includes(row.id)));
  const marketOptions = new Map(all.filter(row => matches(row, "district")).map(row => [row.id, row.market]));
  const filterLabels = { district: d.markets.district, crop: d.markets.crop, variety: d.markets.variety, grade: d.markets.grade };
  const quantityHundredths = /^\d{1,5}(\.\d{1,2})?$/.test(quantity) ? parseRupees(quantity) : null;
  const costs = parseRupees(cost);
  const estimates = quantityHundredths !== null && quantityHundredths > 0 && costs !== null;
  /** one price format everywhere: Indian grouping, paise only when the source has them */
  const money = (raw: string | null) => {
    if (raw === null) return "—";
    const v = Number(raw);
    if (!Number.isFinite(v)) return `₹${raw}`;
    return `₹${v.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
  };
  const sig = JSON.stringify([day, filters, market, watchedOnly]);
  const shownN = limit.sig === sig ? limit.n : 30;
  // the spread strip: the chosen crop, or the farm's crop (paddy) when no crop filter is set
  const focusCrop = filters.crop || all.find((r) => /paddy/i.test(r.crop ?? ""))?.crop || null;
  const spread = rows.filter((r) => focusCrop && (r.crop === focusCrop || normalized(label(r.crop)) === normalized(label(focusCrop))))
    .map((r) => ({ id: r.id, name: r.market, v: Number(r.modal) })).filter((x) => Number.isFinite(x.v) && x.v > 0);
  const regionCounts = new Map(apDistrictNames.filter(name => !filters.district || name === filters.district)
    .map(name => [name, new Set<string>()] as const));
  for (const r of rows) {
    const mandis = regionCounts.get(r.district) ?? new Set<string>();
    mandis.add(r.id);
    regionCounts.set(r.district, mandis);
  }
  const titles = { markets: "Market prices", harvest: "Compare sale proceeds", supply: "Regional market reports", detail: marketOptions.get(market) ?? "Mandi report" };

  return <>
    <PageHeader title={titles[view]} intro="Daily wholesale reports from Andhra Pradesh mandis."
      actions={<>
        {openDemo && <button type="button" className="btn btn-secondary" onClick={openDemo}>Explore sample scenarios</button>}
      </>} />
    <div className="wrap stack">
      <section className="mk-panel">
      <div className="toolbar mk-bar">
        <label className="fld"><span className="label">Report date (IST)</span>
          <select aria-label="Report date (IST)" className="select" value={day} onChange={e => { setDay(e.target.value); setFilters({ ...initialFilters, district: filters.district }); setMarket(marketId ?? ""); }}>
            <option value="latest">Latest per mandi, crop and grade · last 4 days</option>
            {Array.from({ length: 36 }, (_, i) => marketDay(i)).map(dt => <option key={dt}>{dt}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-secondary" onClick={reload}>Refresh</button>
      </div>
      <p aria-live="polite" className="mk-status" data-state={status}>{status === "loading" ? "Looking up the dated mandi report…" :
        status === "error" ? (data ? "Refresh failed. Showing the previously retrieved report." : "") : ""}
        {data && <> {data.coverage ? `Report window ${formatDate(data.coverage.from, locale)} – ${formatDate(data.coverage.to, locale)}` : `Reported ${formatDate(data.day, locale)}`} · last retrieval {formatDateTime(data.checked, locale)} IST.
          {!!data.coverage?.unavailable.length && <> Source unavailable for {data.coverage.unavailable.join(", ")}.</>}
          {data.rejected > 0 && <> {data.rejected} source rows excluded by validation.</>}
          {!!data.disagreements && <> {data.disagreements} same-day price comparisons withheld because the releases disagree.</>}</>}
      </p>
        <div className="toolbar mk-filters">
          <label className="fld"><span className="label">{filterLabels.district}</span>
            <select aria-label={filterLabels.district} className="select" value={filters.district} onChange={e => {
              setFilters({ ...filters, district: e.target.value });
              setMarket(marketId ?? "");
            }}>
              <option value="">All</option>
              {apDistrictNames.map(name => <option key={name}>{name}</option>)}
            </select></label>
          {data && columns.filter(field => field !== "district").map(field => <label className="fld" key={field}><span className="label">{filterLabels[field]}</span>
            <select aria-label={filterLabels[field]} className="select" value={filters[field]} onChange={e => setFilters({ ...filters, [field]: e.target.value,
              ...(field === "crop" ? { variety: "", grade: "" } : {}) })}>
              <option value="">All</option>
              {filters[field] && !all.some(row => (row[field] ?? "Unspecified") === filters[field]) && <option value={filters[field]}>{label(filters[field])}</option>}
              {[...new Set(all.filter(row => field !== "variety" && field !== "grade" || matches(row, "crop"))
                .map(row => row[field] ?? "Unspecified"))].sort().map(v => <option key={v} value={v}>{label(v)}</option>)}
            </select></label>)}
          {data && !marketId && <label className="fld"><span className="label">Mandi</span><select aria-label="Mandi" className="select" value={market} onChange={e => setMarket(e.target.value)}>
            <option value="">All</option>{[...marketOptions].sort((a,b) => a[1].localeCompare(b[1])).map(([id,name]) => <option value={id} key={id}>{name}</option>)}
          </select></label>}
          <label className="chip"><input type="checkbox" className="sr-only" checked={watchedOnly} onChange={e => setWatchedOnly(e.target.checked)} /> Watchlist</label>
        </div>
      </section>
      {view === "detail" && marketId && <PriceOutlook market={marketId} crop={filters.crop} variety={filters.variety} grade={filters.grade} />}
      {!data && slow && <p className="meta mk-slow">{d.markets.slow} <Link className="link" href="/app/markets/mkt-guntur">{d.markets.openSample}</Link></p>}
      {!data && status === "loading" && <div className="skel-table" aria-hidden>{Array.from({ length: 7 }, (_, i) => <div key={i} className="skel-row"><i /><i /><i /><i /></div>)}</div>}
      {!data && status === "error" && (
        <>
          <div className="mk-down" role="status">
            <span className="mk-down-ico" aria-hidden><CloudOff /></span>
            <div className="mk-down-txt"><p className="mk-down-t">{d.markets.liveDownTitle}</p><p className="meta">{d.markets.liveDownBody}</p></div>
            <div className="mk-down-acts"><button type="button" className="btn btn-primary btn-sm" onClick={reload}>{d.markets.retry}</button></div>
          </div>
          <SampleMandiBoard />
        </>
      )}
      {data && <>
        {view === "supply" && <section className="surface surface-pad">
          <h2>Reporting coverage by district</h2>
          <p>Counts show mandis reporting prices for the current filters. Arrival volumes and forward supply estimates are unavailable from this feed.</p>
          <ul className="dist">{[...regionCounts].sort(([a],[b]) => a.localeCompare(b)).map(([district, mandis]) =>
            <li key={district} style={{ "--n": mandis.size / Math.max(1, ...[...regionCounts].map(([, m]) => m.size)) } as React.CSSProperties}>
              <b className="num">{mandis.size}</b><span>{district}<small>reporting {mandis.size === 1 ? "mandi" : "mandis"}</small></span></li>)}</ul>
        </section>}
        <details className="surface surface-pad" open={view === "harvest" || undefined}><summary>Estimate sale proceeds</summary>
          <p>Each estimate uses the reported modal price, your saleable quantity, and your total deductions. Confirm your price with the buyer.</p>
          <div className="toolbar">
            <label className="fld">Saleable quantity (quintals)<input className="input" inputMode="decimal" value={quantity} onChange={e => setQuantity(e.target.value)} /></label>
            <label className="fld">Shared costs (₹)<input className="input" inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} /></label>
            {view === "harvest" && <label className="fld">Delivery cost for selected mandi (₹)
              <input className="input" inputMode="decimal" disabled={!market} value={delivery[market] ?? "0"} onChange={e => setDelivery({ ...delivery, [market]: e.target.value })} />
              <span className="meta">Select a mandi to set its cost, then choose All to compare.</span></label>}
          </div>
          {!estimates && <p>Enter a positive quantity and a nonnegative cost, each with up to two decimal places.</p>}
        </details>
        <section className="surface surface-pad" style={{ overflowX: "auto" }}>
          {spread.length >= 3 && <SpreadStrip crop={label(focusCrop)} points={spread} money={(v) => money(String(Math.round(v)))} />}
          <h2>Reported prices per quintal</h2>
          <p>{rows.length} observations · {new Set(rows.map(r => r.id)).size} mandis · {new Set(rows.map(r => r.district)).size} reported districts</p>
          {rows.length ? <table className="table mk-table"><thead><tr>{["Mandi / district", "Crop / variety / grade", "Modal", d.markets.colRange, "Estimated net", "Watch"].map(h => <th key={h} scope="col">{h === "Watch" ? <span className="sr-only">{h}</span> : h}</th>)}</tr></thead>
            <tbody>{rows.slice(0, shownN).map(r => {
              const rate = parseRupees(r.modal.replace(/(\.\d{2})0+$/, "$1"));
              const product = rate !== null && estimates ? rate * quantityHundredths : null;
              const transport = parseRupees(delivery[r.id] ?? "0");
              const net = product !== null && Number.isSafeInteger(product) && costs !== null && transport !== null ? divRound(product, 100) - costs - transport : null;
              const watching = watch.includes(r.id);
              return <tr key={JSON.stringify([r.id,r.crop,r.variety,r.grade])}>
                <th scope="row">{view === "detail" ? r.market : <Link className="link" href={`/app/markets/${encodeURIComponent(r.id)}?day=${r.reportedDay ?? data.day}`}>{r.market}</Link>}<div className="meta">{r.district} · {formatDate(r.reportedDay ?? data.day, locale)}</div>
                  {r.reportedDistrict && r.reportedDistrict !== r.district && <div className="meta">Source district: {r.reportedDistrict}</div>}</th>
                <td><span className="mk-crop">{label(r.crop)}</span><div className="meta">{label(r.variety)} · {label(r.grade)}</div></td>
                <td className="mk-modal num"><b>{money(r.modal)}</b><div className="meta">{r.release}</div></td>
                <td className="mk-range num"><RangeCell min={Number(r.min)} modal={Number(r.modal)} max={Number(r.max)} /><span className="meta">{r.min === r.max ? money(r.min) : `${money(r.min)} – ${money(r.max)}`}</span></td>
                <td className="num mk-net" data-label="Estimated net">{formatMoney(net as Paise | null, locale, { exact: net !== null && net % 100 !== 0 })}</td>
                <td><button type="button" className="mk-star" aria-pressed={watching} aria-label={fmt(watching ? d.markets.watchOn : d.markets.watchOff, { name: r.market })} title={watching ? d.markets.watching : d.markets.watch} onClick={() => update("bookmarks", watching ? watch.filter(id => id !== r.id) : [...watch,r.id])}><Star aria-hidden /></button></td>
              </tr>;
            })}</tbody></table> : <p>{filters.district ? `No matching mandi price reports for ${filters.district} in this selection.` : all.length ? "No observations match these filters." : "No market observations were reported for this date."}</p>}
          {rows.length > shownN && (
            <div className="mk-more">
              <span className="meta num">{fmt(d.markets.showing, { n: shownN, total: rows.length })}</span>
              <button type="button" className="btn btn-secondary" onClick={() => setLimit({ sig, n: shownN + 30 })}>{fmt(d.markets.showMore, { n: Math.min(30, rows.length - shownN) })}</button>
            </div>
          )}
        </section>
        <p className="meta">This source publishes daily wholesale prices. It has no buyer bids and no arrival quantities.</p>
      </>}
      <p className="meta mk-src">Source: AGMARKNET, Directorate of Marketing and Inspection, Open Government Data Platform India ·{" "}
        <a className="link" href={dataset}>Variety-wise daily prices</a> · <a className="link" href="https://data.gov.in/apis/9ef84268-d588-465a-a308-a864a43d0070">Current daily prices</a> ·{" "}
        <a className="link" href="https://data.gov.in/Godl">Government Open Data License – India</a> · <a className="link" href="https://www.enam.gov.in/web/dashboard/live_price">Compare e-NAM trade prices</a></p>
    </div>
  </>;
}

/** Where the modal sits between the day's minimum and maximum for one row (a hairline track, the modal as a tick). */
function RangeCell({ min, modal, max }: { min: number; modal: number; max: number }) {
  if (![min, modal, max].every(Number.isFinite) || max <= min) return <span className="mk-rbar" data-flat aria-hidden><i style={{ left: "50%" }} /></span>;
  const at = Math.max(0, Math.min(1, (modal - min) / (max - min)));
  return <span className="mk-rbar" aria-hidden><i style={{ left: `${at * 100}%` }} /></span>;
}

/**
 * One crop across the report's mandis on one price axis: mandis at about the same price stack into a column (a dot
 * histogram), the median is a tick. Shows at a glance whether a price is high or low for the day, before the table.
 */
function SpreadStrip({ crop, points, money }: { crop: string; points: { id: string; name: string; v: number }[]; money: (v: number) => string }) {
  const { d } = useI18n();
  const vs = points.map((p) => p.v).sort((a, b) => a - b);
  const lo = vs[0]!, hi = vs.at(-1)!, mid = vs.length % 2 ? vs[(vs.length - 1) >> 1]! : (vs[vs.length / 2 - 1]! + vs[vs.length / 2]!) / 2;
  const span = hi - lo || 1, BINS = 64;
  const bins = Array.from({ length: BINS }, () => 0);
  for (const v of vs) bins[Math.min(BINS - 1, Math.floor(((v - lo) / span) * BINS))]!++;
  const most = Math.max(...bins), H = 56, unit = Math.min(8, H / most);
  const x = (v: number) => `${(((v - lo) / span) * 100).toFixed(2)}%`;
  return (
    <figure className="mk-spread" aria-label={fmt(d.markets.spreadAria, { crop, n: points.length, lo: money(lo), hi: money(hi), mid: money(mid) })}>
      <figcaption>
        <b className="mk-spread-t">{fmt(d.markets.spreadTitle, { crop })}</b>
        <span className="meta">{fmt(d.markets.spreadSub, { n: points.length })}</span>
      </figcaption>
      <div className="mk-spread-axis" aria-hidden>
        {bins.map((c, i) => c > 0 && (
          <i key={i} title={`${c} × ${money(lo + ((i + 0.5) / BINS) * span)}`} style={{ left: `${((i + 0.5) / BINS) * 100}%`, height: `${Math.max(7, c * unit)}px` }} />
        ))}
        <span className="mk-spread-mid" style={{ left: x(mid) }} />
      </div>
      <dl className="mk-spread-k num">
        <div><dt>{d.markets.spreadLow}</dt><dd>{money(lo)}</dd></div>
        <div data-mid><dt>{d.markets.spreadMedian}</dt><dd>{money(mid)}</dd></div>
        <div><dt>{d.markets.spreadHigh}</dt><dd>{money(hi)}</dd></div>
      </dl>
    </figure>
  );
}
