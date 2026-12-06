"use client";
import { useId, useState } from "react";
import { useCatalog, catalog } from "@/lib/data";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { lt, type Field } from "@/lib/demo/types";
import { acresToHa, formatNumber, DEMO_NOW } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";

export function useFarmFields(): Field[] {
  const { FIELDS, FARMS } = useCatalog();
  const farmId = useDemo((s) => s.farmId);
  const farm = FARMS.find((f) => f.id === farmId);
  return FIELDS.filter((f) => farm?.fieldIds.includes(f.id));
}

export const mappedAcres = (id: string): number | null => {
  const g = catalog.FIELD_GEOMETRY[id as keyof typeof catalog.FIELD_GEOMETRY];
  return g ? Math.round((g.areaM2 / 4046.8564224) * 1000) / 1000 : null;
};

const TODAY = DEMO_NOW.toISOString().slice(0, 10);

/** Overlay 4 — observation editor with timestamp, source, unit; local only, validated inline. */
export function ObservationDialog({ open, onOpenChange, fieldId: initialField }: { open: boolean; onOpenChange: (o: boolean) => void; fieldId?: string }) {
  const { d, locale } = useI18n();
  const fields = useFarmFields();
  const add = useDemo((s) => s.observations);
  const set = useDemo((s) => s.set);
  const [fieldId, setFieldId] = useState(initialField ?? fields[0]?.id ?? "");
  const [type, setType] = useState<keyof typeof d.farm.obs.types>("water");
  const [value, setValue] = useState("");
  const [unit, setUnit] = useState("cm");
  const [date, setDate] = useState(TODAY);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<{ value?: string; date?: string }>({});
  const [saved, setSaved] = useState(false);
  const uid = useId();
  const submit = () => {
    const e: typeof err = {};
    if (!value.trim()) e.value = d.farm.obs.errValue;
    if (date > TODAY) e.date = d.farm.obs.errFuture;
    setErr(e);
    if (Object.keys(e).length) return;
    set("observations", [...add, { id: `lobs-${Date.now()}`, fieldId, date, type: d.farm.obs.types[type], value: value.trim().slice(0, 40), unit, note: note.slice(0, 280) }]);
    setSaved(true); setValue(""); setNote("");
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setSaved(false); setErr({}); } }} variant="sheet" title={d.farm.addObservation}
      description={d.common.demoBadge}
      footer={<><button type="button" className="btn btn-secondary" onClick={() => onOpenChange(false)}>{d.common.cancel}</button>
        <button type="button" className="btn btn-primary" onClick={submit}>{d.farm.obs.save}</button></>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        {saved && <p role="status" className="notice notice-ok" style={{ margin: 0 }}>{d.farm.obs.saved}</p>}
        <label className="fld"><span className="label">{d.farm.obs.source} · {d.routes.fieldDetail.title}</span>
          <select className="select" value={fieldId} onChange={(e) => setFieldId(e.target.value)}>
            {fields.map((f) => <option key={f.id} value={f.id}>{lt(f.name, locale)}</option>)}
          </select></label>
        <label className="fld"><span className="label">{d.farm.obs.type}</span>
          <select className="select" value={type} onChange={(e) => { const t = e.target.value as typeof type; setType(t); setUnit(t === "water" ? "cm" : t === "moisture" ? "%" : ""); }}>
            {(Object.keys(d.farm.obs.types) as (keyof typeof d.farm.obs.types)[]).map((k) => <option key={k} value={k}>{d.farm.obs.types[k]}</option>)}
          </select></label>
        <div className="form-grid">
          <label className="fld"><span className="label">{d.farm.obs.value} <span className="meta">({d.common.required})</span></span>
            <input className="input" value={value} onChange={(e) => setValue(e.target.value)} inputMode={type === "pest" || type === "other" ? "text" : "decimal"} aria-invalid={!!err.value} aria-describedby={err.value ? `${uid}-v` : undefined} />
            {err.value && <span id={`${uid}-v`} className="field-err">{err.value}</span>}</label>
          <label className="fld"><span className="label">{d.farm.obs.unit}</span>
            <input className="input" value={unit} onChange={(e) => setUnit(e.target.value.slice(0, 12))} /></label>
        </div>
        <label className="fld"><span className="label">{d.farm.obs.date}</span>
          <input type="date" className="input" value={date} max={TODAY} onChange={(e) => setDate(e.target.value)} aria-invalid={!!err.date} aria-describedby={err.date ? `${uid}-d` : undefined} />
          {err.date && <span id={`${uid}-d`} className="field-err">{err.date}</span>}</label>
        <label className="fld"><span className="label">{d.farm.obs.note} <span className="meta">({d.common.optional})</span></span>
          <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} /></label>
        <p className="meta">{d.farm.obs.source}: {d.common.demoBadge}</p>
      </form>
    </Dialog>
  );
}

/** Overlay 3 — add field / edit boundary draft with manual-area fallback. */
export function FieldDraftDialog({ open, onOpenChange, field }: { open: boolean; onOpenChange: (o: boolean) => void; field?: Field }) {
  const { d, locale } = useI18n();
  const [name, setName] = useState(field ? lt(field.name, locale) : "");
  const [area, setArea] = useState(field ? String(field.areaAcres) : "");
  const [unit, setUnit] = useState<"acre" | "ha">("acre");
  const [err, setErr] = useState<{ name?: string; area?: string }>({});
  const [saved, setSaved] = useState(false);
  const n = Number(area);
  const ha = unit === "acre" && n > 0 ? acresToHa(n) : null;
  const submit = () => {
    const e: typeof err = {};
    if (!name.trim()) e.name = d.farm.draft.errName;
    if (!(n > 0 && n < 100)) e.area = d.farm.draft.errArea;
    setErr(e);
    if (!Object.keys(e).length) setSaved(true);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setSaved(false); }} variant="sheet"
      title={field ? d.farm.draft.editTitle : d.farm.draft.title} description={field ? d.farm.draft.boundaryNote : d.farm.draft.manualNote}
      footer={<><button type="button" className="btn btn-secondary" onClick={() => onOpenChange(false)}>{d.common.cancel}</button>
        <button type="button" className="btn btn-primary" onClick={submit}>{d.farm.draft.saveDraft}</button></>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        {saved && <p role="status" className="notice notice-ok" style={{ margin: 0 }}>{d.farm.draft.saved}</p>}
        <label className="fld"><span className="label">{d.farm.draft.name}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} aria-invalid={!!err.name} />
          {err.name && <span className="field-err">{err.name}</span>}</label>
        <div className="form-grid">
          <label className="fld"><span className="label">{d.farm.draft.area}</span>
            <input className="input num" inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value.replace(/[^0-9.]/g, "").slice(0, 8))} aria-invalid={!!err.area} />
            {err.area && <span className="field-err">{err.area}</span>}
            {ha !== null && <span className="meta">{fmt(d.farm.draft.converted, { ha: formatNumber(ha, locale, 3) })}</span>}</label>
          <label className="fld"><span className="label">{d.farm.draft.unit}</span>
            <select className="select" value={unit} onChange={(e) => setUnit(e.target.value as "acre" | "ha")}><option value="acre">{d.units.acre}</option><option value="ha">{d.units.ha}</option></select></label>
        </div>
        {field && <p className="meta">{fmt(d.farm.geometryVersion, { v: field.geometryVersion, date: field.geometryUpdated })}</p>}
      </form>
    </Dialog>
  );
}
