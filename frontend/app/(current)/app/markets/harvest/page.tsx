"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import type { HarvestOption } from "@/lib/data";
import { useMemo, useState } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatDate, formatShort, formatNumber, divRound, parseRupees, type Paise } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";
import { Money, Notice, Status, SectionHead, Evidence, DisabledReason } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";
import { MarketReports } from "@/components/data/MarketReports";

type Over = Record<string, { transport?: Paise; lossPct?: number }>;
const LETTER = (i: number) => String.fromCharCode(65 + i);

const OPTION_ACTION_MAP: Record<string, { actionId: string; label: string }> = {
  "ho-a": { actionId: "act-expense-record", label: "Preview Guntur transport & ledger record (demo)" },
  "ho-b": { actionId: "act-harvest-transport", label: "Preview Tenali transport booking (demo)" },
  "ho-c": { actionId: "act-input-order", label: "Preview farm-gate bid action (demo)" },
  "ho-d": { actionId: "act-harvest-transport", label: "Preview storage & transport booking (demo)" },
};

export default function HarvestPage() {
  const [sample, setSample] = useState(false);
  return sample ? <SampleHarvest close={() => setSample(false)} /> : <MarketReports view="harvest" openDemo={() => setSample(true)} />;
}

function SampleHarvest({ close }: { close: () => void }) {
  const { HARVEST_OPTIONS, HARVEST_CONTEXT: HC, netProceeds, MARKETS, SRC, FIELDS } = useCatalog();
  const hcField = FIELDS.find((f) => f.id === HC.fieldId)!;
  const { d } = useI18n();
  const [over, setOver] = useState<Over>({});
  const [chosen, setChosen] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<Record<string, { transport: string; loss: string }>>({});
  const [evid, setEvid] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      HARVEST_OPTIONS.map((o, i) => {
        const ov = over[o.id] ?? {};
        const lossPct = ov.lossPct ?? o.lossPct;
        const saleableCq = Math.round((HC.expectedQ * 100 * (100 - lossPct)) / 100);
        const base: HarvestOption = { ...o, transport: ov.transport ?? o.transport, lossPct, expectedQ: saleableCq };
        const gross = divRound(saleableCq * base.pricePerQ, 100);
        const fees = o.fees === 0 ? 0 : divRound(gross, 100);
        const opt = { ...base, fees: fees as Paise };
        return { o: opt, letter: LETTER(i), ...netProceeds(opt) };
      }),
    [over, HARVEST_OPTIONS, HC, netProceeds],
  );
  const feasible = rows.filter((r) => r.o.feasible);
  const best = feasible.reduce((a, b) => (b.net > a.net ? b : a), feasible[0]!);
  const topGross = rows.reduce((a, b) => (b.gross > a.gross ? b : a), rows[0]!);
  const topGrossFeasible = feasible.reduce((a, b) => (b.gross > a.gross ? b : a), feasible[0]!);
  const sel = rows.find((r) => r.o.id === chosen);
  const selAction = sel ? (OPTION_ACTION_MAP[sel.o.id] ?? { actionId: "act-harvest-transport", label: d.markets.harvest.preview }) : null;

  const openEdit = () => {
    setDraft(Object.fromEntries(rows.map((r) => [r.o.id, { transport: String(r.o.transport / 100), loss: String(r.o.lossPct) }])));
    setEdit(true);
  };
  const apply = () => {
    const next: Over = {};
    for (const [id, v] of Object.entries(draft)) {
      const t = parseRupees(v.transport);
      const l = Number(v.loss);
      next[id] = { transport: t ?? undefined, lossPct: Number.isFinite(l) && l >= 0 && l <= 30 ? l : undefined };
    }
    setOver(next);
    setEdit(false);
  };

  usePageControl("harvest", (patch) => {
    if (typeof patch.chosenOptionId === "string" && HARVEST_OPTIONS.some((o) => o.id === patch.chosenOptionId)) {
      setChosen(patch.chosenOptionId);
    }
    if (patch.openEdit === true) openEdit();
    if (patch.resetAssumptions === true) setOver({});
  });

  return (
    <>
      <PageHeader
        title="Sample harvest scenarios"
        intro="Illustrative farm, dates, costs and buyer offers."
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={close}>Compare reported prices</button>
            <TactileButton variant="primary" onClick={() => setChosen(best.o.id)}>
              {d.markets.compareOptions}
            </TactileButton>
            <TactileButton variant="secondary" onClick={openEdit}>
              <SlidersHorizontal aria-hidden />{d.markets.harvest.editAssumptions}
            </TactileButton>
          </>
        }
      />
      <div className="wrap stack">
        <section className="surface surface-pad">
          <dl className="kv">
            <dt>{d.markets.harvest.field}</dt>
            <dd>
              <Link className="link" href={`/app/farm/fields/${hcField.id}`}>{lt(hcField.name, "en")}</Link> ·{" "}
              <span className="num">{formatNumber(hcField.areaAcres, "en")} {d.units.acre}</span> · {HC.variety}
            </dd>
            <dt>{d.markets.harvest.expected}</dt>
            <dd className="num">{fmt(d.markets.harvest.expectedRange, { q: HC.expectedQ, lo: HC.expectedRangeQ[0], hi: HC.expectedRangeQ[1], m: HC.moisturePct })}</dd>
            <dt>{d.markets.harvest.window}</dt>
            <dd>{formatDate(HC.window[0], "en")} – {formatDate(HC.window[1], "en")}</dd>
            <dt>{d.markets.harvest.cashDeadline}</dt>
            <dd>{formatDate(HC.cashDeadline, "en")} · <Link className="link" href="/app/money/cashflow">{d.money.cashflow}</Link></dd>
          </dl>
        </section>
        {topGrossFeasible.o.id !== best.o.id && (
          <Notice tone="info" title={fmt(d.markets.harvest.lesson, { a: topGrossFeasible.letter, b: best.letter })} />
        )}
        <section className="surface" style={{ overflowX: "auto" }}>
          <table className="table harvest-table">
            <thead>
              <tr>
                <th scope="col">{d.markets.harvest.option}</th>
                <th scope="col">{d.markets.harvest.harvestDate} → {d.markets.harvest.saleDate}</th>
                <th scope="col" className="r">{d.markets.harvest.saleable}</th>
                <th scope="col" className="r">{d.markets.harvest.price}</th>
                <th scope="col" className="r">{d.markets.harvest.gross}</th>
                <th scope="col" className="r">{d.markets.harvest.costs}</th>
                <th scope="col" className="r">{d.markets.harvest.net}</th>
                <th scope="col"><span className="sr-only">{d.common.open}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const mk = MARKETS.find((m) => m.id === r.o.marketId);
                return (
                  <tr key={r.o.id} data-chosen={chosen === r.o.id || undefined} data-blocked={!r.o.feasible || undefined}>
                    <th scope="row" style={{ minWidth: 220 }}>
                      <span className="opt-letter">{r.letter}</span> {lt(r.o.label, "en")}
                      <span className="meta" style={{ display: "block", fontWeight: 400 }}>{mk ? lt(mk.name, "en") : lt(r.o.via, "en")}</span>
                      <span style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                        {r.o.id === best.o.id && <Status tone="ok">{d.markets.harvest.best}</Status>}
                        {r.o.id === topGross.o.id && <Status tone="info">{d.markets.harvest.highestGross}</Status>}
                        {!r.o.feasible && <Status tone="bad">{d.markets.harvest.blocked}</Status>}
                      </span>
                      {!r.o.feasible && r.o.blockedReason && (
                        <span className="meta" style={{ display: "block", fontWeight: 400, color: "var(--danger-ink)" }}>
                          {lt(r.o.blockedReason, "en")}
                        </span>
                      )}
                    </th>
                    <td className="num">{formatShort(r.o.harvestDate, "en")} → {formatShort(r.o.saleDate, "en")}</td>
                    <td className="r num">
                      {formatNumber(r.o.expectedQ / 100, "en", 2)} q
                      <span className="meta" style={{ display: "block" }}>{d.markets.harvest.loss} {formatNumber(r.o.lossPct, "en", 1)}%</span>
                    </td>
                    <td className="r num">
                      <Money value={r.o.pricePerQ} />
                      <span className="meta" style={{ display: "block" }}>{d.markets.harvest.basis[r.o.priceBasis]}</span>
                    </td>
                    <td className="r num"><Money value={r.gross} /></td>
                    <td className="r num"><Money value={-r.costs as Paise} /></td>
                    <td className="r num" style={{ fontWeight: 800, fontSize: 16.5 }}><Money value={r.net} /></td>
                    <td>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <TactileButton variant="quiet" size="sm" onClick={() => setEvid(r.o.id)}>
                          {d.markets.harvest.viewEvidence}
                        </TactileButton>
                        <TactileButton
                          variant={chosen === r.o.id ? "primary" : "secondary"}
                          size="sm"
                          disabled={!r.o.feasible}
                          onClick={() => setChosen(r.o.id)}
                        >
                          {d.common.open} {r.letter}
                        </TactileButton>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section className="surface surface-pad" aria-live="polite">
          <SectionHead title={sel ? `${sel.letter} · ${lt(sel.o.label, "en")}` : d.markets.compareOptions} />
          {sel && selAction ? (
            <>
              <p style={{ margin: "0 0 12px" }}>{lt(sel.o.risk, "en")}</p>
              <div className="form-actions">
                <TactileButton variant="primary" tactical href={`/app/actions/${selAction.actionId}`}>
                  {selAction.label}
                </TactileButton>
                <TactileButton variant="quiet" onClick={() => { setOver({}); setChosen(null); }}>
                  <RotateCcw aria-hidden />{d.markets.harvest.reset}
                </TactileButton>
              </div>
              <p className="meta">{d.common.noRealTransactions}</p>
            </>
          ) : (
            <>
              <TactileButton variant="primary" disabled ariaDescribedBy="prev-r">
                {d.markets.harvest.preview}
              </TactileButton>
              <DisabledReason id="prev-r">{d.markets.harvest.previewBlocked}</DisabledReason>
            </>
          )}
        </section>
      </div>

      <Dialog
        open={edit}
        onOpenChange={setEdit}
        variant="sheet"
        size="lg"
        title={d.markets.harvest.assumptionsTitle}
        description={d.markets.harvest.assumeNote}
        footer={
          <>
            <TactileButton variant="secondary" onClick={() => setEdit(false)}>{d.common.cancel}</TactileButton>
            <TactileButton variant="quiet" onClick={() => { setOver({}); setEdit(false); }}>{d.markets.harvest.reset}</TactileButton>
            <TactileButton variant="primary" tactical onClick={apply}>{d.markets.harvest.saveAssumptions}</TactileButton>
          </>
        }
      >
        <div className="stack">
          {rows.map((r) => (
            <fieldset key={r.o.id} className="onb-fs surface surface-pad">
              <legend className="label">{r.letter} · {lt(r.o.label, "en")}</legend>
              <div className="form-grid">
                <label className="fld">
                  <span className="label">{d.markets.harvest.transport} (₹)</span>
                  <input
                    className="input num"
                    inputMode="decimal"
                    value={draft[r.o.id]?.transport ?? ""}
                    onChange={(e) => setDraft({ ...draft, [r.o.id]: { ...draft[r.o.id]!, transport: e.target.value } })}
                  />
                </label>
                <label className="fld">
                  <span className="label">{d.markets.harvest.lossPct} (0–30)</span>
                  <input
                    className="input num"
                    inputMode="decimal"
                    value={draft[r.o.id]?.loss ?? ""}
                    onChange={(e) => setDraft({ ...draft, [r.o.id]: { ...draft[r.o.id]!, loss: e.target.value } })}
                  />
                </label>
              </div>
            </fieldset>
          ))}
        </div>
      </Dialog>
      <Dialog open={!!evid} onOpenChange={(o) => !o && setEvid(null)} variant="sheet" title={d.markets.harvest.viewEvidence}>
        {(() => {
          const r = rows.find((x) => x.o.id === evid);
          if (!r) return null;
          return (
            <div className="stack">
              <dl className="kv">
                <dt>{d.markets.harvest.price}</dt><dd className="num"><Money value={r.o.pricePerQ} /> · {d.markets.harvest.basis[r.o.priceBasis]}</dd>
                <dt>{d.markets.harvest.transport}</dt><dd className="num"><Money value={r.o.transport} /></dd>
                <dt>{d.markets.harvest.fees}</dt><dd className="num"><Money value={r.o.fees} /></dd>
                <dt>{d.markets.harvest.drying}</dt><dd className="num"><Money value={r.o.drying} /></dd>
                <dt>{d.markets.harvest.storage}</dt><dd className="num"><Money value={r.o.storage} /></dd>
                <dt>{d.markets.harvest.deduction}</dt><dd className="num"><Money value={r.o.gradeAdj} /></dd>
              </dl>
              <p className="meta">{lt(r.o.risk, "en")}</p>
              {r.o.marketId && <Link className="link" href={`/app/markets/${r.o.marketId}`}>{d.markets.selectMarket}</Link>}
              <Evidence source={SRC.forecast} />
            </div>
          );
        })()}
      </Dialog>
    </>
  );
}
