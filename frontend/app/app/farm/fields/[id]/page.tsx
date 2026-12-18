"use client";
import Link from "next/link";
import { useCatalog, useField } from "@/lib/data";
import { notFound, useParams } from "next/navigation";
import { useState, ViewTransition } from "react";
import { ArrowUpRight, GitCompareArrows, PenLine, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { lt, type CropStage, type Field, type IndexObservation } from "@/lib/demo/types";
import { formatNumber, formatDate, formatDateTime, daysBetween, DEMO_NOW } from "@/lib/format";
import { Tabs } from "@/components/ui/Tabs";
import { FieldMap, STAGE_FILL, ndviColor, ndmiColor } from "@/components/data/FieldMap";
import { Sparkline } from "@/components/data/charts";
import { Evidence, Notice, Status, SectionHead, EmptyState } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { ObservationDialog, FieldDraftDialog, mappedAcres } from "@/components/features/farm";
import { usePageControl } from "@/lib/assistant/store";

/** The paddy season in order; the field's stage is marked on this path. */
const STAGE_PATH: CropStage[] = ["nursery", "transplanting", "tillering", "panicle", "flowering", "grain-fill", "mature", "harvested"];

export default function FieldDetail() {
  const { id } = useParams<{ id: string }>();
  const hydrated = useHydrated();
  const field = useField(id).data;
  if (!field && !hydrated) {
    return (
      <>
        <PageHeader title="Field" />
        <div className="wrap"><p className="meta">Loading field…</p></div>
      </>
    );
  }
  if (!field) notFound();
  return <FieldView field={field} />;
}

function FieldView({ field: f }: { field: Field }) {
  const { INDICES, SOIL, OBSERVATIONS, SEASONS, SRC, TASKS, FIELD_GEOMETRY } = useCatalog();
  const { d } = useI18n();
  const localObs = useDemo((s) => s.observations).filter((o) => o.fieldId === f.id);
  const [obsOpen, setObsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [tab, setTab] = useState("overview");
  const idx = INDICES.filter((i) => i.fieldId === f.id);
  const [layer, setLayer] = useState<"NDVI" | "NDMI">("NDVI");
  const dates = idx.filter((i) => i.index === layer).map((i) => i.date);
  const [date, setDate] = useState(dates.at(-1) ?? "");

  usePageControl("field_detail", (patch) => {
    if (typeof patch.tab === "string" && ["overview", "satellite", "soilWater", "observations"].includes(patch.tab)) {
      setTab(patch.tab);
    }
    if (patch.layer === "NDVI" || patch.layer === "NDMI") setLayer(patch.layer);
    if (typeof patch.date === "string") setDate(patch.date);
    if (patch.openObs === true) setObsOpen(true);
  });
  const cur = idx.find((i) => i.index === layer && i.date === date) ?? idx.filter((i) => i.index === layer).at(-1);
  const lastValid = idx.filter((i) => i.index === layer && i.value !== null).at(-1);
  const season = SEASONS.find((s) => s.id === f.seasonId);
  const m = mappedAcres(f.id);
  const hasGeo = f.id in FIELD_GEOMETRY;
  const dat = f.transplantDate ? daysBetween(f.transplantDate, DEMO_NOW) : null;
  const qTone = { valid: "ok", stale: "warn", cloudy: "warn", insufficient: "none" } as const;
  const fill = (i?: IndexObservation) => i && i.value !== null ? { fill: (i.index === "NDVI" ? ndviColor : ndmiColor)(i.value) } : { fill: "#ccc", pattern: "hatch" as const };
  const obs = [
    ...OBSERVATIONS.filter((o) => o.fieldId === f.id).map((o) => ({
      id: o.id,
      date: o.date,
      recordedAt: o.recordedAt,
      type: lt(o.type, "en"),
      value: o.value,
      unit: o.unit ?? "",
      note: lt(o.note, "en"),
      correctionOf: o.correctionOf,
      local: false,
    })),
    ...localObs.map((o) => ({
      id: o.id,
      date: o.date,
      recordedAt: o.date,
      type: o.type,
      value: o.value,
      unit: o.unit,
      note: o.note ?? "",
      correctionOf: undefined,
      local: true,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.recordedAt.localeCompare(a.recordedAt));
  const water = obs.find((o) => o.type === lt(OBSERVATIONS[0]!.type, "en"));
  const task = TASKS.find((t) => t.fieldId === f.id && t.status === "todo");

  const at = STAGE_PATH.indexOf(f.stage);
  const ndviSeries = idx.filter((i) => i.index === "NDVI");
  const ndviLast = ndviSeries.filter((i) => i.value !== null).at(-1);
  const overview = (
    <div className="fd">
      <ViewTransition name={`field-${f.id}`} share="morph" default="none">
      <section className="fd-map" aria-label={lt(f.name, "en")}>
        {hasGeo ? (
          <FieldMap
            focusField={f.id}
            fills={{ [f.id]: { fill: STAGE_FILL[f.stage] ?? "#ccc" } }}
            height={440}
            labelFor={() => lt(f.name, "en")}
            ariaLabel={lt(f.name, "en")}
          />
        ) : (
          <div className="empty fd-nomap">
            <p className="empty-t">Manual area recorded</p>
            <p className="meta" style={{ margin: "6px 0 0" }}>
              <span className="num">{formatNumber(f.areaAcres, "en")} {d.units.acre}</span> · Boundary polygon pending survey.
            </p>
          </div>
        )}
        <div className="fd-map-tools">
          <TactileButton variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
            <PenLine aria-hidden />{d.farm.editDraft}
          </TactileButton>
          <TactileButton variant="secondary" size="sm" href="/app/farm/scenarios/new">
            <GitCompareArrows aria-hidden />{d.farm.season.comparePlans}
          </TactileButton>
        </div>
      </section>
      </ViewTransition>

      <aside className="fd-side">
        <div className="fd-cell">
          <span className="fd-k">{d.farm.recordedArea}</span>
          <span className="fd-v num">{formatNumber(f.areaAcres, "en")}<small>{d.units.acre}</small></span>
          <span className="meta num">≈ {formatNumber(f.areaAcres * 0.40468564224, "en", 3)} {d.units.ha}</span>
        </div>
        <div className="fd-cell">
          <span className="fd-k">{d.farm.stage}</span>
          <span className="fd-v2">
            {d.farm.stages[f.stage]}
            {dat !== null && f.stage === "tillering" ? <span className="fd-day num">{fmt(d.farm.dayN, { n: dat })}</span> : null}
          </span>
          <ol className="fd-track" aria-label={d.farm.stagePath}>
            {STAGE_PATH.map((s, i) => (
              <li key={s} data-state={at < 0 ? "next" : i < at ? "done" : i === at ? "now" : "next"} aria-current={i === at ? "step" : undefined}>
                <span className="sr-only">{d.farm.stages[s]}</span>
              </li>
            ))}
          </ol>
          <span className="fd-ends"><span>{d.farm.stages.nursery}</span><span>{d.farm.stages.harvested}</span></span>
        </div>
        {ndviLast && ndviLast.value !== null ? (
          <div className="fd-cell fd-ndvi">
            <span className="fd-k">{d.farm.satellite.ndvi}</span>
            <span className="fd-v num">{formatNumber(ndviLast.value, "en", 2)}</span>
            <Sparkline values={ndviSeries.map((i) => i.value)} width={140} height={44} label={d.farm.satellite.ndvi} />
            <span className="meta">{fmt(d.farm.latestScene, { date: formatDate(ndviLast.date, "en") })}</span>
          </div>
        ) : null}
        {task ? (
          <Link className="fd-cell fd-task" href={`/app/farm/tasks#${task.id}`}>
            <span className="fd-k">{d.farm.nextTask}</span>
            <span className="fd-task-t">{lt(task.title, "en")}</span>
            <span className="meta num">{fmt(d.farm.due, { date: formatDate(task.due, "en") })}</span>
            <ArrowUpRight aria-hidden className="fd-go" />
          </Link>
        ) : null}
      </aside>

      <section className="fd-facts" aria-label={d.farm.details}>
        <div><span className="fd-k">{d.farm.crop}</span><span>{f.crop ? `${lt(f.crop, "en")}${f.variety ? ` · ${lt(f.variety, "en")}` : ""}` : d.farm.noCrop}</span></div>
        {f.transplantDate && <div><span className="fd-k">{d.farm.transplanted}</span><span>{formatDate(f.transplantDate, "en")}</span></div>}
        {f.sowDate && <div><span className="fd-k">{d.farm.sown}</span><span>{formatDate(f.sowDate, "en")}</span></div>}
        <div>
          <span className="fd-k">{d.farm.mappedArea}</span>
          <span className="num">{m !== null ? `${formatNumber(m, "en", 3)} ${d.units.acre}` : d.common.notRecorded}</span>
          <span className="meta">{fmt(d.farm.geometryVersion, { v: f.geometryVersion, date: formatDate(f.geometryUpdated, "en") })}</span>
        </div>
        <div><span className="fd-k">{d.farm.irrigation}</span><span>{lt(f.irrigation, "en")}</span></div>
        <div><span className="fd-k">{d.farm.soilType}</span><span>{lt(f.soilType, "en")}</span></div>
        <div><span className="fd-k">{d.routes.seasonDetail.title}</span><span>{season ? <Link className="link" href={`/app/farm/seasons/${season.id}`}>{lt(season.name, "en")}</Link> : d.common.notRecorded}</span></div>
        {!task ? <div><span className="fd-k">{d.farm.nextTask}</span><span>{d.farm.noTask}</span></div> : null}
      </section>
    </div>
  );

  const satellite = (
    <div className="grid-main">
      <div className="surface surface-pad">
        <div className="toolbar">
          <div role="group" aria-label={d.farm.satellite.index} style={{ display: "flex", gap: 6 }}>
            {(["NDVI", "NDMI"] as const).map((l) => (
              <button
                key={l}
                type="button"
                className="chip"
                aria-pressed={layer === l}
                onClick={() => {
                  setLayer(l);
                  setDate(idx.filter((i) => i.index === l).at(-1)?.date ?? "");
                }}
              >
                {l === "NDVI" ? d.farm.satellite.ndvi : d.farm.satellite.ndmi}
              </button>
            ))}
          </div>
          <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <span className="label">{d.farm.satellite.sceneDate}</span>
            <select className="select" value={cur?.date ?? ""} onChange={(e) => setDate(e.target.value)} disabled={dates.length < 2}>
              {dates.map((dt) => <option key={dt} value={dt}>{formatDate(dt, "en")}</option>)}
            </select>
          </label>
        </div>
        {cur ? (
          <>
            {hasGeo ? (
              <FieldMap
                focusField={f.id}
                fills={{ [f.id]: fill(cur) }}
                height={220}
                labelFor={() => cur.value !== null ? cur.value.toFixed(2) : d.status.insufficient}
                ariaLabel={`${layer} ${cur.value ?? "—"}`}
                idPrefix="sat"
              />
            ) : null}
            <div className="legend" aria-label="legend">
              {layer === "NDVI"
                ? [0.1, 0.3, 0.5, 0.7].map((v) => <span key={v}><i className="sw" style={{ background: ndviColor(v + 0.01) }} />≥ {v}</span>)
                : [0, 0.1, 0.2, 0.3].map((v) => <span key={v}><i className="sw" style={{ background: ndmiColor(v + 0.01) }} />≥ {v}</span>)}
              <span><i className="sw hatch" />{d.status.insufficient} / {d.status.cloudy}</span>
            </div>
          </>
        ) : <EmptyState title={d.common.notRecorded} />}
        <p className="meta" style={{ marginTop: 12 }}>{d.farm.satellite.caveat}</p>
      </div>
      <div className="surface surface-pad stack">
        {cur && (
          <>
            <Status tone={qTone[cur.quality]}>{d.farm.satellite.q[cur.quality]}</Status>
            <dl className="kv">
              <dt>{d.farm.satellite.value}</dt><dd className="num">{cur.value !== null ? cur.value.toFixed(2) : d.common.notRecorded}</dd>
              {cur.range && <><dt>{d.farm.satellite.range}</dt><dd className="num">{cur.range[0].toFixed(2)} – {cur.range[1].toFixed(2)}</dd></>}
              <dt>{d.farm.satellite.sceneDate}</dt><dd>{formatDate(cur.date, "en")}</dd>
              <dt>{d.farm.satellite.sensor}</dt><dd>{cur.sensor}</dd>
              <dt>{d.farm.satellite.resolution}</dt><dd className="num">{cur.resolutionM} m</dd>
              <dt>{d.farm.satellite.coverage}</dt><dd className="num">{cur.coveragePct}%</dd>
            </dl>
            <Evidence source={SRC.s2} />
            {cur.value === null && (
              <Notice
                tone="warn"
                title={d.farm.satellite.noUsable}
                action={
                  lastValid && lastValid.date !== cur.date ? (
                    <TactileButton variant="secondary" size="sm" onClick={() => setDate(lastValid.date)}>
                      {d.farm.satellite.useEarlier}
                    </TactileButton>
                  ) : undefined
                }
              />
            )}
          </>
        )}
        <div>
          <h3 className="label">{d.farm.satellite.history}</h3>
          <Sparkline label={d.farm.satellite.history} values={idx.filter((i) => i.index === layer).map((i) => i.value)} />
        </div>
      </div>
    </div>
  );

  const soilWater = (
    <div className="grid-2">
      <section className="surface surface-pad" aria-labelledby="soil-h">
        <SectionHead id="soil-h" title={d.farm.tabs.soilWater} />
        {SOIL.filter((s) => s.fieldId === f.id).length === 0 ? <p className="meta">{d.farm.soil.notRecorded}</p> : (
          <ul className="row-list">
            {SOIL.filter((s) => s.fieldId === f.id).map((s) => (
              <li key={s.id} style={{ padding: "12px 0" }}>
                <Status tone={s.kind === "coarse-estimate" ? "warn" : s.kind === "lab-sample" ? "ok" : "info"}>
                  {s.kind === "lab-sample" ? d.farm.soil.lab : s.kind === "farmer-observation" ? d.farm.soil.farmer : d.farm.soil.estimate}
                </Status>
                <p style={{ margin: "6px 0 2px" }}>
                  <b>{lt(s.property, "en")}:</b> <span className="num">{s.value}{s.unit ? ` ${s.unit}` : ""}</span> · {d.farm.soil.depth} {s.depthCm} {s.depthCm === "surface" ? "" : "cm"} · {formatDate(s.date, "en")}
                </p>
                {s.uncertainty && <p className="meta" style={{ margin: 0 }}>{lt(s.uncertainty, "en")}</p>}
                <Evidence source={s.source} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="surface surface-pad" aria-labelledby="water-h">
        <SectionHead id="water-h" title={d.farm.soil.resources} />
        <dl className="kv">
          <dt>{d.farm.soil.standing}</dt><dd className="num">{water ? `${water.value} ${water.unit} · ${formatDate(water.date, "en")}` : d.farm.soil.notRecorded}</dd>
          <dt>{d.farm.irrigation}</dt><dd>{lt(f.irrigation, "en")}</dd>
          <dt>{d.farm.soil.labour}</dt><dd>{d.farm.soil.notRecorded}</dd>
          <dt>{d.farm.soil.budget}</dt><dd>{d.farm.soil.notRecorded}</dd>
        </dl>
        <p className="meta">{d.farm.soil.unknownNote}</p>
      </section>
    </div>
  );

  const observations = (
    <section className="surface surface-pad">
      <SectionHead
        title={d.farm.tabs.observations}
        action={
          <TactileButton variant="secondary" size="sm" onClick={() => setObsOpen(true)}>
            <Plus aria-hidden />{d.farm.addObservation}
          </TactileButton>
        }
      />
      {obs.length === 0 ? <p className="meta">{d.farm.obs.none}</p> : (
        <ol className="timeline">
          {obs.map((o) => (
            <li key={o.id} data-superseded={obs.some((x) => x.correctionOf === o.id) || undefined}>
              <p style={{ margin: 0 }}>
                <b>{o.type}:</b> <span className="num">{o.value}{o.unit ? ` ${o.unit}` : ""}</span>{" "}
                {o.correctionOf && <Status tone="info">{d.farm.obs.correction}</Status>}{" "}
                {obs.some((x) => x.correctionOf === o.id) && <Status tone="none">{d.farm.obs.corrected}</Status>}{" "}
                {o.local && <Status tone="info">{d.farm.tasks.local}</Status>}
              </p>
              <p className="meta" style={{ margin: 0 }}>
                {d.farm.obs.date}: {formatDate(o.date, "en")} · {d.farm.obs.recordedAt}: {formatDateTime(o.recordedAt, "en")}{o.note ? ` · ${o.note}` : ""}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );

  return (
    <>
      <PageHeader
        title={lt(f.name, "en")}
        intro={d.routes.fieldDetail.intro}
        actions={
          <TactileButton variant="primary" onClick={() => setObsOpen(true)}>
            <Plus aria-hidden />{d.farm.addObservation}
          </TactileButton>
        }
      />
      <div className="wrap">
        <Tabs
          label={lt(f.name, "en")}
          value={tab}
          onValueChange={setTab}
          tabs={[
            { id: "overview", label: d.farm.tabs.overview, content: overview },
            { id: "satellite", label: d.farm.tabs.satellite, content: satellite },
            { id: "soil", label: d.farm.tabs.soilWater, content: soilWater },
            { id: "observations", label: d.farm.tabs.observations, content: observations },
          ]}
        />
      </div>
      <ObservationDialog open={obsOpen} onOpenChange={setObsOpen} fieldId={f.id} />
      <FieldDraftDialog open={editOpen} onOpenChange={setEditOpen} field={f} />
    </>
  );
}
