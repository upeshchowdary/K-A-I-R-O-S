"use client";
import Link from "next/link";
import { useState } from "react";
import { Copy, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { formatDate, DEMO_NOW } from "@/lib/format";
import { Money, Status, EmptyState } from "@/components/ui/primitives";

export default function ScenariosPage() {
  const { SCENARIOS, FIELDS } = useCatalog();
  const { d, locale } = useI18n();
  const [filter, setFilter] = useState<"all" | "current" | "expired">("all");
  const [msg, setMsg] = useState("");
  const expired = (e: string) => new Date(e) < DEMO_NOW;
  const rows = SCENARIOS.filter((s) => filter === "all" || (filter === "expired") === expired(s.expires));
  return (
    <>
      <PageHeader actions={<Link className="btn btn-primary" href="/app/farm/scenarios/new"><Plus aria-hidden />{d.scen.compare}</Link>} />
      <div className="wrap stack">
        <div className="toolbar" role="group" aria-label={d.common.filters}>
          {(["all", "current", "expired"] as const).map((f) => <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>{d.scen[f === "all" ? "filterAll" : f === "current" ? "filterCurrent" : "filterExpired"]}</button>)}
        </div>
        {msg && <p role="status" className="notice notice-ok" style={{ margin: 0 }}>{msg}</p>}
        {rows.length === 0 ? <EmptyState title={d.know.none.split(".")[0]!} action={<Link className="btn btn-primary" href="/app/farm/scenarios/new">{d.scen.newComparison}</Link>} /> : (
          <div className="grid-2">
            {rows.map((s) => {
              const base = s.options.find((o) => o.kind === "baseline")!;
              const alts = s.options.filter((o) => o.kind === "alternative");
              const bestFeasible = alts.filter((o) => o.feasible).sort((a, b) => b.margin.p50 - a.margin.p50)[0];
              return (
                <article key={s.id} className="surface surface-pad stack scen-card">
                  <div>
                    <h2 className="sh-t"><Link className="task-link" href={`/app/farm/scenarios/${s.id}`}>{lt(s.title, locale)}</Link></h2>
                    <p className="meta" style={{ margin: "4px 0 0" }}>{s.fieldIds.map((id) => lt(FIELDS.find((f) => f.id === id)?.name, locale)).join(", ")} · {d.scen.created} {formatDate(s.created, locale)}</p>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {expired(s.expires) ? <Status tone="warn">{d.scen.expired}</Status> : <Status tone="ok">{d.scen.expires} {formatDate(s.expires, locale)}</Status>}
                    {s.options.some((o) => o.support === "assumed-yield") && <Status tone="warn">{d.scen.assumedYield}</Status>}
                    {alts.some((o) => !o.feasible) && <Status tone="bad">{alts.filter((o) => !o.feasible).length} {d.scen.blocked.toLowerCase()}</Status>}
                  </div>
                  <dl className="mini-dl">
                    <dt>{d.scen.baseline} · {d.scen.middle}</dt><dd><Money value={base.margin.p50} /></dd>
                    {bestFeasible && <><dt>{lt(bestFeasible.label, locale)}</dt><dd><Money value={bestFeasible.margin.p50} /></dd></>}
                  </dl>
                  <div className="form-actions">
                    <Link className="btn btn-secondary btn-sm" href={`/app/farm/scenarios/${s.id}`}>{d.scen.open}</Link>
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => setMsg(d.scen.duplicated)}><Copy aria-hidden />{d.scen.duplicate}</button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
