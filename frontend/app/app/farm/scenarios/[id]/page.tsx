"use client";
import { notFound, useParams } from "next/navigation";
import { useState } from "react";
import { Download, SlidersHorizontal } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useAllFields, useCatalog, useScenariosList, type Scenario } from "@/lib/data";
import { useHydrated } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { csvCell, formatDate, formatMoney, formatNumber, DEMO_NOW, type Paise } from "@/lib/format";
import type { CSSProperties, ReactNode } from "react";
import { ChartTable, IntervalChart } from "@/components/data/charts";
import { Money, Notice, Status, SectionHead, Evidence, DisabledReason } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/Dialog";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

export default function ScenarioDetail() {
  const scenarios = useScenariosList().data ?? [];
  const hydrated = useHydrated();
  const { id } = useParams<{ id: string }>();
  const scenario = scenarios.find((s) => s.id === id);
  if (!scenario && !hydrated) {
    return (
      <>
        <PageHeader title="Plan comparison" />
        <div className="wrap"><p className="meta">Loading comparison…</p></div>
      </>
    );
  }
  if (!scenario) notFound();
  return <View scenario={scenario} />;
}

function View({ scenario: s }: { scenario: Scenario }) {
  const { SRC } = useCatalog();
  const allFields = useAllFields().data ?? [];
  const { d } = useI18n();
  const [chosen, setChosen] = useState<string | null>(null);
  const [assume, setAssume] = useState(false);
  const [msg, setMsg] = useState("");
  usePageControl("scenario_detail", (patch) => {
    if (typeof patch.chosenOptionId === "string" && s.options.some((o) => o.id === patch.chosenOptionId && o.feasible)) {
      setChosen(patch.chosenOptionId);
    }
    if (typeof patch.openAssumptions === "boolean") setAssume(patch.openAssumptions);
  });
  const base = s.options.find((o) => o.kind === "baseline")!;
  const expired = new Date(s.expires) < DEMO_NOW;
  const sel = s.options.find((o) => o.id === chosen);
  const canAct = !!sel && sel.feasible && sel.kind === "alternative" && !expired;
  const noFeasible = !s.options.some((o) => o.kind === "alternative" && o.feasible);

  const exportCsv = () => {
    const lines = [
      "# Illustrative demo data — KAIROS plan comparison",
      "option,p10_inr,p50_inr,p90_inr,cash_inr,water_mm,labour_days,feasible",
      ...s.options.map((o) =>
        [lt(o.label, "en"), o.margin.p10 / 100, o.margin.p50 / 100, o.margin.p90 / 100, o.cashNeed / 100, o.waterMm, o.labourDays, o.feasible ? "yes" : "no"]
          .map((v) => csvCell(v))
          .join(","),
      ),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "kairos-demo-plan-comparison-illustrative.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg(d.scen.exported);
  };

  /** Need against the limit: the bar runs to 140 % of the limit, the tick marks the limit, over-limit turns kumkum and says so. */
  const meter = (label: string, v: number, lim: number, val: ReactNode, limText: string) => {
    const over = v > lim;
    return (
      <div className="sm-row" data-over={over || undefined}>
        <span className="sm-k">{label}</span>
        <span className="sm-v num">{val}</span>
        <span className="sm-bar" aria-hidden style={{ "--w": `${(Math.min(v / lim, 1.4) / 1.4) * 100}%` } as CSSProperties}><i /></span>
        <span className="sm-lim num">{over ? <em>{d.scen.overLimit} · </em> : null}{fmt(d.scen.ofLimit, { limit: limText })}</span>
      </div>
    );
  };

  return (
    <>
      <PageHeader
        title={lt(s.title, "en")}
        intro={`${s.fieldIds.map((f) => lt(allFields.find((x) => x.id === f)?.name, "en") || f).join(", ")} · ${d.scen.created} ${formatDate(s.created, "en")} · ${d.scen.expires} ${formatDate(s.expires, "en")}`}
        actions={
          canAct ? (
            <TactileButton variant="primary" href="/app/actions">
              {d.scen.createAction}
            </TactileButton>
          ) : (
            <TactileButton variant="primary" disabled ariaDescribedBy="act-r">
              {d.scen.createAction}
            </TactileButton>
          )
        }
      />
      <div className="wrap stack">
        {!canAct && <DisabledReason id="act-r">{expired ? d.scen.expired : d.scen.actionBlocked}</DisabledReason>}
        {msg && <p role="status" className="meta">{msg}</p>}
        {noFeasible && <Notice tone="warn" title={d.scen.noFeasible} />}
        <section className="surface surface-pad">
          <SectionHead
            title={d.scen.margin}
            sub={d.scen.rangeNote}
            action={
              <div className="form-actions">
                <TactileButton variant="quiet" size="sm" onClick={() => setAssume(true)}>
                  <SlidersHorizontal aria-hidden />{d.scen.changeAssumptions}
                </TactileButton>
                <TactileButton variant="quiet" size="sm" onClick={exportCsv}>
                  <Download aria-hidden />{d.scen.export}
                </TactileButton>
              </div>
            }
          />
          <ChartTable
            title={d.scen.margin}
            summary={s.options.map((o) => `${lt(o.label, "en")}: ${o.margin.p10 / 100}–${o.margin.p90 / 100}, middle ${o.margin.p50 / 100}${o.feasible ? "" : ", blocked"}`).join("; ")}
            chart={
              <IntervalChart
                rows={s.options.map((o) => ({
                  label: lt(o.label, "en").replace(/[,(].*$/, "").trim(),
                  p10: o.margin.p10,
                  p50: o.margin.p50,
                  p90: o.margin.p90,
                  blocked: !o.feasible,
                  tag: o.kind === "baseline" ? d.scen.baseline : o.feasible ? d.scen.feasible : o.blockedBy === "cash" ? d.scen.byCash : d.scen.byWater,
                }))}
              />
            }
            table={
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col" />
                    <th scope="col" className="r">{d.scen.low}</th>
                    <th scope="col" className="r">{d.scen.middle}</th>
                    <th scope="col" className="r">{d.scen.high}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.options.map((o) => (
                    <tr key={o.id}>
                      <th scope="row">{lt(o.label, "en")}</th>
                      <td className="r num"><Money value={o.margin.p10} /></td>
                      <td className="r num"><Money value={o.margin.p50} /></td>
                      <td className="r num"><Money value={o.margin.p90} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          />
          <div className="legend">
            <span><i className="sw" style={{ background: "var(--paddy-wash)", boxShadow: "inset 0 0 0 1px rgba(9, 89, 47, 0.35)", borderRadius: 999 }} />{d.scen.low} – {d.scen.high}</span>
            <span><i className="sw" style={{ background: "#fff", border: "3px solid var(--paddy-deep)", borderRadius: 10, width: 12, height: 12 }} />{d.scen.middle}</span>
            <span><i className="sw" style={{ background: "var(--stone-100)", boxShadow: "inset 0 0 0 1px rgba(11, 12, 11, 0.2)", borderRadius: 999 }} />{d.scen.blocked}</span>
          </div>
        </section>

        <div className="scen-grid">
          {s.options.map((o) => (
            <article key={o.id} className="surface surface-pad scen-opt" data-blocked={!o.feasible || undefined} data-chosen={chosen === o.id || undefined}>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                <Status tone={o.kind === "baseline" ? "info" : o.feasible ? "ok" : "bad"}>
                  {o.kind === "baseline" ? d.scen.baseline : o.feasible ? d.scen.feasible : o.blockedBy === "cash" ? d.scen.byCash : d.scen.byWater}
                </Status>
                {o.support === "assumed-yield" && <Status tone="warn">{d.scen.assumedYield}</Status>}
              </div>
              <h3 className="sh-t" style={{ fontSize: 17 }}>{lt(o.label, "en")}</h3>
              <p className="kpi num" style={{ fontSize: 26 }}><Money value={o.margin.p50} /></p>
              {o.kind === "alternative" && (
                <p className="meta num" style={{ margin: "0 0 8px" }}>
                  <Money value={(o.margin.p50 - base.margin.p50) as Paise} signed /> {d.scen.vsBaseline}
                </p>
              )}
              <div className="sm">
                {meter(d.scen.cash, o.cashNeed, s.limits.cash, <Money value={o.cashNeed} />, formatMoney(s.limits.cash, "en"))}
                {meter(d.scen.water, o.waterMm, s.limits.waterMm, `${formatNumber(o.waterMm, "en")} ${d.units.mm}`, `${formatNumber(s.limits.waterMm, "en")} ${d.units.mm}`)}
                {meter(d.scen.labour, o.labourDays, s.limits.labourDays, `${o.labourDays} ${d.units.days}`, `${s.limits.labourDays} ${d.units.days}`)}
              </div>
              {o.blockedNote && <p className="meta" style={{ color: "var(--danger-ink)" }}>{lt(o.blockedNote, "en")}</p>}
              <p className="meta">{lt(o.note, "en")}</p>
              {o.kind === "alternative" && (
                <TactileButton
                  className="scen-pick"
                  variant={chosen === o.id ? "primary" : "secondary"}
                  size="sm"
                  disabled={!o.feasible}
                  onClick={() => setChosen(o.id)}
                >
                  {chosen === o.id ? d.inputs.quotes.selected : d.inputs.quotes.selectOffer}
                </TactileButton>
              )}
            </article>
          ))}
        </div>

        <div className="grid-2">
          <section className="surface surface-pad">
            <SectionHead title={d.scen.limits} />
            <dl className="kv">
              <dt>{d.scen.limitCash}</dt><dd className="num"><Money value={s.limits.cash} /></dd>
              <dt>{d.scen.limitWater}</dt><dd className="num">{formatNumber(s.limits.waterMm, "en")} {d.units.mm}</dd>
              <dt>{d.scen.limitLabour}</dt><dd className="num">{s.limits.labourDays} {d.units.days}</dd>
            </dl>
          </section>
          <section className="surface surface-pad">
            <SectionHead title={d.scen.assumptions} />
            <ul className="bullets">{s.assumptions.map((a, i) => <li key={i}>{lt(a, "en")}</li>)}</ul>
            <h3 className="label">{d.scen.missing}</h3>
            <ul className="bullets">{s.missing.map((a, i) => <li key={i}>{lt(a, "en")}</li>)}</ul>
            <Evidence source={SRC.calendar} label={d.scen.viewEvidence} />
          </section>
        </div>
      </div>
      <Dialog
        open={assume}
        onOpenChange={setAssume}
        variant="sheet"
        title={d.scen.changeAssumptions}
        description={d.scen.runNote}
        footer={
          <>
            <TactileButton variant="secondary" onClick={() => setAssume(false)}>{d.common.cancel}</TactileButton>
            <TactileButton variant="primary" href="/app/farm/scenarios/new">{d.scen.newComparison}</TactileButton>
          </>
        }
      >
        <ul className="bullets">{s.assumptions.map((a, i) => <li key={i}>{lt(a, "en")}</li>)}</ul>
      </Dialog>
    </>
  );
}
