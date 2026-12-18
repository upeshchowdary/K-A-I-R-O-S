"use client";
import { useCatalog, useReportingSeason } from "@/lib/data";
import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Camera, Hourglass, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import type { Paise } from "@/lib/format";
import { Money, SectionHead, Status, Notice } from "@/components/ui/primitives";
import { ChartTable, Waterfall } from "@/components/data/charts";
import { RiverChart, BANKS } from "@/components/data/RiverChart";
import { TrendSpark } from "@/components/data/TrendSpark";
import { VerifiedMeter, useReveal } from "@/components/features/TodayParts";
import { formatDate } from "@/lib/format";
import { RollMoney } from "@/components/ws/Roll";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";
import { PillGroup } from "@/components/ui/PillGroup";

export default function MoneyPage() {
  const { margin, marginPath, COST_CATEGORIES, SEASONS } = useCatalog();
  const { d, locale } = useI18n();
  const ledger = useDemo((s) => s.ledger);
  const reportSeason = useReportingSeason();
  const farmId = useDemo((s) => s.farmId);
  const seasons = SEASONS.filter((s) => s.farmId === farmId);
  // derived, not stored: the selected farm can change after the first render
  const [picked, setPicked] = useState<string | null>(null);
  const seasonId = picked && seasons.some((s) => s.id === picked) ? picked : reportSeason;
  const [basis, setBasis] = useState<"actual" | "planned" | "committed">("actual");
  /** the point being read on the season's margin trend (null: the latest figure) */
  const [at, setAt] = useState<number | null>(null);
  const flowRef = useReveal<HTMLDivElement>();

  usePageControl("money", (patch) => {
    if (typeof patch.seasonId === "string" && seasons.some((s) => s.id === patch.seasonId)) setPicked(patch.seasonId);
    if (patch.basis === "actual" || patch.basis === "planned" || patch.basis === "committed") setBasis(patch.basis);
  });
  const m = margin(ledger, seasonId, basis);
  const a = margin(ledger, seasonId, "actual");
  const fin = ledger.filter((x) => x.seasonId === seasonId && (x.kind === "loan-receipt" || x.kind === "loan-repayment" || x.kind === "subsidy"));
  const steps = [
    { label: d.money.revenue, value: m.revenue, kind: "start" as const },
    ...COST_CATEGORIES.filter((c) => m.costs[c] !== 0).map((c) => ({ label: d.money.categories[c], value: m.costs[c], kind: "sub" as const })),
    { label: d.money.netMargin, value: m.net, kind: "total" as const },
  ];
  const costSteps = steps.filter((s) => s.kind === "sub");
  const basisLabel = d.money[basis];
  const pathObs = marginPath(ledger, seasonId, "actual");
  const point = at !== null ? pathObs[at] : undefined;
  const shown = point ? point.net : a.net;
  const seasonName = lt(seasons.find((s) => s.id === seasonId)?.name, locale);
  const actualCosts = COST_CATEGORIES.filter((c) => a.costs[c] !== 0).map((c, i) => ({ c, v: a.costs[c], color: BANKS[i % BANKS.length]! }));
  // one bar for the season: the costs leave in the river's colours, what is kept runs on in green
  const whole = Math.max(a.revenue, a.totalCost) || 1;
  const finIcon = { "loan-receipt": ArrowDownLeft, "loan-repayment": ArrowUpRight, subsidy: Hourglass } as const;

  return (
    <>
      <PageHeader actions={<>
        <TactileButton href="/app/money/entries/new" variant="primary" tactical>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Plus aria-hidden />{d.money.addExpense}</span>
        </TactileButton>
        <TactileButton href="/app/money/entries/new?kind=sale" variant="secondary">{d.money.addSale}</TactileButton>
      </>}>
        <div className="ctx-bar">
          <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><span className="label">{d.money.seasonSel}</span>
            <select className="select" style={{ width: "auto", minHeight: 40 }} value={seasonId} onChange={(e) => setPicked(e.target.value)}>
              {seasons.map((s) => <option key={s.id} value={s.id}>{lt(s.name, locale)}</option>)}
            </select></label>
          <TactileButton variant="quiet" size="sm" href="/app/inputs/documents">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Camera aria-hidden />{d.money.scanReceipt}</span>
          </TactileButton>
        </div>
      </PageHeader>
      <section className="wrap mny-state" aria-labelledby="ms-h">
        <div className="mny-card">
        <div className="mny-state-l">
          <h2 id="ms-h" className="sh-t">{d.money.actualNet}</h2>
          <p className="kpi mny-kpi" data-neg={shown < 0 || undefined} aria-live={point ? "polite" : undefined}><RollMoney value={shown} /></p>
          <p className="plot-lead td-read" data-reading={point ? "" : undefined}>{point ? fmt(d.today.netOn, { date: formatDate(point.date, "en") }) : `${d.money.actual}, ${seasonName}`}</p>
          {pathObs.length > 1 && <TrendSpark values={pathObs.map((p) => p.net)} zero height={56} active={at} onActive={setAt} label={`${fmt(d.today.marginTrend, { n: pathObs.length })} ${d.today.scrubHint}`} />}
        </div>
        <div className="mny-state-r">
          <dl className="mny-eq">
            <div data-k="in"><dt><i />{d.money.revenue}</dt><dd className="num"><RollMoney value={a.revenue} /></dd></div>
            <div data-k="out"><dt><i />{d.money.totalCosts}</dt><dd className="num">−<RollMoney value={a.totalCost} /></dd></div>
            <div data-k="net"><dt>{d.money.netMargin}</dt><dd className="num"><RollMoney value={a.net} /></dd></div>
          </dl>
          <div className="mny-split" role="img" aria-label={fmt(d.money.statementAria, { r: a.revenue / 100, c: a.totalCost / 100, n: a.net / 100 })}>
            {actualCosts.map((x) => <span key={x.c} title={`${d.money.categories[x.c]}`} style={{ width: `${(x.v / whole) * 100}%`, background: x.color }} />)}
            {a.net > 0 && <span className="mny-kept" style={{ width: `${(a.net / whole) * 100}%` }} />}
          </div>
          <div className="mny-meters">
            <div className="mny-meter" data-tone="ink">
              <VerifiedMeter verified={a.recordedCategories} total={COST_CATEGORIES.length} label={fmt(d.money.metCategories, { n: a.recordedCategories, total: COST_CATEGORIES.length })} />
              <p className="meta num">{fmt(d.money.metCategories, { n: a.recordedCategories, total: COST_CATEGORIES.length })}</p>
            </div>
            <div className="mny-meter">
              <VerifiedMeter verified={a.verifiedShare.verified} total={a.verifiedShare.total} label={fmt(d.money.metReceipts, { v: a.verifiedShare.verified, e: a.verifiedShare.total })} />
              <p className="meta num">{fmt(d.money.metReceipts, { v: a.verifiedShare.verified, e: a.verifiedShare.total })}</p>
            </div>
          </div>
        </div>
        </div>
      </section>
      <div className="plots mny-top" ref={flowRef}>
        <section className="plot mny-flow" aria-labelledby="wf-h">
          <SectionHead id="wf-h" title={`${d.money.netMargin}, ${basisLabel.toLowerCase()}`}
            action={<PillGroup value={basis} onChange={setBasis} label={d.money.basisNote} options={(["actual", "planned", "committed"] as const).map((b) => [b, d.money[b]] as const)} />} />
          {m.revenue === 0 && m.totalCost === 0 ? <Notice tone="none" title={d.common.notRecorded} /> : (
            <ChartTable title={lt(seasons.find((s) => s.id === seasonId)?.name, locale)}
              summary={steps.map((s) => `${s.label} ${s.value / 100}`).join(", ")}
              chart={m.revenue > 0 && m.net >= 0 && costSteps.every((s) => s.value > 0)
                ? <RiverChart key={`${seasonId}-${basis}`} revenue={m.revenue} costs={costSteps} net={m.net} revenueLabel={d.money.revenue} netLabel={d.money.netMargin} />
                : <Waterfall steps={steps} />}
              table={<table className="table"><thead><tr><th scope="col">{d.money.ledger.category}</th><th scope="col" className="r">{d.money.ledger.amount}</th></tr></thead>
                <tbody>{steps.map((s) => <tr key={s.label}><th scope="row">{s.label}</th><td className="r num"><Money value={(s.kind === "sub" ? -s.value : s.value) as Paise} /></td></tr>)}</tbody></table>} />
          )}
        </section>
      </div>
      <div className="wrap stack mny-rest">
        <Reveal delay={0.08}>
          <section className="surface surface-pad" aria-labelledby="fin-h">
            <SectionHead id="fin-h" title={d.money.financing} />
            <ul className="row-list">
              {fin.map((x) => (
                <li key={x.id} className="row-item fin-row">
                  {(() => { const I = finIcon[x.kind as keyof typeof finIcon] ?? ArrowDownLeft; return <I aria-hidden className="fin-ic" data-kind={x.kind} />; })()}
                  <span style={{ flex: 1 }}><b>{lt(x.description, locale)}</b><span className="meta" style={{ display: "block" }}>{d.money.kinds[x.kind]} · {d.money[x.basis]}</span></span>
                  <Money value={x.amount} />
                  {x.kind === "subsidy" && <Status tone="warn">{d.money.subsidyPending}</Status>}
                </li>
              ))}
            </ul>
          </section>
        </Reveal>

      </div>
    </>
  );
}
