"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { useState } from "react";
import { ArrowUpRight, Map as MapIcon, Plus, CloudSun } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatNumber, formatDate, formatShort, daysBetween, DEMO_NOW } from "@/lib/format";
import { FarmPlan } from "@/components/data/FarmPlan";
import { Status, EmptyState } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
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
  const noteFor = (f: (typeof fields)[number]) => {
    const day = f.transplantDate ? daysBetween(f.transplantDate, DEMO_NOW) : null;
    const crop = f.crop ? `${lt(f.crop, "en")}${f.variety ? ` ${lt(f.variety, "en")}` : ""}` : d.farm.noCrop;
    return `${crop}, ${d.farm.stages[f.stage].toLowerCase()}${day !== null && f.stage === "tillering" ? `, ${fmt(d.farm.daysAfter, { n: day }).toLowerCase()}` : ""}`;
  };
  const planFields = fields.filter((f) => f.id in FIELD_GEOMETRY).map((f) => ({ id: f.id, name: lt(f.name, "en"), note: noteFor(f), stage: f.stage }));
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
      <div className={fields.length ? undefined : "wrap"}>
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
          <>
            <div className="plots farm-top">
              <section className="plot farm-land" aria-label={d.nav.maps}>
                {planFields.length > 0 ? (
                  <FarmPlan fields={planFields} selected={sel} onHover={setSel} label={d.farm.fieldsOnFarm} />
                ) : (
                  <p className="farm-nomap">{d.farm.noOutline}</p>
                )}
                <Link className="farm-map-go" href="/app/maps">{d.farm.openMaps}<ArrowUpRight aria-hidden /></Link>
              </section>
              <section className="plot farm-list dye-indigo" aria-labelledby="fl-h">
                <h2 id="fl-h" className="sh-t">{d.farm.fieldsOnFarm}</h2>
                <p className="meta num">{d.farm.totalArea}: {formatNumber(total, "en")} {d.units.acre}, {lt(farm?.village, "en")}</p>
                <ul className="farm-fields">
                  {fields.map((f) => {
                    const task = TASKS.find((t) => t.fieldId === f.id && (st.taskStatus[t.id] ?? t.status) === "todo");
                    const ix = INDICES.filter((i) => i.fieldId === f.id && i.index === "NDVI").at(-1);
                    return (
                      <li key={f.id} data-on={sel === f.id || undefined} onMouseEnter={() => setSel(f.id)} onMouseLeave={() => setSel(null)}>
                        <Link href={`/app/farm/fields/${f.id}`} onFocus={() => setSel(f.id)} onBlur={() => setSel(null)}>
                          <span className="farm-acres num">{formatNumber(f.areaAcres, "en")}<small>{d.units.acre}</small></span>
                          <span className="farm-what">
                            <b>{lt(f.name, "en")}</b>
                            <span>{noteFor(f)}</span>
                            <span>{d.farm.nextTask}: {task ? `${lt(task.title, "en")} (${formatShort(task.due, "en")})` : d.farm.noTask}</span>
                          </span>
                          <span className="farm-q">
                            <Status tone={qTone[f.quality]}>{d.farm.quality[f.quality]}</Status>
                            {ix && <span className="meta num">NDVI {ix.value?.toFixed(2) ?? "—"}, {formatShort(ix.date, "en")}</span>}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>
            {seasons.length > 0 && (
              <section aria-labelledby="sn-h" className="farm-seasons">
                <h2 id="sn-h" className="td-h2 wrap">{d.farm.seasonTimeline}</h2>
                <ul className="plots td-row">
                  {seasons.map((s, i) => (
                    <li key={s.id} className={`plot ${(["dye-lagoon", "dye-plum", "dye-madder"] as const)[i % 3]}`}>
                      <Status tone={s.status === "active" ? "ok" : "none"}>{d.farm.season.status[s.status]}</Status>
                      <h3 className="farm-sn">{lt(s.name, "en")}</h3>
                      <p className="plot-lead">{lt(s.crop, "en")}</p>
                      <p className="meta">{formatDate(s.start, "en")} – {formatDate(s.end, "en")}</p>
                      <Link className="plot-go" href={`/app/farm/seasons/${s.id}`}>{d.farm.openSeason}<ArrowUpRight aria-hidden /></Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
      <ObservationDialog open={obsOpen} onOpenChange={setObsOpen} />
      <FieldDraftDialog open={addOpen} onOpenChange={setAddOpen} />
    </>
  );
}
