"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { useState } from "react";
import { Map as MapIcon, Plus, CloudSun } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatNumber, formatDate, formatShort, daysBetween, DEMO_NOW } from "@/lib/format";
import { FieldMap, STAGE_FILL } from "@/components/data/FieldMap";
import { SectionHead, Status, EmptyState } from "@/components/ui/primitives";
import { TactileButton, Reveal } from "@/components/ui/MotionPrimitives";
import { useFarmFields, ObservationDialog, FieldDraftDialog } from "@/components/features/farm";
import { usePageControl } from "@/lib/assistant/store";

export default function FarmPage() {
  const { SEASONS, TASKS, INDICES, FARMS, FIELD_GEOMETRY } = useCatalog();
  const { d } = useI18n();
  const fields = useFarmFields();
  const st = useDemo();
  const [sel, setSel] = useState<string | null>(null);
  const [obsOpen, setObsOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  usePageControl("farm", (patch) => {
    if (typeof patch.selectFieldId === "string") setSel(patch.selectFieldId);
    if (patch.openObs === true) setObsOpen(true);
    if (patch.openAddField === true) setAddOpen(true);
  });
  const seasons = SEASONS.filter((s) => s.farmId === st.farmId);
  const farm = FARMS.find((f) => f.id === st.farmId);
  const total = fields.reduce((a, f) => a + f.areaAcres, 0);
  const mappedFieldIds = fields.filter((f) => f.id in FIELD_GEOMETRY).map((f) => f.id);
  const fills = Object.fromEntries(mappedFieldIds.map((id) => {
    const f = fields.find((x) => x.id === id)!;
    return [id, { fill: STAGE_FILL[f.stage] ?? "#ccc" }];
  }));
  const qTone = { good: "ok", fair: "warn", poor: "bad" } as const;

  return (
    <>
      <PageHeader
        actions={
          <>
            <TactileButton variant="primary" href="/app/farm/fields">
              {d.farm.viewFields}
            </TactileButton>
            <TactileButton variant="secondary" onClick={() => setAddOpen(true)}>
              <Plus aria-hidden />{d.farm.addField}
            </TactileButton>
          </>
        }
      >
        <div className="ctx-bar">
          <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <span className="label">{d.farm.switchSeason}</span>
            <select className="select" style={{ width: "auto", minHeight: 40 }} value={st.seasonId} onChange={(e) => st.set("seasonId", e.target.value)} disabled={!seasons.length}>
              {seasons.map((s) => <option key={s.id} value={s.id}>{lt(s.name, "en")}</option>)}
            </select>
          </label>
          <TactileButton variant="quiet" size="sm" onClick={() => setObsOpen(true)}>
            {d.farm.addObservation}
          </TactileButton>
          <TactileButton variant="quiet" size="sm" href="/app/farm/weather">
            <CloudSun aria-hidden />{d.farm.weatherSoil}
          </TactileButton>
          <TactileButton variant="quiet" size="sm" href="/app/maps">
            <MapIcon aria-hidden />{d.farm.openMaps}
          </TactileButton>
        </div>
      </PageHeader>
      <div className="wrap">
        {fields.length === 0 ? (
          <EmptyState
            title={d.today.emptyFarmTitle}
            body={d.today.emptyFarmBody}
            action={
              <TactileButton variant="primary" onClick={() => setAddOpen(true)}>
                {d.farm.addField}
              </TactileButton>
            }
          />
        ) : (
          <div className="grid-main">
            <Reveal>
              <section className="surface surface-pad" aria-labelledby="fl-h">
                <SectionHead
                  id="fl-h"
                  title={d.farm.fieldsOnFarm}
                  sub={
                    <span className="num">
                      {d.farm.totalArea}: {formatNumber(total, "en")} {d.units.acre} · {lt(farm?.village, "en")}
                    </span>
                  }
                />
                <ul className="row-list">
                  {fields.map((f) => {
                    const task = TASKS.find((t) => t.fieldId === f.id && (st.taskStatus[t.id] ?? t.status) === "todo");
                    const ix = INDICES.filter((i) => i.fieldId === f.id && i.index === "NDVI").at(-1);
                    const dat = f.transplantDate ? daysBetween(f.transplantDate, DEMO_NOW) : null;
                    return (
                      <li key={f.id} onMouseEnter={() => setSel(f.id)} onMouseLeave={() => setSel(null)}>
                        <Link className="row-item" href={`/app/farm/fields/${f.id}`} onFocus={() => setSel(f.id)} onBlur={() => setSel(null)}>
                          <span className="stage-dot" style={{ background: STAGE_FILL[f.stage] }} aria-hidden />
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ fontWeight: 760 }}>{lt(f.name, "en")}</span>
                            <span className="meta" style={{ display: "block" }}>
                              <span className="num">{formatNumber(f.areaAcres, "en")} {d.units.acre}</span> · {f.crop ? `${lt(f.crop, "en")}${f.variety ? ` ${lt(f.variety, "en")}` : ""}` : d.farm.noCrop} · {d.farm.stages[f.stage]}{dat !== null && f.stage === "tillering" ? ` · ${fmt(d.farm.daysAfter, { n: dat })}` : ""}
                            </span>
                            <span className="meta" style={{ display: "block" }}>{d.farm.nextTask}: {task ? `${lt(task.title, "en")} (${formatShort(task.due, "en")})` : d.farm.noTask}</span>
                          </span>
                          <span style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
                            <Status tone={qTone[f.quality]}>{d.farm.quality[f.quality]}</Status>
                            {ix && <span className="meta num">NDVI {ix.value?.toFixed(2) ?? "—"} · {formatShort(ix.date, "en")}</span>}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </Reveal>
            <Reveal delay={0.05}>
              <section className="surface surface-pad" aria-labelledby="map-h">
                <SectionHead id="map-h" title={d.nav.maps} action={<Link className="link" href="/app/maps">{d.farm.openMaps}</Link>} />
                {mappedFieldIds.length > 0 ? (
                  <FieldMap
                    fills={fills}
                    selected={sel}
                    fitFields={mappedFieldIds}
                    height={300}
                    labelFor={(id) => lt(fields.find((f) => f.id === id)?.name, "en")}
                    ariaLabel={fields.map((f) => `${lt(f.name, "en")}: ${d.farm.stages[f.stage]}`).join("; ")}
                  />
                ) : (
                  <div className="empty" style={{ padding: 24 }}>
                    <p className="meta" style={{ margin: 0 }}>Manual area recorded. Open Maps to view spatial plots.</p>
                  </div>
                )}
                <div className="legend">
                  {[...new Set(fields.map((f) => f.stage))].map((s) => (
                    <span key={s}><i className="sw" style={{ background: STAGE_FILL[s] }} />{d.farm.stages[s]}</span>
                  ))}
                </div>
                <h3 className="label" style={{ marginTop: 20 }}>{d.farm.seasonTimeline}</h3>
                <ul className="row-list">
                  {seasons.map((s) => (
                    <li key={s.id}>
                      <Link className="row-item" href={`/app/farm/seasons/${s.id}`}>
                        <span style={{ flex: 1 }}>
                          <b>{lt(s.name, "en")}</b>
                          <span className="meta" style={{ display: "block" }}>{formatDate(s.start, "en")} – {formatDate(s.end, "en")} · {lt(s.crop, "en")}</span>
                        </span>
                        <Status tone={s.status === "active" ? "ok" : "none"}>{d.farm.season.status[s.status]}</Status>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            </Reveal>
          </div>
        )}
      </div>
      <ObservationDialog open={obsOpen} onOpenChange={setObsOpen} />
      <FieldDraftDialog open={addOpen} onOpenChange={setAddOpen} />
    </>
  );
}
