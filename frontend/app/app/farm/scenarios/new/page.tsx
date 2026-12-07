"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowLeft, Check, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { parseRupees, formatMoney } from "@/lib/format";
import { Notice, Status } from "@/components/ui/primitives";
import { useFarmFields } from "@/components/features/farm";

export default function NewScenario() {
  const { SCENARIOS, SEASONS } = useCatalog();
  const { d, locale } = useI18n();
  const router = useRouter();
  const fields = useFarmFields();
  const template = SCENARIOS[0]!;
  const alts = template.options.filter((o) => o.kind === "alternative");
  const [step, setStep] = useState(0);
  const [fieldIds, setFieldIds] = useState<string[]>(template.fieldIds.filter((f) => fields.some((x) => x.id === f)));
  const [chosen, setChosen] = useState<string[]>([alts[0]!.id, alts[1]!.id]);
  const [cash, setCash] = useState(String(template.limits.cash / 100));
  const [water, setWater] = useState(String(template.limits.waterMm));
  const [err, setErr] = useState("");
  const head = useRef<HTMLHeadingElement>(null);
  const steps = d.scen.steps;
  const go = (n: number) => { setErr(""); setStep(n); requestAnimationFrame(() => head.current?.focus()); };
  const next = () => {
    if (step === 0 && fieldIds.length === 0) { setErr(d.farm.noFieldsMatch); return; }
    if (step === 1 && chosen.length === 0) { setErr(d.scen.needOne); return; }
    if (step === 2 && (parseRupees(cash) === null || !(Number(water) >= 0))) { setErr(d.scen.invalidLimit); return; }
    go(step + 1);
  };
  const toggle = (id: string) => setChosen((c) => c.includes(id) ? c.filter((x) => x !== id) : c.length >= 3 ? (setErr(d.scen.maxThree), c) : [...c, id]);
  const cashP = parseRupees(cash);

  return (
    <>
      <PageHeader />
      <div className="wrap form-col stack">
        <ol className="stepper">{steps.map((s, i) => <li key={s} data-state={i < step ? "done" : i === step ? "current" : "todo"} aria-current={i === step ? "step" : undefined}><span className="stepper-n">{i < step ? <Check aria-hidden width={14} /> : i + 1}</span><span className="stepper-l">{s}</span></li>)}</ol>
        <h2 ref={head} tabIndex={-1} className="sh-t" style={{ outline: "none" }}>{steps[step]}</h2>
        {err && <p role="alert" className="notice notice-bad" style={{ margin: 0 }}>{err}</p>}
        {step === 0 && (
          <fieldset className="onb-fs surface surface-pad"><legend className="label">{d.scen.chooseField}</legend>
            {fields.map((f) => <label key={f.id} className="check"><input type="checkbox" checked={fieldIds.includes(f.id)} onChange={() => setFieldIds((x) => x.includes(f.id) ? x.filter((y) => y !== f.id) : [...x, f.id])} /><span>{lt(f.name, locale)} <span className="meta">· {f.areaAcres} {d.units.acre} · {d.farm.stages[f.stage]}</span></span></label>)}
            <p className="meta">{d.scen.baseline}: {lt(template.options[0]!.label, locale)} · {d.scen.chooseSeason}: {lt(SEASONS.find((s) => s.id === template.seasonId)?.name, locale)}</p>
          </fieldset>
        )}
        {step === 1 && (
          <fieldset className="onb-fs surface surface-pad"><legend className="label">{d.scen.pickAlternatives}</legend>
            {alts.map((o) => <label key={o.id} className="check"><input type="checkbox" checked={chosen.includes(o.id)} onChange={() => toggle(o.id)} /><span>{lt(o.label, locale)} {o.support === "assumed-yield" && <Status tone="warn">{d.scen.assumedYield}</Status>}</span></label>)}
          </fieldset>
        )}
        {step === 2 && (
          <div className="surface surface-pad stack">
            <div className="form-grid">
              <label className="fld"><span className="label">{d.scen.limitCash} (₹)</span><input className="input num" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} /></label>
              <label className="fld"><span className="label">{d.scen.limitWater} ({d.units.mm})</span><input className="input num" inputMode="numeric" value={water} onChange={(e) => setWater(e.target.value.replace(/\D/g, ""))} /></label>
            </div>
            <details className="disclose"><summary>{d.scen.advanced}</summary>
              <ul className="bullets">{template.assumptions.map((a, i) => <li key={i}>{lt(a, locale)}</li>)}</ul></details>
            <Notice tone="info" title={d.scen.missing}>{template.missing.map((m) => lt(m, locale)).join(" ")}</Notice>
          </div>
        )}
        {step === 3 && (
          <div className="surface surface-pad stack">
            <h3 className="label">{d.scen.reviewTitle}</h3>
            <ul className="row-list">{chosen.map((id) => { const o = alts.find((x) => x.id === id)!; const over = cashP !== null && o.cashNeed > cashP; return (
              <li key={id} className="row-item"><span style={{ flex: 1 }}>{lt(o.label, locale)} <span className="meta">· {d.scen.cash} {formatMoney(o.cashNeed, locale)}</span></span>
                {over && <Status tone="bad">{d.scen.byCash}</Status>}
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setChosen((c) => c.filter((x) => x !== id))}><X aria-hidden />{d.scen.remove}</button></li>); })}</ul>
            <p className="meta">{d.scen.runNote}</p>
          </div>
        )}
        <div className="form-actions sticky-foot">
          {step < 3 ? <button type="button" className="btn btn-primary" onClick={next}>{d.common.continue}</button>
            : <button type="button" className="btn btn-primary" disabled={!chosen.length} onClick={() => router.push(`/app/farm/scenarios/${template.id}`)}>{d.scen.run}</button>}
          {step > 0 && <button type="button" className="btn btn-secondary" onClick={() => go(step - 1)}><ArrowLeft aria-hidden />{d.common.back}</button>}
          <button type="button" className="btn btn-quiet" onClick={() => setErr("")}>{d.common.saveDraft}</button>
          <Link className="btn btn-quiet" href="/app/farm/scenarios">{d.common.cancel}</Link>
        </div>
      </div>
    </>
  );
}
