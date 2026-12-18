"use client";
import { useSeasons } from "@/lib/data";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { lt, type LedgerEntry } from "@/lib/demo/types";
import { formatDate, formatMoney, csvCell, DEMO_NOW } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";
import { Money, Status, EmptyState } from "@/components/ui/primitives";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

export default function LedgerPage() {
  const { d, locale } = useI18n();
  const hydrated = useHydrated();
  const all = useDemo((s) => s.ledger);
  const seasons = useSeasons().data;
  // only the selected farm's accounts
  const ledger = useMemo(() => { const ids = new Set((seasons ?? []).map((s) => s.id)); return all.filter((x) => ids.has(x.seasonId)); }, [all, seasons]);
  const reverse = useDemo((s) => s.reverseLedger);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string>("all");
  const [basis, setBasis] = useState<string>("actual");
  const [sort, setSort] = useState<"newest" | "oldest" | "largest">("newest");
  const [target, setTarget] = useState<LedgerEntry | null>(null);
  const [detail, setDetail] = useState<LedgerEntry | null>(null);
  const [msg, setMsg] = useState("");

  usePageControl("ledger", (patch) => {
    if (typeof patch.q === "string") setQ(patch.q);
    if (typeof patch.kind === "string") setKind(patch.kind);
    if (typeof patch.basis === "string") setBasis(patch.basis);
    if (patch.sort === "newest" || patch.sort === "oldest" || patch.sort === "largest") setSort(patch.sort);
  });

  const rows = useMemo(() => ledger
    .filter((x) => (kind === "all" || x.kind === kind) && (basis === "all" || x.basis === basis))
    .filter((x) => lt(x.description, locale).toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => sort === "largest" ? Math.abs(b.amount) - Math.abs(a.amount) : sort === "oldest" ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)), [ledger, kind, basis, q, sort, locale]);

  const exportCsv = () => {
    const head = ["# Illustrative demo data — KAIROS frontend prototype. Not a real ledger."];
    const cols = ["date", "type", "basis", "category", "description", "amount_inr", "proof", "status"];
    const body = rows.map((x) => [x.date, x.kind, x.basis, x.category, lt(x.description, "en"), (x.amount / 100).toFixed(2), x.proof, x.status].map((v) => csvCell(v)).join(","));
    const blob = new Blob([[...head, cols.join(","), ...body].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "kairos-demo-ledger-illustrative.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const statusTone = { posted: "ok", draft: "info", reversed: "none", reversal: "warn" } as const;

  return (
    <>
      <PageHeader actions={<>
        <TactileButton href="/app/money/entries/new" variant="primary" tactical>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Plus aria-hidden />{d.routes.entryNew.title}</span>
        </TactileButton>
        <TactileButton variant="secondary" onClick={exportCsv}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Download aria-hidden />{d.common.downloadCsv}</span>
        </TactileButton>
      </>} />
      <div className="wrap">
        <div className="toolbar" role="search">
          <label className="srch-input" style={{ flex: "1 1 240px", maxWidth: 340 }}><Search aria-hidden width={18} /><span className="sr-only">{d.money.ledger.search}</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={d.money.ledger.search} style={{ minHeight: 46 }} /></label>
          <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><span className="label">{d.money.ledger.type}</span>
            <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}><option value="all">{d.money.ledger.all}</option>{Object.entries(d.money.kinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><span className="label">{d.money.ledger.basis}</span>
            <select className="select" value={basis} onChange={(e) => setBasis(e.target.value)}><option value="all">{d.money.ledger.all}</option><option value="actual">{d.money.actual}</option><option value="planned">{d.money.planned}</option><option value="committed">{d.money.committed}</option></select></label>
          <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><span className="label">{d.money.ledger.sortBy}</span>
            <select className="select" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="newest">{d.money.ledger.newest}</option><option value="oldest">{d.money.ledger.oldest}</option><option value="largest">{d.money.ledger.largest}</option></select></label>
        </div>
        <p className="meta">{d.money.ledger.exportNote} · <span role="status">{rows.length}</span></p>
        {msg && <p role="status" className="notice notice-ok" style={{ margin: "0 0 12px" }}>{msg}</p>}
        {!hydrated ? <p className="meta">{d.common.loading}</p> : rows.length === 0 ? <EmptyState title={d.money.ledger.none} /> : (
          <Reveal>
            <div className="ct-table surface">
              <table className="table">
                <thead><tr><th scope="col">{d.money.ledger.date}</th><th scope="col">{d.money.ledger.description}</th><th scope="col">{d.money.ledger.category}</th><th scope="col" className="r">{d.money.ledger.amount}</th><th scope="col">{d.money.ledger.proofCol}</th><th scope="col">{d.money.ledger.status}</th><th scope="col"><span className="sr-only">{d.common.open}</span></th></tr></thead>
                <tbody>
                  {rows.map((x) => {
                    const canReverse = x.status === "posted" && x.basis === "actual";
                    const signed = (x.kind === "expense" || x.kind === "loan-repayment" ? -x.amount : x.amount) as typeof x.amount;
                    return (
                      <tr key={x.id}>
                        <td className="num" style={{ whiteSpace: "nowrap" }}>{formatDate(x.date, locale)}</td>
                        <td><button type="button" className="link-btn" onClick={() => setDetail(x)}>{lt(x.description, locale)}</button><span className="meta" style={{ display: "block" }}>{d.money.kinds[x.kind]} · {d.money[x.basis]}</span></td>
                        <td>{d.money.categories[x.category as keyof typeof d.money.categories] ?? x.category}</td>
                        <td className="r num"><Money value={signed} signed /></td>
                        <td><Status tone={x.proof === "verified-receipt" ? "ok" : x.proof === "reported" ? "warn" : "none"}>{d.money.proof[x.proof]}</Status></td>
                        <td><Status tone={statusTone[x.status]}>{d.status[x.status]}</Status></td>
                        <td>{canReverse ? <TactileButton variant="quiet" size="sm" onClick={() => setTarget(x)}>{d.money.ledger.reverse}</TactileButton> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Reveal>
        )}
      </div>
      <Dialog open={!!target} onOpenChange={(o) => !o && setTarget(null)} size="sm" title={d.money.ledger.reverseTitle}
        description={target ? `${lt(target.description, locale)} · ${formatDate(target.date, locale)}` : ""}
        footer={<><TactileButton variant="secondary" onClick={() => setTarget(null)}>{d.common.cancel}</TactileButton>
          <TactileButton variant="danger" tactical onClick={() => {
            if (!target) return;
            const r = reverse(target.id, DEMO_NOW.toISOString().slice(0, 10));
            setMsg(r.ok ? d.money.ledger.reversed : d.money.ledger.cannotReverse); setTarget(null);
          }}>{d.money.ledger.reverseConfirm}</TactileButton></>}>
        {target && <p style={{ margin: 0 }}>{fmt(d.money.ledger.reverseBody, { amount: formatMoney(-target.amount as typeof target.amount, locale) })}</p>}
      </Dialog>
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)} variant="sheet" title={d.money.ledger.details} description={detail ? lt(detail.description, locale) : ""}>
        {detail && <dl className="kv">
          <dt>{d.money.ledger.date}</dt><dd>{formatDate(detail.date, locale)}</dd>
          <dt>{d.money.ledger.type}</dt><dd>{d.money.kinds[detail.kind]} · {d.money[detail.basis]}</dd>
          <dt>{d.money.ledger.amount}</dt><dd><Money value={detail.amount} exact /></dd>
          {detail.qty !== undefined && <><dt>{d.money.entry.qty}</dt><dd>{detail.qty} {detail.unit}</dd></>}
          {detail.counterparty && <><dt>{d.common.source}</dt><dd>{lt(detail.counterparty, locale)}</dd></>}
          <dt>{d.money.ledger.proofCol}</dt><dd>{d.money.proof[detail.proof]}</dd>
          <dt>{d.money.ledger.status}</dt><dd>{d.status[detail.status]}{detail.reversalOf ? ` · ${detail.reversalOf}` : ""}{detail.reversedBy ? ` → ${detail.reversedBy}` : ""}</dd>
          <dt>ID</dt><dd className="num">{detail.id}</dd>
        </dl>}
        {detail?.proof === "verified-receipt" && <Link className="link" href="/app/inputs/documents">{d.money.ledger.viewReceipt}</Link>}
      </Dialog>
    </>
  );
}
