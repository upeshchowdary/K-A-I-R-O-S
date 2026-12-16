"use client";
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate, type Paise } from "@/lib/format";
import { useCatalog } from "@/lib/data";
import { Money, Notice, SectionHead, Status } from "@/components/ui/primitives";
import { ChartTable, TimeSeriesChart } from "@/components/data/charts";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

export default function CashflowPage() {
  const { d, locale } = useI18n();
  const ledger = useDemo((s) => s.ledger);
  const { CASH_OPENING: OPENING, CASH_SCENARIOS } = useCatalog();
  const [delayed, setDelayed] = useState(false);
  const [showAssume, setShowAssume] = useState(false);
  usePageControl("cashflow", (patch) => {
    if (patch.scenario === "delayed") setDelayed(true);
    if (patch.scenario === "planned") setDelayed(false);
    if (typeof patch.showAssumptions === "boolean") setShowAssume(patch.showAssumptions);
  });
  const future = ledger
    .filter((x) => x.date > OPENING.date && (x.basis === "planned" || x.basis === "committed") && x.kind !== "subsidy")
    .map((x) => ({ ...x, date: (delayed ? CASH_SCENARIOS[1]!.moves[x.id] : undefined) ?? x.date }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const rows: { x: (typeof future)[number]; flow: Paise; bal: Paise }[] = [];
  for (const x of future) {
    const sign = x.kind === "sale" || x.kind === "loan-receipt" ? 1 : -1;
    const prev = rows.length ? rows[rows.length - 1]!.bal : OPENING.amount;
    rows.push({ x, flow: (sign * x.amount) as Paise, bal: (prev + sign * x.amount) as Paise });
  }
  const breach = rows.find((r) => r.bal < 0);
  const obs = [{ date: OPENING.date, mid: OPENING.amount, min: OPENING.amount, max: OPENING.amount, status: "reported" as const }, ...rows.map((r) => ({ date: r.x.date, mid: r.bal, min: r.bal, max: r.bal, status: "reported" as const }))];

  return (
    <>
      <PageHeader actions={<TactileButton variant="primary" href="/app/farm/scenarios">{d.farm.season.comparePlans}</TactileButton>} />
      <div className="wrap stack">
        <div className="toolbar" role="group" aria-label={d.money.cash.period}>
          <button type="button" className="chip" aria-pressed={!delayed} onClick={() => setDelayed(false)}>{d.money.planned}</button>
          <button type="button" className="chip" aria-pressed={delayed} onClick={() => setDelayed(true)}>{d.money.cash.delayedSale}</button>
          <button type="button" className="btn btn-quiet btn-sm" aria-expanded={showAssume} onClick={() => setShowAssume((s) => !s)}>{d.money.cash.viewAssumptions}</button>
        </div>
        {showAssume && <Notice tone="info" title={d.money.cash.viewAssumptions}>{delayed ? d.money.cash.assumptionsDelayed : d.money.cash.assumptions}</Notice>}
        {breach ? <Notice tone="bad" title={d.money.cash.breach} action={<TactileButton variant="secondary" size="sm" href="/app/markets/harvest">{d.routes.harvest.title}</TactileButton>}>{fmt(d.money.cash.breachBody, { date: formatDate(breach.x.date, locale) })}</Notice>
          : <Notice tone="ok" title={d.money.cash.noBreach} />}
        <Reveal>
          <section className="surface surface-pad">
            <SectionHead title={d.money.cash.balance} sub={`${d.money.cash.opening}: ${formatDate(OPENING.date, locale)}`} />
            <ChartTable title={d.money.cash.balance} summary={rows.map((r) => `${r.x.date} ${r.bal / 100}`).join(", ")}
              chart={<TimeSeriesChart obs={obs} unit="₹" showRange={false} height={240} />}
              table={<table className="table"><thead><tr><th scope="col">{d.money.ledger.date}</th><th scope="col">{d.money.ledger.description}</th><th scope="col">{d.money.ledger.basis}</th><th scope="col" className="r">{d.money.cash.inflow} / {d.money.cash.outflow}</th><th scope="col" className="r">{d.money.cash.balance}</th></tr></thead>
                <tbody><tr><td className="num">{formatDate(OPENING.date, locale)}</td><td>{d.money.cash.opening}</td><td>{d.money.actual}</td><td className="r num">—</td><td className="r num"><Money value={OPENING.amount} /></td></tr>
                  {rows.map((r) => <tr key={r.x.id}><td className="num">{formatDate(r.x.date, locale)}</td><td>{lt(r.x.description, locale)}</td><td><Status tone={r.x.basis === "committed" ? "warn" : "info"}>{d.money[r.x.basis]}</Status></td><td className="r num"><Money value={r.flow} signed /></td><td className="r num" style={{ color: r.bal < 0 ? "var(--danger-ink)" : undefined, fontWeight: 700 }}><Money value={r.bal} /></td></tr>)}</tbody></table>} />
            <p className="meta">{d.money.cash.financingNote}</p>
          </section>
        </Reveal>
      </div>
    </>
  );
}
