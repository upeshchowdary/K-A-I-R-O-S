"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { useMarketReport } from "@/lib/data/live";
import { divRound, formatDate, formatDateTime, formatMoney, parseRupees, type Paise } from "@/lib/format";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { apDistrictNames, canonicalDistrict, marketDay } from "@/lib/market-report";
import { useDemo } from "@/lib/store";

const dataset = "https://data.gov.in/resource/variety-wise-daily-market-prices-data-commodity";
const label = (id: string | null) => id?.split(".").at(-1)?.replaceAll("-", " ") ?? "Unspecified";
const columns = ["district", "crop", "variety", "grade"] as const;
type Filter = (typeof columns)[number];
const initialFilters = { district: "", crop: "", variety: "", grade: "" };
const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

type ReportView = "markets" | "harvest" | "supply" | "detail";
export function MarketReports({ openDemo, view = "markets", marketId, initialDay = "latest" }: {
  openDemo?: () => void; view?: ReportView; marketId?: string; initialDay?: string;
}) {
  const { d, locale } = useI18n();
  const [day, setDay] = useState(initialDay);
  const [filters, setFilters] = useState(initialFilters);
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
    normalized(label(row[field])) === normalized(filters[field]);
  const rows = all.filter(row => columns.every(field => matches(row, field)) &&
    (!market || row.id === market) && (!watchedOnly || watch.includes(row.id)));
  const marketOptions = new Map(all.filter(row => matches(row, "district")).map(row => [row.id, row.market]));
  const filterLabels = { district: d.markets.district, crop: d.markets.crop, variety: d.markets.variety, grade: d.markets.grade };
  const quantityHundredths = /^\d{1,5}(\.\d{1,2})?$/.test(quantity) ? parseRupees(quantity) : null;
  const costs = parseRupees(cost);
  const estimates = quantityHundredths !== null && quantityHundredths > 0 && costs !== null;
  const money = (raw: string | null) => raw === null ? "—" : `₹${raw.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1")}`;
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
        {view !== "markets" && <Link className="btn btn-secondary" href="/app/markets">Market prices</Link>}
        {view !== "harvest" && <Link className="btn btn-secondary" href="/app/markets/harvest">Compare sale proceeds</Link>}
        {view !== "supply" && <Link className="btn btn-secondary" href="/app/markets/supply">Regional reports</Link>}
        {openDemo && <button type="button" className="btn btn-secondary" onClick={openDemo}>Explore sample scenarios</button>}
      </>} />
    <div className="wrap stack">
      <div className="toolbar">
        <label className="fld"><span className="label">Report date (IST)</span>
          <select aria-label="Report date (IST)" className="select" value={day} onChange={e => { setDay(e.target.value); setFilters({ ...initialFilters, district: filters.district }); setMarket(marketId ?? ""); }}>
            <option value="latest">Latest per mandi, crop and grade · last 4 days</option>
            {Array.from({ length: 36 }, (_, i) => marketDay(i)).map(dt => <option key={dt}>{dt}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-secondary" onClick={reload}>Refresh</button>
      </div>
      <p className="meta mk-src">Source: AGMARKNET, Directorate of Marketing and Inspection, Open Government Data Platform India ·{" "}
        <a className="link" href={dataset}>Variety-wise daily prices</a> · <a className="link" href="https://data.gov.in/apis/9ef84268-d588-465a-a308-a864a43d0070">Current daily prices</a> ·{" "}
        <a className="link" href="https://data.gov.in/Godl">Government Open Data License – India</a> · <a className="link" href="https://www.enam.gov.in/web/dashboard/live_price">Compare e-NAM trade prices</a></p>
      <p aria-live="polite" className="mk-status" data-state={status}>{status === "loading" ? "Looking up the dated mandi report…" :
        status === "error" ? (data ? "Refresh failed. Showing the previously retrieved report." : "The market report is unavailable. Retry or choose another date.") : ""}
        {data && <> {data.coverage ? `Report window ${formatDate(data.coverage.from, locale)} – ${formatDate(data.coverage.to, locale)}` : `Reported ${formatDate(data.day, locale)}`} · last retrieval {formatDateTime(data.checked, locale)} IST.
          {!!data.coverage?.unavailable.length && <> Source unavailable for {data.coverage.unavailable.join(", ")}.</>}
          {data.rejected > 0 && <> {data.rejected} source rows excluded by validation.</>}
          {!!data.disagreements && <> {data.disagreements} same-day price comparisons withheld because the releases disagree.</>}</>}
      </p>
        <div className="toolbar">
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
      {!data && slow && <p className="meta mk-slow">{d.markets.slow} <Link className="link" href="/app/markets/mkt-guntur">{d.markets.openSample}</Link></p>}
      {!data && status === "loading" && <div className="skel-table" aria-hidden>{Array.from({ length: 7 }, (_, i) => <div key={i} className="skel-row"><i /><i /><i /><i /></div>)}</div>}
      {!data && status === "error" && <div className="empty"><p className="empty-t">{d.markets.liveDownTitle}</p><p className="meta">{d.markets.liveDownBody}</p><div className="empty-acts"><button type="button" className="btn btn-primary" onClick={reload}>{d.markets.retry}</button><Link className="btn btn-secondary" href="/app/markets/mkt-guntur">{d.markets.openSample}</Link></div></div>}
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
          <h2>Reported prices per quintal</h2>
          <p>{rows.length} observations · {new Set(rows.map(r => r.id)).size} mandis · {new Set(rows.map(r => r.district)).size} reported districts</p>
          {rows.length ? <table className="table"><thead><tr>{["Mandi / district", "Crop / variety / grade", "Minimum", "Modal", "Maximum", "Estimated net", "Watch"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{rows.map(r => {
              const rate = parseRupees(r.modal.replace(/(\.\d{2})0+$/, "$1"));
              const product = rate !== null && estimates ? rate * quantityHundredths : null;
              const transport = parseRupees(delivery[r.id] ?? "0");
              const net = product !== null && Number.isSafeInteger(product) && costs !== null && transport !== null ? divRound(product, 100) - costs - transport : null;
              const watching = watch.includes(r.id);
              return <tr key={JSON.stringify([r.id,r.crop,r.variety,r.grade])}>
                <th scope="row">{view === "detail" ? r.market : <Link className="link" href={`/app/markets/${encodeURIComponent(r.id)}?day=${r.reportedDay ?? data.day}`}>{r.market}</Link>}<div className="meta">{r.district} · {formatDate(r.reportedDay ?? data.day, locale)}</div>
                  {r.reportedDistrict && r.reportedDistrict !== r.district && <div className="meta">Source district: {r.reportedDistrict}</div>}</th>
                <td>{label(r.crop)}<div className="meta">{label(r.variety)} · {label(r.grade)}</div></td>
                <td>{money(r.min)}</td><td>{money(r.modal)}<div className="meta">{r.release}</div></td><td>{money(r.max)}</td>
                <td>{formatMoney(net as Paise | null, locale, { exact: true })}</td>
                <td><button type="button" className="btn btn-secondary" aria-pressed={watching} onClick={() => update("bookmarks", watching ? watch.filter(id => id !== r.id) : [...watch,r.id])}>{watching ? d.markets.watching : d.markets.watch}</button></td>
              </tr>;
            })}</tbody></table> : <p>{filters.district ? `No matching mandi price reports for ${filters.district} in this selection.` : all.length ? "No observations match these filters." : "No market observations were reported for this date."}</p>}
        </section>
        <p className="meta">This source publishes daily wholesale prices. Buyer bids, forecast prices and arrival quantities require separate sources.</p>
      </>}
    </div>
  </>;
}
