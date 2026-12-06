"use client";
import Link from "next/link";
import { sampleSelection, useCatalog, useReportingSeason } from "@/lib/data";
import { useState } from "react";
import { CalendarClock, Camera, LineChart, Map as MapIcon, MessageCircle, ShieldCheck, Wallet } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate, formatDay, formatShort, DEMO_NOW, daysBetween, formatNumber } from "@/lib/format";
import { Money, Evidence, Status, Notice, EmptyState, SectionHead } from "@/components/ui/primitives";
import { FieldMap, STAGE_FILL } from "@/components/data/FieldMap";

export default function TodayPage() {
  const { FARMS, FIELDS, TASKS, INDICES, WARNINGS, SEASONS, margin, MARKETS, priceSeries, lastReported, forecast, BIDS, MARKET_DEFAULTS } = useCatalog();
  const { d, locale } = useI18n();
  const hydrated = useHydrated();
  const farmId = useDemo((s) => s.farmId);
  const taskStatus = useDemo((s) => s.taskStatus);
  const ledger = useDemo((s) => s.ledger);
  const reportSeason = useReportingSeason();
  const dismissed = useDemo((s) => s.dismissed);
  const set = useDemo((s) => s.set);
  const [dismissMsg, setDismissMsg] = useState(false);
  const farm = FARMS.find((f) => f.id === farmId) ?? FARMS[0]!;

  if (hydrated && farm.kind === "empty") {
    return (
      <>
        <PageHeader />
        <div className="wrap">
          <EmptyState title={d.today.emptyFarmTitle} body={d.today.emptyFarmBody}
            action={<div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <Link className="btn btn-primary" href="/app/farm/fields?add=1">{d.today.addField}</Link>
              <button type="button" className="btn btn-secondary" onClick={() => { const sel = sampleSelection(); set("farmId", sel.farmId); set("seasonId", sel.seasonId); }}>{d.today.useSampleFarm}</button>
            </div>} />
        </div>
      </>
    );
  }

  const fields = FIELDS.filter((f) => f.farmId === farm.id);
  const tasks = TASKS.filter((t) => fields.some((f) => f.id === t.fieldId)).map((t) => ({ ...t, status: taskStatus[t.id] ?? t.status }))
    .filter((t) => t.status === "todo").sort((a, b) => (a.priority === "high" ? -1 : 0) - (b.priority === "high" ? -1 : 0) || a.due.localeCompare(b.due));
  const next = tasks[0];
  const nextField = next && FIELDS.find((f) => f.id === next.fieldId);
  const daysToDue = next ? daysBetween(DEMO_NOW, next.due) : 0;

  const m = margin(ledger, reportSeason, "actual");
  const mk = MARKETS.find((x) => x.id === MARKET_DEFAULTS.marketId) ?? MARKETS[0]!;
  const last = lastReported(priceSeries(mk.id));
  const fc = forecast(mk.id).points.slice(0, 7);
  const lo = Math.min(...fc.map((p) => p.p10)), hi = Math.max(...fc.map((p) => p.p90));
  const bid = BIDS[mk.id]?.[0];
  const canalIdx = INDICES.filter((i) => fields.some((f) => f.id === i.fieldId) && i.index === "NDVI" && i.value !== null).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const idxField = FIELDS.find((f) => f.id === canalIdx?.fieldId);
  const warn = WARNINGS.find((w) => new Date(w.validTo) > DEMO_NOW && !dismissed.includes(w.id));
  const fills = Object.fromEntries(fields.map((f) => [f.id, { fill: STAGE_FILL[f.stage] ?? "#ccc" }]));
  const kharif = SEASONS.find((s) => s.id === reportSeason) ?? SEASONS[0]!;

  const quick = [
    { href: "/app/ask", icon: MessageCircle, label: d.today.askKairos },
    { href: "/app/markets", icon: LineChart, label: d.today.checkPrice },
    { href: "/app/money/entries/new", icon: Wallet, label: d.today.addExpense },
    { href: "/app/inputs/check", icon: ShieldCheck, label: d.today.checkPurchase },
  ];

  return (
    <>
      <PageHeader intro={`${fmt(d.today.greeting, { name: lt(farm.farmerName, locale) })} · ${formatDay(DEMO_NOW, locale)} · ${lt(farm.name, locale)}`} />
      <div className="wrap grid-today">
        <div className="stack">
          {warn && (<div className="o1">
            <Notice tone="warn" title={lt(warn.title, locale)}
              action={<button type="button" className="btn btn-quiet btn-sm" onClick={() => { set("dismissed", [...dismissed, warn.id]); setDismissMsg(true); }}>{d.today.dismiss}</button>}>
              <span>{lt(warn.body, locale)} </span><Link className="link" href="/app/farm/weather">{d.routes.weather.title}</Link>
            </Notice></div>
          )}
          {dismissMsg && <p role="status" className="meta">{d.today.dismissed}</p>}

          {next && nextField ? (
            <section aria-labelledby="next-task" className="focal o2">
              <p className="focal-eyebrow"><CalendarClock aria-hidden width={16} /> {d.today.nextTask} · {daysToDue === 1 ? d.today.dueTomorrow : fmt(d.today.dueOn, { date: formatDate(next.due, locale) })}</p>
              <h2 id="next-task" className="focal-title">{lt(next.title, locale)}</h2>
              <p className="focal-reason"><b>{d.today.reason}:</b> {lt(next.reason, locale)}</p>
              <div className="focal-meta">
                <span>{lt(nextField.name, locale)} · {formatNumber(nextField.areaAcres, locale)} {d.units.acre}</span>
                <Evidence source={next.source} />
              </div>
              <div className="focal-actions">
                <Link className="btn btn-primary" href={`/app/farm/tasks#${next.id}`}>{d.today.reviewNextTask}</Link>
                <Link className="btn btn-secondary" href={`/app/farm/fields/${nextField.id}`}>{d.today.viewField}</Link>
              </div>
            </section>
          ) : <div className="o2"><EmptyState title={d.today.noTasks} /></div>}

          <div className="two-col o5">
            <section className="surface surface-pad" aria-labelledby="money-h">
              <SectionHead id="money-h" title={d.today.yourMoney} sub={lt(kharif.name, locale)} />
              <p className="meta" style={{ margin: 0 }}>{d.today.actualNet}</p>
              <p className="kpi"><Money value={m.net} /></p>
              <p className="meta">{fmt(d.today.coverage, { verified: m.verifiedShare.verified, total: m.verifiedShare.total })}</p>
              <Link className="link" href="/app/money">{d.today.viewMoney}</Link>
            </section>
            <section className="surface surface-pad" aria-labelledby="market-h">
              <SectionHead id="market-h" title={d.today.marketWatch} sub={`${lt(mk.name, locale)} · ${MARKET_DEFAULTS.variety} · ${MARKET_DEFAULTS.grade}`} />
              <p className="meta" style={{ margin: 0 }}>{d.today.lastObserved} · {last ? formatDate(last.date, locale) : "—"}</p>
              <p className="kpi"><Money value={last?.modal} /><span className="kpi-unit"> / {d.units.quintal}</span></p>
              <dl className="mini-dl">
                <dt>{d.today.forecastRange}</dt><dd><Money value={lo} /> – <Money value={hi} /></dd>
                {bid && <><dt>{d.today.sampleBid}</dt><dd><Money value={bid.price} /> · {d.common.expires} {formatShort(bid.validTo, locale)}</dd></>}
              </dl>
              <p className="meta">{d.today.notAnOffer}</p>
              <Link className="link" href={`/app/markets/${mk.id}`}>{d.today.viewMarkets}</Link>
            </section>
          </div>

          <section aria-labelledby="up-h" className="o6">
            <SectionHead id="up-h" title={d.today.upcoming} action={<Link className="link" href="/app/farm/tasks">{d.today.seeAllTasks}</Link>} />
            <ul className="task-list">
              {tasks.slice(1, 4).map((t) => {
                const f = FIELDS.find((x) => x.id === t.fieldId)!;
                return (
                  <li key={t.id}>
                    <span className="task-date num">{formatShort(t.due, locale)}</span>
                    <span style={{ flex: 1, minWidth: 0 }}><Link href={`/app/farm/tasks#${t.id}`} className="task-link">{lt(t.title, locale)}</Link><span className="meta"> · {lt(f.name, locale)}</span></span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <aside className="stack" aria-label={d.today.quickActions}>
          <section className="surface surface-pad o3">
            <SectionHead title={d.today.quickActions} />
            <ul className="qa-grid">
              {quick.map((q) => (
                <li key={q.href}><Link href={q.href} className="qa"><span className="qa-ico"><q.icon aria-hidden /></span>{q.label}</Link></li>
              ))}
            </ul>
            <Link href="/app/inputs/documents" className="link" style={{ display: "inline-flex", gap: 6, alignItems: "center", marginTop: 12 }}><Camera aria-hidden width={16} />{d.today.scanReceipt}</Link>
          </section>

          <section className="surface surface-pad o4" aria-labelledby="fc-h">
            <SectionHead id="fc-h" title={d.today.fieldCondition} action={<Link className="btn btn-secondary btn-sm" href="/app/maps?mode=field"><MapIcon aria-hidden />{d.today.openMaps}</Link>} />
            <FieldMap fills={fills} height={190} showLabels={false} fitFields={fields.map((f) => f.id)} ariaLabel={`${lt(farm.name, locale)}: ${fields.length} ${d.today.fields}`} />
            {canalIdx && (
              <div style={{ marginTop: 12 }}>
                <p style={{ margin: 0 }}><b>{d.today.vegetationProxy}: <span className="num">{canalIdx.value?.toFixed(2)}</span></b> · {lt(idxField?.name, locale)}</p>
                <p className="meta" style={{ margin: "2px 0 6px" }}>{formatDate(canalIdx.date, locale)} · {canalIdx.sensor} · {canalIdx.resolutionM} m · {canalIdx.coveragePct}% {d.status.current.toLowerCase()}</p>
                <Status tone="info">{d.today.notDiagnosis}</Status>
              </div>
            )}
          </section>
          <p className="meta o7">{fmt(d.today.dataNote, { date: formatDate(DEMO_NOW, locale) })}</p>
        </aside>
      </div>
    </>
  );
}
