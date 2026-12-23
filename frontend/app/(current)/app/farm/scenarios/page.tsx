"use client";
import Link from "next/link";
import { useState } from "react";
import { Copy, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useAllFields, useScenariosList } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate, DEMO_NOW } from "@/lib/format";
import { Money, Status, EmptyState } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

function nextCopyScenarioId(): string {
  return `scn-copy-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
}

export default function ScenariosPage() {
  const scenarios = useScenariosList().data ?? [];
  const allFields = useAllFields().data ?? [];
  const addScenario = useDemo((s) => s.addScenario);
  const { d } = useI18n();
  const [filter, setFilter] = useState<"all" | "current" | "expired">("all");
  const [msg, setMsg] = useState("");

  usePageControl("scenarios", (patch) => {
    if (patch.filter === "all" || patch.filter === "current" || patch.filter === "expired") setFilter(patch.filter);
  });
  const expired = (e: string) => new Date(e) < DEMO_NOW;
  const rows = scenarios.filter((s) => filter === "all" || (filter === "expired") === expired(s.expires));

  const duplicateScenario = (sc: (typeof scenarios)[number]) => {
    const copyId = nextCopyScenarioId();
    addScenario({
      ...sc,
      id: copyId,
      title: { en: `${lt(sc.title, "en")} (Copy)` },
      created: DEMO_NOW.toISOString().slice(0, 10),
    });
    setMsg(`${d.scen.duplicated} (${lt(sc.title, "en")} (Copy))`);
  };

  return (
    <>
      <PageHeader
        actions={
          <TactileButton variant="primary" href="/app/farm/scenarios/new">
            <Plus aria-hidden />{d.scen.compare}
          </TactileButton>
        }
      />
      <div className="wrap stack">
        <div className="toolbar" role="group" aria-label={d.common.filters}>
          {(["all", "current", "expired"] as const).map((f) => (
            <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {d.scen[f === "all" ? "filterAll" : f === "current" ? "filterCurrent" : "filterExpired"]}
            </button>
          ))}
        </div>
        {msg && <p role="status" className="notice notice-ok" style={{ margin: 0 }}>{msg}</p>}
        {rows.length === 0 ? (
          <EmptyState
            title={d.know.none.split(".")[0]!}
            action={
              <TactileButton variant="primary" href="/app/farm/scenarios/new">
                {d.scen.newComparison}
              </TactileButton>
            }
          />
        ) : (
          <div className="grid-2">
            {rows.map((s) => {
              const base = s.options.find((o) => o.kind === "baseline")!;
              const alts = s.options.filter((o) => o.kind === "alternative");
              const bestFeasible = alts.filter((o) => o.feasible).sort((a, b) => b.margin.p50 - a.margin.p50)[0];
              return (
                <article key={s.id} className="surface surface-pad stack scen-card">
                  <div>
                    <h2 className="sh-t">
                      <Link className="task-link" href={`/app/farm/scenarios/${s.id}`}>{lt(s.title, "en")}</Link>
                    </h2>
                    <p className="meta" style={{ margin: "4px 0 0" }}>
                      {s.fieldIds.map((id) => lt(allFields.find((f) => f.id === id)?.name, "en") || id).join(", ")} · {d.scen.created} {formatDate(s.created, "en")}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {expired(s.expires) ? <Status tone="warn">{d.scen.expired}</Status> : <Status tone="ok">{d.scen.expires} {formatDate(s.expires, "en")}</Status>}
                    {s.options.some((o) => o.support === "assumed-yield") && <Status tone="warn">{d.scen.assumedYield}</Status>}
                    {alts.some((o) => !o.feasible) && <Status tone="bad">{alts.filter((o) => !o.feasible).length} {d.scen.blocked.toLowerCase()}</Status>}
                  </div>
                  <dl className="mini-dl">
                    <dt>{d.scen.baseline} · {d.scen.middle}</dt><dd className="num"><Money value={base.margin.p50} /></dd>
                    {bestFeasible && <><dt>{lt(bestFeasible.label, "en")}</dt><dd className="num"><Money value={bestFeasible.margin.p50} /></dd></>}
                  </dl>
                  <div className="form-actions">
                    <TactileButton variant="secondary" size="sm" href={`/app/farm/scenarios/${s.id}`}>
                      {d.scen.open}
                    </TactileButton>
                    <TactileButton variant="quiet" size="sm" onClick={() => duplicateScenario(s)}>
                      <Copy aria-hidden />{d.scen.duplicate}
                    </TactileButton>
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
