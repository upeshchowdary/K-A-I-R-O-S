"use client";
import Link from "next/link";
import { sampleSelection, useCatalog, useFields, useReportingSeason } from "@/lib/data";
import { useState } from "react";
import { CalendarClock, Camera, LineChart, Map as MapIcon, MessageCircle, ShieldCheck, Wallet } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate, formatDay, formatShort, DEMO_NOW, daysBetween, formatNumber } from "@/lib/format";
import { Money, Evidence, Status, Notice, EmptyState, SectionHead } from "@/components/ui/primitives";
import { TactileButton, Reveal } from "@/components/ui/MotionPrimitives";
import { FieldMap, STAGE_FILL } from "@/components/data/FieldMap";

export default function TodayPage() {
  const { FARMS, TASKS, INDICES, WARNINGS, SEASONS, margin, MARKETS, priceSeries, lastReported, forecast, BIDS, MARKET_DEFAULTS, FIELD_GEOMETRY } = useCatalog();
  const fields = useFields().data ?? [];
  const { d } = useI18n();
  const hydrated = useHydrated();
  const farmId = useDemo((s) => s.farmId);
  const taskStatus = useDemo((s) => s.taskStatus);
  const ledger = useDemo((s) => s.ledger);
  const reportSeason = useReportingSeason();
  const dismissed = useDemo((s) => s.dismissed);
  const set = useDemo((s) => s.set);
  const [dismissMsg, setDismissMsg] = useState(false);
  const farm = FARMS.find((f) => f.id === farmId) ?? FARMS[0]!;

  if (hydrated && farm.kind === "empty" && fields.length === 0) {
    return (
      <>
        <PageHeader />
        <div className="wrap">
          <EmptyState
            title={d.today.emptyFarmTitle}
            body={d.today.emptyFarmBody}
            action={
              <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                <TactileButton variant="primary" magnetic href="/app/farm/fields?add=1">{d.today.addField}</TactileButton>
                <TactileButton
                  variant="secondary"
                  onClick={() => {
                    const sel = sampleSelection();
                    set("farmId", sel.farmId);
                    set("seasonId", sel.seasonId);
                  }}
                >
                  {d.today.useSampleFarm}
                </TactileButton>
              </div>
            }
          />
        </div>
      </>
    );
  }

  const tasks = TASKS.filter((t) => fields.some((f) => f.id === t.fieldId))
    .map((t) => ({ ...t, status: taskStatus[t.id] ?? t.status }))
    .filter((t) => t.status === "todo")
    .sort((a, b) => (a.priority === "high" ? -1 : 0) - (b.priority === "high" ? -1 : 0) || a.due.localeCompare(b.due));
  const next = tasks[0];
  const nextField = next && fields.find((f) => f.id === next.fieldId);
  const daysToDue = next ? daysBetween(DEMO_NOW, next.due) : 0;

  const m = margin(ledger, reportSeason, "actual");
  const mk = MARKETS.find((x) => x.id === MARKET_DEFAULTS.marketId) ?? MARKETS[0]!;
  const last = lastReported(priceSeries(mk.id));
  const fc = forecast(mk.id).points.slice(0, 7);
  const lo = Math.min(...fc.map((p) => p.p10));
  const hi = Math.max(...fc.map((p) => p.p90));
  const bid = BIDS[mk.id]?.[0];
  const canalIdx = INDICES.filter((i) => fields.some((f) => f.id === i.fieldId) && i.index === "NDVI" && i.value !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1);
  const idxField = fields.find((f) => f.id === canalIdx?.fieldId);
  const warn = WARNINGS.find((w) => new Date(w.validTo) > DEMO_NOW && !dismissed.includes(w.id));
  const mappedIds = fields.filter((f) => f.id in FIELD_GEOMETRY).map((f) => f.id);
  const fills = Object.fromEntries(mappedIds.map((id) => {
    const f = fields.find((x) => x.id === id)!;
    return [id, { fill: STAGE_FILL[f.stage] ?? "#ccc" }];
  }));
  const kharif = SEASONS.find((s) => s.id === reportSeason) ?? SEASONS[0]!;

  const quick = [
    { href: "/app/ask", icon: MessageCircle, label: d.today.askKairos },
    { href: "/app/markets", icon: LineChart, label: d.today.checkPrice },
    { href: "/app/money/entries/new", icon: Wallet, label: d.today.addExpense },
    { href: "/app/inputs/check", icon: ShieldCheck, label: d.today.checkPurchase },
  ];

  return (
    <>
      <PageHeader intro={`${fmt(d.today.greeting, { name: lt(farm.farmerName, "en") })} · ${formatDay(DEMO_NOW, "en")} · ${lt(farm.name, "en")}`} />
      <div className="wrap grid-today">
        <div className="stack">
          {warn && (
            <div className="o1">
              <Notice
                tone="warn"
                title={lt(warn.title, "en")}
                action={
                  <TactileButton
                    variant="quiet"
                    size="sm"
                    onClick={() => {
                      set("dismissed", [...dismissed, warn.id]);
                      setDismissMsg(true);
                    }}
                  >
                    {d.today.dismiss}
                  </TactileButton>
                }
              >
                <span>{lt(warn.body, "en")} </span>
                <Link className="link" href="/app/farm/weather">{d.routes.weather.title}</Link>
              </Notice>
            </div>
          )}
          {dismissMsg && <p role="status" className="meta">{d.today.dismissed}</p>}

          {next && nextField ? (
            <Reveal className="o2">
              <section aria-labelledby="next-task" className="focal">
                <p className="focal-eyebrow">
                  <CalendarClock aria-hidden width={16} /> {d.today.nextTask} ·{" "}
                  {daysToDue === 1 ? d.today.dueTomorrow : fmt(d.today.dueOn, { date: formatDate(next.due, "en") })}
                </p>
                <h2 id="next-task" className="focal-title">{lt(next.title, "en")}</h2>
                <p className="focal-reason"><b>{d.today.reason}:</b> {lt(next.reason, "en")}</p>
                <div className="focal-meta">
                  <span className="num">{lt(nextField.name, "en")} · {formatNumber(nextField.areaAcres, "en")} {d.units.acre}</span>
                  <Evidence source={next.source} />
                </div>
                <div className="focal-actions">
                  <TactileButton variant="primary" magnetic href={`/app/farm/tasks#${next.id}`}>
                    {d.today.reviewNextTask}
                  </TactileButton>
                  <TactileButton variant="secondary" href={`/app/farm/fields/${nextField.id}`}>
                    {d.today.viewField}
                  </TactileButton>
                </div>
              </section>
            </Reveal>
          ) : (
            <div className="o2"><EmptyState title={d.today.noTasks} /></div>
          )}

          <div className="two-col o5">
            <section className="surface surface-pad" aria-labelledby="money-h">
              <SectionHead id="money-h" title={d.today.yourMoney} sub={lt(kharif.name, "en")} />
              <p className="meta" style={{ margin: 0 }}>{d.today.actualNet}</p>
              <p className="kpi num"><Money value={m.net} /></p>
              <p className="meta num">{fmt(d.today.coverage, { verified: m.verifiedShare.verified, total: m.verifiedShare.total })}</p>
              <Link className="link" href="/app/money">{d.today.viewMoney}</Link>
            </section>
            <section className="surface surface-pad" aria-labelledby="market-h">
              <SectionHead id="market-h" title={d.today.marketWatch} sub={`${lt(mk.name, "en")} · ${MARKET_DEFAULTS.variety} · ${MARKET_DEFAULTS.grade}`} />
              <p className="meta" style={{ margin: 0 }}>{d.today.lastObserved} · {last ? formatDate(last.date, "en") : "—"}</p>
              <p className="kpi num"><Money value={last?.modal} /><span className="kpi-unit"> / {d.units.quintal}</span></p>
              <dl className="mini-dl">
                <dt>{d.today.forecastRange}</dt><dd className="num"><Money value={lo} /> – <Money value={hi} /></dd>
                {bid && <><dt>{d.today.sampleBid}</dt><dd className="num"><Money value={bid.price} /> · {d.common.expires} {formatShort(bid.validTo, "en")}</dd></>}
              </dl>
              <p className="meta">{d.today.notAnOffer}</p>
              <Link className="link" href={`/app/markets/${mk.id}`}>{d.today.viewMarkets}</Link>
            </section>
          </div>

          <section aria-labelledby="up-h" className="surface surface-pad o6">
            <SectionHead id="up-h" title={d.today.upcoming} action={<Link className="link" href="/app/farm/tasks">{d.today.seeAllTasks}</Link>} />
            <ul className="task-list">
              {tasks.slice(1, 4).map((t) => {
                const f = fields.find((x) => x.id === t.fieldId)!;
                return (
                  <li key={t.id}>
                    <span className="task-date num">{formatShort(t.due, "en")}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <Link href={`/app/farm/tasks#${t.id}`} className="task-link">{lt(t.title, "en")}</Link>
                      <span className="meta"> · {lt(f.name, "en")}</span>
                    </span>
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
                <li key={q.href}>
                  <Link href={q.href} className="qa">
                    <span className="qa-ico"><q.icon aria-hidden /></span>
                    {q.label}
                  </Link>
                </li>
              ))}
            </ul>
            <Link href="/app/inputs/documents" className="link" style={{ display: "inline-flex", gap: 6, alignItems: "center", marginTop: 12 }}>
              <Camera aria-hidden width={16} />{d.today.scanReceipt}
            </Link>
          </section>

          <section className="surface surface-pad o4" aria-labelledby="fc-h">
            <SectionHead
              id="fc-h"
              title={d.today.fieldCondition}
              action={
                <TactileButton variant="secondary" size="sm" href="/app/maps?mode=field">
                  <MapIcon aria-hidden />{d.today.openMaps}
                </TactileButton>
              }
            />
            {mappedIds.length > 0 && (
              <FieldMap
                fills={fills}
                height={190}
                showLabels={false}
                fitFields={mappedIds}
                ariaLabel={`${lt(farm.name, "en")}: ${fields.length} ${d.today.fields}`}
              />
            )}
            {canalIdx && (
              <div style={{ marginTop: 12 }}>
                <p style={{ margin: 0 }}><b>{d.today.vegetationProxy}: <span className="num">{canalIdx.value?.toFixed(2)}</span></b> · {lt(idxField?.name, "en")}</p>
                <p className="meta num" style={{ margin: "2px 0 6px" }}>
                  {formatDate(canalIdx.date, "en")} · {canalIdx.sensor} · {canalIdx.resolutionM} m · {canalIdx.coveragePct}% {d.status.current.toLowerCase()}
                </p>
                <Status tone="info">{d.today.notDiagnosis}</Status>
              </div>
            )}
          </section>
          <p className="meta o7">{fmt(d.today.dataNote, { date: formatDate(DEMO_NOW, "en") })}</p>
        </aside>
      </div>
    </>
  );
}
