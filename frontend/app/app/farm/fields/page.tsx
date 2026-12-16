"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { useSearchParams, useRouter } from "next/navigation";
import { Suspense, useState } from "react";
import { Map as MapIcon, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { lt, type CropStage } from "@/lib/demo/types";
import { formatNumber, formatShort } from "@/lib/format";
import { FieldMap, STAGE_FILL } from "@/components/data/FieldMap";
import { Status, EmptyState } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { useFarmFields, FieldDraftDialog, mappedAcres } from "@/components/features/farm";
import { usePageControl } from "@/lib/assistant/store";

function FieldsInner() {
  const { INDICES, FIELD_GEOMETRY } = useCatalog();
  const { d } = useI18n();
  const fields = useFarmFields();
  const router = useRouter();
  const params = useSearchParams();
  const [view, setView] = useState<"list" | "map">("list");
  const [q, setQ] = useState("");
  const [stage, setStage] = useState<CropStage | "all">("all");
  const [addOpen, setAddOpen] = useState(params.get("add") === "1");
  const [sel, setSel] = useState<string | null>(null);
  const shown = fields.filter((f) => (stage === "all" || f.stage === stage) && lt(f.name, "en").toLowerCase().includes(q.trim().toLowerCase()));
  const stages = [...new Set(fields.map((f) => f.stage))];

  usePageControl("fields", (patch) => {
    if (typeof patch.q === "string") setQ(patch.q);
    if (typeof patch.stage === "string") setStage(patch.stage as CropStage | "all");
    if (patch.view === "list" || patch.view === "map") setView(patch.view);
    if (typeof patch.selected === "string") setSel(patch.selected);
    if (patch.openAdd === true) setAddOpen(true);
  });
  const qTone = { good: "ok", fair: "warn", poor: "bad" } as const;
  const ixQ = (id: string) => INDICES.filter((i) => i.fieldId === id && i.index === "NDVI").at(-1);
  const qualTone = { valid: "ok", stale: "warn", cloudy: "warn", insufficient: "none" } as const;
  const mappedShown = shown.filter((f) => f.id in FIELD_GEOMETRY);
  const mappedAll = fields.filter((f) => f.id in FIELD_GEOMETRY).map((f) => f.id);

  return (
    <>
      <PageHeader
        actions={
          <TactileButton variant="primary" onClick={() => setAddOpen(true)}>
            <Plus aria-hidden />{d.farm.addField}
          </TactileButton>
        }
      />
      <div className="wrap">
        <div className="toolbar" role="search">
          <label className="srch-input" style={{ flex: "1 1 240px", maxWidth: 360 }}>
            <Search aria-hidden width={18} />
            <span className="sr-only">{d.farm.searchFields}</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={d.farm.searchFields} style={{ minHeight: 46 }} />
          </label>
          <label className="fld" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <span className="label">{d.farm.filterStage}</span>
            <select className="select" value={stage} onChange={(e) => setStage(e.target.value as CropStage | "all")}>
              <option value="all">{d.farm.allStages}</option>
              {stages.map((s) => <option key={s} value={s}>{d.farm.stages[s]}</option>)}
            </select>
          </label>
          <div role="group" aria-label={`${d.farm.listView} / ${d.farm.mapView}`} style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
            <button type="button" className="chip" aria-pressed={view === "list"} onClick={() => setView("list")}>{d.farm.listView}</button>
            <button type="button" className="chip" aria-pressed={view === "map"} onClick={() => setView("map")}>{d.farm.mapView}</button>
          </div>
          <TactileButton variant="quiet" size="sm" href="/app/maps">
            <MapIcon aria-hidden />{d.farm.openMaps}
          </TactileButton>
        </div>
        <p role="status" className="meta num">{shown.length} {d.common.of} {fields.length}</p>
        {fields.length === 0 ? (
          <EmptyState
            title={d.today.emptyFarmTitle}
            body={d.today.emptyFarmBody}
            action={<TactileButton variant="primary" onClick={() => setAddOpen(true)}><Plus aria-hidden />{d.farm.addField}</TactileButton>}
          />
        ) : shown.length === 0 ? (
          <EmptyState
            title={d.farm.noFieldsMatch}
            action={
              <TactileButton variant="secondary" onClick={() => { setQ(""); setStage("all"); }}>
                {d.farm.clearFilters}
              </TactileButton>
            }
          />
        ) : view === "map" ? (
          <div className="grid-main">
            {mappedAll.length > 0 ? (
              <FieldMap
                interactive
                fills={Object.fromEntries(mappedShown.map((f) => [f.id, { fill: STAGE_FILL[f.stage] ?? "#ccc" }]))}
                selected={sel}
                onSelect={(id) => setSel(id)}
                fitFields={mappedAll}
                height={420}
                labelFor={(id) => lt(fields.find((f) => f.id === id)?.name, "en")}
                ariaLabel={d.farm.fieldsOnFarm}
              />
            ) : (
              <div className="surface surface-pad">
                <p className="meta" style={{ margin: 0 }}>Manual area fields added locally. Open Maps for full spatial view.</p>
              </div>
            )}
            <div className="surface surface-pad" aria-live="polite">
              {sel ? (() => {
                const f = fields.find((x) => x.id === sel);
                if (!f) return null;
                return (
                  <>
                    <h2 className="sh-t">{lt(f.name, "en")}</h2>
                    <dl className="kv" style={{ margin: "12px 0 16px" }}>
                      <dt>{d.farm.recordedArea}</dt>
                      <dd className="num">{formatNumber(f.areaAcres, "en")} {d.units.acre}</dd>
                      <dt>{d.farm.stage}</dt>
                      <dd>{d.farm.stages[f.stage]}</dd>
                    </dl>
                    <TactileButton variant="primary" onClick={() => router.push(`/app/farm/fields/${f.id}`)}>
                      {d.farm.openField}
                    </TactileButton>
                  </>
                );
              })() : <p className="meta">{d.farm.openField}: {d.common.map} → {d.common.list}</p>}
            </div>
          </div>
        ) : (
          <div className="ct-table surface">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">{d.routes.fieldDetail.title}</th>
                  <th scope="col" className="r">{d.farm.recordedArea}</th>
                  <th scope="col" className="r">{d.farm.mappedArea}</th>
                  <th scope="col">{d.farm.crop}</th>
                  <th scope="col">{d.farm.stage}</th>
                  <th scope="col">{d.farm.satellite.ndvi}</th>
                  <th scope="col">{d.farm.dataQuality}</th>
                  <th scope="col"><span className="sr-only">{d.common.open}</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((f) => {
                  const ix = ixQ(f.id);
                  const m = mappedAcres(f.id);
                  return (
                    <tr key={f.id}>
                      <th scope="row"><Link className="link" href={`/app/farm/fields/${f.id}`}>{lt(f.name, "en")}</Link></th>
                      <td className="r num">{formatNumber(f.areaAcres, "en")} {d.units.acre}</td>
                      <td className="r num">{m !== null ? `${formatNumber(m, "en", 3)} ${d.units.acre}` : d.common.notRecorded}</td>
                      <td>{f.crop ? `${lt(f.crop, "en")}${f.variety ? ` · ${lt(f.variety, "en")}` : ""}` : d.farm.noCrop}</td>
                      <td>{d.farm.stages[f.stage]}</td>
                      <td>
                        {ix ? (
                          <Status tone={qualTone[ix.quality]}>
                            {ix.value !== null ? ix.value.toFixed(2) : d.farm.satellite.q[ix.quality].split(" —")[0]} · {formatShort(ix.date, "en")}
                          </Status>
                        ) : d.common.notRecorded}
                      </td>
                      <td><Status tone={qTone[f.quality]}>{d.farm.quality[f.quality]}</Status></td>
                      <td>
                        <TactileButton variant="quiet" size="sm" href={`/app/farm/fields/${f.id}`}>
                          {d.common.open}
                        </TactileButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <FieldDraftDialog open={addOpen} onOpenChange={setAddOpen} />
    </>
  );
}

export default function FieldsPage() {
  return <Suspense><FieldsInner /></Suspense>;
}
