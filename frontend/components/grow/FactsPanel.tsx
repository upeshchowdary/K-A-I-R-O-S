"use client";
/** The field's facts as the engine reads them. Every one can be corrected; guesses are marked. */
import { useId } from "react";
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { growChoices, type FactKey } from "@/lib/data/grow";
import type { CropId, GrowFacts, StageKey } from "@/lib/grow/types";
import { varietiesFor } from "@/lib/grow/varieties";

type Opt = readonly (readonly [string, string])[];

function Row({ label, value, options, onChange, assumed }: { label: string; value: string; options: Opt; onChange: (v: string) => void; assumed?: boolean }) {
  const { d } = useI18n();
  const id = useId();
  return (
    <div className="gf-row">
      <label htmlFor={id} className="gf-label">{label}{assumed && <span className="gf-check">{d.grow.check}</span>}</label>
      <select id={id} className={`select${assumed ? " uncertain" : ""}`} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

function NumIn({ label, value, min, max, step, placeholder, onChange }: { label: string; value: number | undefined; min: number; max: number; step: number; placeholder: string; onChange: (v: number | undefined) => void }) {
  const id = useId();
  return (
    <div className="gf-row">
      <label htmlFor={id} className="gf-label">{label}</label>
      <input id={id} className="input" type="number" inputMode="decimal" min={min} max={max} step={step} placeholder={placeholder} value={value ?? ""}
        onChange={(e) => { const raw = e.target.value; if (raw === "") return onChange(undefined); const n = Number(raw); if (Number.isFinite(n) && n >= min && n <= max) onChange(n); }} />
    </div>
  );
}

export function FactsPanel({ facts, assumed, today, onChange }: { facts: GrowFacts; assumed: FactKey[]; today: string; onChange: (f: GrowFacts, key: FactKey) => void }) {
  const { d, locale } = useI18n();
  const t = d.grow;
  const o = t.opts;
  const is = (k: FactKey) => assumed.includes(k);
  const set = <K extends keyof GrowFacts>(k: K, v: GrowFacts[K], key: FactKey) => onChange({ ...facts, [k]: v }, key);
  const entries = <T extends string>(m: Record<T, string>) => Object.entries(m) as [T, string][];
  const cropOpts: Opt = [["", t.stateEmpty], ...growChoices.crops.map((c) => [c, lt(growChoices.cropInfo[c].name, locale)] as const)];
  const dateId = useId(), areaId = useId();
  const st = facts.state;

  return (
    <section className="gf" aria-labelledby="gf-h">
      <h2 id="gf-h" className="gf-h">{t.facts}</h2>
      <p className="meta">{t.factsNote}</p>
      <div className="gf-grid">
        <Row label={t.district} value={facts.district ?? ""} assumed={is("zone")}
          options={[["", t.none], ...growChoices.districts.map((x) => [x, x] as const)]}
          onChange={(v) => onChange({ ...facts, district: v || undefined, zone: v ? growChoices.districtZone[v]! : facts.zone }, "zone")} />
        <Row label={t.zone} value={facts.zone} assumed={is("zone")} options={Object.entries(growChoices.zones).map(([k, z]) => [k, lt(z.name, locale)] as const)} onChange={(v) => set("zone", v as GrowFacts["zone"], "zone")} />
        <div className="gf-row">
          <label htmlFor={areaId} className="gf-label">{t.area}</label>
          <input id={areaId} className="input" type="number" inputMode="decimal" min={0.05} max={100} step={0.05} value={facts.areaAcres}
            onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n > 0 && n <= 100) set("areaAcres", n, "state"); }} />
        </div>
        <Row label={t.soil} value={facts.soil} assumed={is("soil")} options={entries(o.soil)} onChange={(v) => set("soil", v as GrowFacts["soil"], "soil")} />
        <Row label={t.water} value={facts.water} assumed={is("water")} options={entries(o.water)} onChange={(v) => {
          const water = v as GrowFacts["water"];
          // rain only cannot be "assured" through a whole crop
          onChange({ ...facts, water, waterSure: water === "rainfed" && facts.waterSure === "assured" ? "none" : facts.waterSure }, "water");
        }} />
        <Row label={t.waterSure} value={facts.waterSure} assumed={is("waterSure")} options={entries(o.waterSure).filter(([k]) => !(facts.water === "rainfed" && k === "assured"))} onChange={(v) => set("waterSure", v as GrowFacts["waterSure"], "waterSure")} />
        <Row label={t.drainage} value={facts.drainage} assumed={is("drainage")} options={entries(o.drainage)} onChange={(v) => set("drainage", v as GrowFacts["drainage"], "drainage")} />
        <Row label={t.state} value={st.kind === "crop" ? st.crop : ""} assumed={is("state")} options={cropOpts} onChange={(v) => {
          const state: GrowFacts["state"] = v
            ? { kind: "crop", crop: v as CropId, stage: st.kind === "crop" ? st.stage : "sown", plantedOn: st.kind === "crop" ? st.plantedOn : today }
            : { kind: "empty", readyFrom: today, previous: st.kind === "crop" ? st.crop : st.previous };
          set("state", state, "state");
        }} />
        {st.kind === "crop" ? (
          <>
            {varietiesFor(st.crop).length > 0 && (
              <Row label={t.variety} value={varietiesFor(st.crop).find((v) => v.name === st.variety)?.name ?? ""}
                options={[["", t.varietyOther], ...[...new Set(varietiesFor(st.crop).map((v) => v.name))].map((n) => [n, n] as const)]}
                onChange={(v) => set("state", { ...st, variety: v || undefined }, "state")} />
            )}
            <Row label={t.stage} value={st.stage} assumed={is("state")} options={growChoices.stages.map((s) => [s, o.stage[s]] as const)} onChange={(v) => set("state", { ...st, stage: v as StageKey }, "state")} />
            <div className="gf-row">
              <label htmlFor={dateId} className="gf-label">{t.planted}</label>
              <input id={dateId} className="input" type="date" value={st.plantedOn} max={today} onChange={(e) => { if (e.target.value) set("state", { ...st, plantedOn: e.target.value }, "state"); }} />
            </div>
          </>
        ) : (
          <>
            <Row label={t.previous} value={st.previous ?? ""} options={[["", t.none], ...growChoices.crops.map((c) => [c, lt(growChoices.cropInfo[c].name, locale)] as const)]}
              onChange={(v) => set("state", { ...st, previous: (v || undefined) as CropId | undefined }, "state")} />
            <div className="gf-row">
              <label htmlFor={dateId} className="gf-label">{t.readyFrom}</label>
              <input id={dateId} className="input" type="date" value={st.readyFrom} min={today} onChange={(e) => { if (e.target.value) set("state", { ...st, readyFrom: e.target.value }, "state"); }} />
            </div>
          </>
        )}
        <div className="gf-row gf-two">
          <NumIn label={t.soilPh} value={facts.soilTest?.ph} min={3} max={11} step={0.1} placeholder={t.notTested}
            onChange={(v) => onChange({ ...facts, soilTest: { ...facts.soilTest, ph: v } }, "soil")} />
          <NumIn label={t.soilEc} value={facts.soilTest?.ecDsM} min={0} max={40} step={0.1} placeholder={t.notTested}
            onChange={(v) => onChange({ ...facts, soilTest: { ...facts.soilTest, ecDsM: v } }, "soil")} />
        </div>
        <Row label={t.budget} value={facts.budget} assumed={is("budget")} options={entries(o.budget)} onChange={(v) => set("budget", v as GrowFacts["budget"], "budget")} />
        <Row label={t.labour} value={facts.labour} assumed={is("labour")} options={entries(o.labour)} onChange={(v) => set("labour", v as GrowFacts["labour"], "labour")} />
      </div>
      <label className="gf-toggle">
        <input type="checkbox" checked={facts.animalsOk} onChange={(e) => set("animalsOk", e.target.checked, "animalsOk")} />
        <span>{t.animals}{is("animalsOk") && <span className="gf-check">{t.check}</span>}</span>
      </label>
      <label className="gf-toggle">
        <input type="checkbox" checked={!!facts.tenant} onChange={(e) => set("tenant", e.target.checked, "tenant")} />
        <span>{t.tenant}</span>
      </label>
      <p className="meta gf-sprays"><span className="gf-label">{t.sprays}</span> {facts.recentSprays.length ? facts.recentSprays.join(", ") : t.noSprays}</p>
    </section>
  );
}
