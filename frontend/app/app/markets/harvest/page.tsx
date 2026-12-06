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

type Over = Record<string, { transport?: Paise; lossPct?: number }>;
const LETTER = (i: number) => String.fromCharCode(65 + i);

export default function HarvestPage() {
  const { HARVEST_OPTIONS, HARVEST_CONTEXT: HC, netProceeds, MARKETS, SRC, FIELDS } = useCatalog();
  const hcField = FIELDS.find((f) => f.id === HC.fieldId)!;
  const { d, locale } = useI18n();
  const [over, setOver] = useState<Over>({});
  const [chosen, setChosen] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<Record<string, { transport: string; loss: string }>>({});
  const [evid, setEvid] = useState<string | null>(null);

  const rows = useMemo(() => HARVEST_OPTIONS.map((o, i) => {
    const ov = over[o.id] ?? {};
    const lossPct = ov.lossPct ?? o.lossPct;
    const saleableCq = Math.round(HC.expectedQ * 100 * (100 - lossPct) / 100);
    const base: HarvestOption = { ...o, transport: ov.transport ?? o.transport, lossPct, expectedQ: saleableCq };
    const gross = divRound(saleableCq * base.pricePerQ, 100);
    const fees = o.fees === 0 ? 0 : divRound(gross, 100);
    const opt = { ...base, fees: fees as Paise };
    return { o: opt, letter: LETTER(i), ...netProceeds(opt) };
  }), [over, HARVEST_OPTIONS, HC, netProceeds]);
  const feasible = rows.filter((r) => r.o.feasible);
  const best = feasible.reduce((a, b) => (b.net > a.net ? b : a), feasible[0]!);
  const topGross = rows.reduce((a, b) => (b.gross > a.gross ? b : a), rows[0]!);
  const topGrossFeasible = feasible.reduce((a, b) => (b.gross > a.gross ? b : a), feasible[0]!);
  const sel = rows.find((r) => r.o.id === chosen);

  const openEdit = () => { setDraft(Object.fromEntries(rows.map((r) => [r.o.id, { transport: String(r.o.transport / 100), loss: String(r.o.lossPct) }]))); setEdit(true); };
  const apply = () => {
    const next: Over = {};
    for (const [id, v] of Object.entries(draft)) {
      const t = parseRupees(v.transport); const l = Number(v.loss);
      next[id] = { transport: t ?? undefined, lossPct: Number.isFinite(l) && l >= 0 && l <= 30 ? l : undefined };
    }
    setOver(next); setEdit(false);
  };

  return (
    <>
      <PageHeader actions={<>
        <button type="button" className="btn btn-primary" onClick={() => setChosen(best.o.id)}>{d.markets.compareOptions}</button>
        <button type="button" className="btn btn-secondary" onClick={openEdit}><SlidersHorizontal aria-hidden />{d.markets.harvest.editAssumptions}</button>
      </>} />
      <div className="wrap stack">
        <section className="surface surface-pad">
          <dl className="kv">
            <dt>{d.markets.harvest.field}</dt><dd><Link className="link" href={`/app/farm/fields/${hcField.id}`}>{lt(hcField.name, locale)}</Link> · {formatNumber(hcField.areaAcres, locale)} {d.units.acre} · {HC.variety}</dd>
            <dt>{d.markets.harvest.expected}</dt><dd>{fmt(d.markets.harvest.expectedRange, { q: HC.expectedQ, lo: HC.expectedRangeQ[0], hi: HC.expectedRangeQ[1], m: HC.moisturePct })}</dd>
            <dt>{d.markets.harvest.window}</dt><dd>{formatDate(HC.window[0], locale)} – {formatDate(HC.window[1], locale)}</dd>
            <dt>{d.markets.harvest.cashDeadline}</dt><dd>{formatDate(HC.cashDeadline, locale)} · <Link className="link" href="/app/money/cashflow">{d.money.cashflow}</Link></dd>
          </dl>
        </section>
        {topGrossFeasible.o.id !== best.o.id && <Notice tone="info" title={fmt(d.markets.harvest.lesson, { a: topGrossFeasible.letter, b: best.letter })} />}
        <section className="surface" style={{ overflowX: "auto" }}>
          <table className="table harvest-table">
            <thead><tr>
              <th scope="col">{d.markets.harvest.option}</th><th scope="col">{d.markets.harvest.harvestDate} → {d.markets.harvest.saleDate}</th>
              <th scope="col" className="r">{d.markets.harvest.saleable}</th><th scope="col" className="r">{d.markets.harvest.price}</th>
              <th scope="col" className="r">{d.markets.harvest.gross}</th><th scope="col" className="r">{d.markets.harvest.costs}</th><th scope="col" className="r">{d.markets.harvest.net}</th><th scope="col"><span className="sr-only">{d.common.open}</span></th>
            </tr></thead>
            <tbody>
              {rows.map((r) => {
                const mk = MARKETS.find((m) => m.id === r.o.marketId);
                return (
                  <tr key={r.o.id} data-chosen={chosen === r.o.id || undefined} data-blocked={!r.o.feasible || undefined}>
                    <th scope="row" style={{ minWidth: 220 }}>
                      <span className="opt-letter">{r.letter}</span> {lt(r.o.label, locale)}
                      <span className="meta" style={{ display: "block", fontWeight: 400 }}>{mk ? lt(mk.name, locale) : lt(r.o.via, locale)}</span>
                      <span style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                        {r.o.id === best.o.id && <Status tone="ok">{d.markets.harvest.best}</Status>}
                        {r.o.id === topGross.o.id && <Status tone="info">{d.markets.harvest.highestGross}</Status>}
                        {!r.o.feasible && <Status tone="bad">{d.markets.harvest.blocked}</Status>}
                      </span>
                      {!r.o.feasible && r.o.blockedReason && <span className="meta" style={{ display: "block", fontWeight: 400, color: "var(--danger-ink)" }}>{lt(r.o.blockedReason, locale)}</span>}
                    </th>
                    <td className="num">{formatShort(r.o.harvestDate, locale)} → {formatShort(r.o.saleDate, locale)}</td>
                    <td className="r">{formatNumber(r.o.expectedQ / 100, locale, 2)} q<span className="meta" style={{ display: "block" }}>{d.markets.harvest.loss} {formatNumber(r.o.lossPct, locale, 1)}%</span></td>
                    <td className="r"><Money value={r.o.pricePerQ} /><span className="meta" style={{ display: "block" }}>{d.markets.harvest.basis[r.o.priceBasis]}</span></td>
                    <td className="r"><Money value={r.gross} /></td>
                    <td className="r"><Money value={-r.costs as Paise} /></td>
                    <td className="r" style={{ fontWeight: 800, fontSize: 16.5 }}><Money value={r.net} /></td>
                    <td><div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEvid(r.o.id)}>{d.markets.harvest.viewEvidence}</button>
                      <button type="button" className="btn btn-secondary btn-sm" disabled={!r.o.feasible} aria-pressed={chosen === r.o.id} onClick={() => setChosen(r.o.id)}>{d.common.open} {r.letter}</button>
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section className="surface surface-pad" aria-live="polite">
          <SectionHead title={sel ? `${sel.letter} · ${lt(sel.o.label, locale)}` : d.markets.compareOptions} />
          {sel ? (<>
            <p style={{ margin: "0 0 12px" }}>{lt(sel.o.risk, locale)}</p>
            <div className="form-actions">
              <Link className="btn btn-primary" href="/app/actions/act-harvest-transport">{d.markets.harvest.preview}</Link>
              <button type="button" className="btn btn-quiet" onClick={() => { setOver({}); setChosen(null); }}><RotateCcw aria-hidden />{d.markets.harvest.reset}</button>
            </div>
            <p className="meta">{d.common.noRealTransactions}</p>
          </>) : (<>
            <button type="button" className="btn btn-primary" aria-disabled="true" aria-describedby="prev-r">{d.markets.harvest.preview}</button>
            <DisabledReason id="prev-r">{d.markets.harvest.previewBlocked}</DisabledReason>
          </>)}
        </section>
      </div>

      <Dialog open={edit} onOpenChange={setEdit} variant="sheet" size="lg" title={d.markets.harvest.assumptionsTitle} description={d.markets.harvest.assumeNote}
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setEdit(false)}>{d.common.cancel}</button><button type="button" className="btn btn-quiet" onClick={() => { setOver({}); setEdit(false); }}>{d.markets.harvest.reset}</button><button type="button" className="btn btn-primary" onClick={apply}>{d.markets.harvest.saveAssumptions}</button></>}>
        <div className="stack">
          {rows.map((r) => (
            <fieldset key={r.o.id} className="onb-fs surface surface-pad">
              <legend className="label">{r.letter} · {lt(r.o.label, locale)}</legend>
              <div className="form-grid">
                <label className="fld"><span className="label">{d.markets.harvest.transport} (₹)</span><input className="input num" inputMode="decimal" value={draft[r.o.id]?.transport ?? ""} onChange={(e) => setDraft({ ...draft, [r.o.id]: { ...draft[r.o.id]!, transport: e.target.value } })} /></label>
                <label className="fld"><span className="label">{d.markets.harvest.lossPct} (0–30)</span><input className="input num" inputMode="decimal" value={draft[r.o.id]?.loss ?? ""} onChange={(e) => setDraft({ ...draft, [r.o.id]: { ...draft[r.o.id]!, loss: e.target.value } })} /></label>
              </div>
            </fieldset>
          ))}
        </div>
      </Dialog>
      <Dialog open={!!evid} onOpenChange={(o) => !o && setEvid(null)} variant="sheet" title={d.markets.harvest.viewEvidence}>
        {(() => { const r = rows.find((x) => x.o.id === evid); if (!r) return null; return (
          <div className="stack">
            <dl className="kv">
              <dt>{d.markets.harvest.price}</dt><dd><Money value={r.o.pricePerQ} /> · {d.markets.harvest.basis[r.o.priceBasis]}</dd>
              <dt>{d.markets.harvest.transport}</dt><dd><Money value={r.o.transport} /></dd>
              <dt>{d.markets.harvest.fees}</dt><dd><Money value={r.o.fees} /></dd>
              <dt>{d.markets.harvest.drying}</dt><dd><Money value={r.o.drying} /></dd>
              <dt>{d.markets.harvest.storage}</dt><dd><Money value={r.o.storage} /></dd>
              <dt>{d.markets.harvest.deduction}</dt><dd><Money value={r.o.gradeAdj} /></dd>
            </dl>
            <p className="meta">{lt(r.o.risk, locale)}</p>
            {r.o.marketId && <Link className="link" href={`/app/markets/${r.o.marketId}`}>{d.markets.selectMarket}</Link>}
            <Evidence source={SRC.forecast} />
          </div>); })()}
      </Dialog>
    </>
  );
}
