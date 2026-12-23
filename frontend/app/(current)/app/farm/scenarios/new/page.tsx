"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog, type Scenario, type ScenarioOption } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { DEMO_NOW, parseRupees, formatMoney, type Paise } from "@/lib/format";
import { Notice, Status } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { useFarmFields } from "@/components/features/farm";

const DRAFT_KEY = "kairos-scenario-draft";

function nextCustomScenarioId(): string {
  return `scn-custom-${Date.now()}`;
}

export default function NewScenario() {
  const { SCENARIOS, SEASONS } = useCatalog();
  const { d } = useI18n();
  const router = useRouter();
  const fields = useFarmFields();
  const seasonId = useDemo((s) => s.seasonId);
  const addScenario = useDemo((s) => s.addScenario);
  const template = SCENARIOS[0]!;
  const alts = template.options.filter((o) => o.kind === "alternative");

  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [fieldIds, setFieldIds] = useState<string[]>(() => {
    const matched = template.fieldIds.filter((f) => fields.some((x) => x.id === f));
    return matched.length ? matched : fields.slice(0, 1).map((f) => f.id);
  });
  const [chosen, setChosen] = useState<string[]>([alts[0]!.id, alts[1]!.id]);
  const [cash, setCash] = useState(String(template.limits.cash / 100));
  const [water, setWater] = useState(String(template.limits.waterMm));
  const [err, setErr] = useState("");
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const steps = d.scen.steps;

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as {
          title?: string;
          fieldIds?: string[];
          chosen?: string[];
          cash?: string;
          water?: string;
          savedAt?: string;
        };
        if (parsed.title) setTitle(parsed.title);
        if (Array.isArray(parsed.fieldIds) && parsed.fieldIds.length) setFieldIds(parsed.fieldIds);
        if (Array.isArray(parsed.chosen) && parsed.chosen.length) setChosen(parsed.chosen);
        if (typeof parsed.cash === "string") setCash(parsed.cash);
        if (typeof parsed.water === "string") setWater(parsed.water);
        if (parsed.savedAt) setDraftSavedAt(parsed.savedAt);
      } catch {
        // ignore malformed local draft
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const go = (n: number) => {
    setErr("");
    setStep(n);
    requestAnimationFrame(() => head.current?.focus());
  };

  const next = () => {
    if (step === 0 && fieldIds.length === 0) {
      setErr(d.farm.noFieldsMatch);
      return;
    }
    if (step === 1 && chosen.length === 0) {
      setErr(d.scen.needOne);
      return;
    }
    if (step === 2 && (parseRupees(cash) === null || !(Number(water) >= 0))) {
      setErr(d.scen.invalidLimit);
      return;
    }
    go(step + 1);
  };

  const toggle = (id: string) =>
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= 3 ? (setErr(d.scen.maxThree), c) : [...c, id]));

  const cashP = parseRupees(cash);
  const waterLimit = Number(water);

  const saveDraft = () => {
    setErr("");
    const savedAt = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ title, fieldIds, chosen, cash, water, savedAt }),
      );
    } catch {
      // ignore storage quota errors
    }
    setDraftSavedAt(savedAt);
  };

  const runComparison = () => {
    if (!chosen.length) return;
    const validCash = cashP ?? template.limits.cash;
    const validWater = Number.isFinite(waterLimit) && waterLimit >= 0 ? waterLimit : template.limits.waterMm;

    const selectedFields = fields.filter((f) => fieldIds.includes(f.id));
    const templateAcres = 1.15;
    const totalAcres = selectedFields.reduce((sum, f) => sum + f.areaAcres, 0) || templateAcres;
    const isDefaultFields =
      fieldIds.length === template.fieldIds.length &&
      template.fieldIds.every((id) => fieldIds.includes(id));
    const scale = isDefaultFields ? 1 : Math.max(0.4, Math.round((totalAcres / templateAcres) * 100) / 100);

    const evaluateOption = (o: ScenarioOption): ScenarioOption => {
      const scaledCash = Math.round(o.cashNeed * scale) as Paise;
      const scaledWater = Math.round(o.waterMm * scale);
      const scaledLabour = Math.max(1, Math.round(o.labourDays * scale));
      const margin = {
        p10: Math.round(o.margin.p10 * scale) as Paise,
        p50: Math.round(o.margin.p50 * scale) as Paise,
        p90: Math.round(o.margin.p90 * scale) as Paise,
      };
      const overCash = scaledCash > validCash;
      const overWater = scaledWater > validWater;
      const feasible = !overCash && !overWater;
      const blockedBy: "cash" | "water" | undefined = overCash ? "cash" : overWater ? "water" : undefined;
      const blockedNote = overCash
        ? { en: `Needs ${formatMoney(scaledCash, "en")} cash; limit is ${formatMoney(validCash, "en")}.` }
        : overWater
          ? { en: `Needs ${scaledWater} mm water; limit is ${validWater} mm.` }
          : undefined;
      return {
        ...o,
        margin,
        cashNeed: scaledCash,
        waterMm: scaledWater,
        labourDays: scaledLabour,
        feasible,
        blockedBy,
        blockedNote,
      };
    };

    const baseOpt = evaluateOption(template.options[0]!);
    const chosenOpts = chosen
      .map((id) => alts.find((x) => x.id === id))
      .filter((x): x is ScenarioOption => !!x)
      .map(evaluateOption);

    const fieldLabel = selectedFields.map((f) => lt(f.name, "en")).slice(0, 2).join(" + ") || "Selected fields";
    const id = nextCustomScenarioId();
    const created: Scenario = {
      id,
      title: { en: title.trim() || `${fieldLabel} (${chosenOpts.length} alternatives)` },
      fieldIds,
      seasonId: seasonId || template.seasonId,
      created: DEMO_NOW.toISOString().slice(0, 10),
      expires: "2026-12-20",
      status: "current",
      limits: {
        cash: validCash,
        waterMm: validWater,
        labourDays: template.limits.labourDays,
      },
      assumptions: template.assumptions,
      missing: template.missing,
      options: [baseOpt, ...chosenOpts],
    };

    addScenario(created);
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
    router.push(`/app/farm/scenarios/${created.id}`);
  };

  return (
    <>
      <PageHeader />
      <div className="wrap form-col stack">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <ol className="stepper">
            {steps.map((s, i) => (
              <li key={s} data-state={i < step ? "done" : i === step ? "current" : "todo"} aria-current={i === step ? "step" : undefined}>
                <span className="stepper-n">{i < step ? <Check aria-hidden width={14} /> : i + 1}</span>
                <span className="stepper-l">{s}</span>
              </li>
            ))}
          </ol>
          {draftSavedAt && <Status tone="ok">Draft saved · {draftSavedAt}</Status>}
        </div>

        <h2 ref={head} tabIndex={-1} className="sh-t" style={{ outline: "none" }}>{steps[step]}</h2>
        {err && <p role="alert" className="notice notice-bad" style={{ margin: 0 }}>{err}</p>}

        {step === 0 && (
          <div className="surface surface-pad stack">
            <label className="fld">
              <span className="label">Comparison title <span className="meta">({d.common.optional})</span></span>
              <input
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, 80))}
                placeholder="e.g. Rabi paddy water-saving comparison"
              />
            </label>
            <fieldset className="onb-fs">
              <legend className="label">{d.scen.chooseField}</legend>
              {fields.map((f) => (
                <label key={f.id} className="check">
                  <input
                    type="checkbox"
                    checked={fieldIds.includes(f.id)}
                    onChange={() => setFieldIds((x) => (x.includes(f.id) ? x.filter((y) => y !== f.id) : [...x, f.id]))}
                  />
                  <span>
                    {lt(f.name, "en")}{" "}
                    <span className="meta num">· {f.areaAcres} {d.units.acre} · {d.farm.stages[f.stage]}</span>
                  </span>
                </label>
              ))}
              <p className="meta">
                {d.scen.baseline}: {lt(template.options[0]!.label, "en")} · {d.scen.chooseSeason}:{" "}
                {lt(SEASONS.find((s) => s.id === (seasonId || template.seasonId))?.name, "en")}
              </p>
            </fieldset>
          </div>
        )}

        {step === 1 && (
          <fieldset className="onb-fs surface surface-pad">
            <legend className="label">{d.scen.pickAlternatives}</legend>
            {alts.map((o) => (
              <label key={o.id} className="check">
                <input type="checkbox" checked={chosen.includes(o.id)} onChange={() => toggle(o.id)} />
                <span>
                  {lt(o.label, "en")}{" "}
                  {o.support === "assumed-yield" && <Status tone="warn">{d.scen.assumedYield}</Status>}
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {step === 2 && (
          <div className="surface surface-pad stack">
            <div className="form-grid">
              <label className="fld">
                <span className="label">{d.scen.limitCash} (₹)</span>
                <input className="input num" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} />
              </label>
              <label className="fld">
                <span className="label">{d.scen.limitWater} ({d.units.mm})</span>
                <input className="input num" inputMode="numeric" value={water} onChange={(e) => setWater(e.target.value.replace(/\D/g, ""))} />
              </label>
            </div>
            <details className="disclose">
              <summary>{d.scen.advanced}</summary>
              <ul className="bullets">{template.assumptions.map((a, i) => <li key={i}>{lt(a, "en")}</li>)}</ul>
            </details>
            <Notice tone="info" title={d.scen.missing}>{template.missing.map((m) => lt(m, "en")).join(" ")}</Notice>
          </div>
        )}

        {step === 3 && (
          <div className="surface surface-pad stack">
            <h3 className="label">{d.scen.reviewTitle}</h3>
            <ul className="row-list">
              {chosen.map((id) => {
                const o = alts.find((x) => x.id === id)!;
                const overCash = cashP !== null && o.cashNeed > cashP;
                const overWater = Number.isFinite(waterLimit) && o.waterMm > waterLimit;
                return (
                  <li key={id} className="row-item">
                    <span style={{ flex: 1 }}>
                      {lt(o.label, "en")}{" "}
                      <span className="meta num">· {d.scen.cash} {formatMoney(o.cashNeed, "en")} · {o.waterMm} {d.units.mm}</span>
                    </span>
                    {overCash && <Status tone="bad">{d.scen.byCash}</Status>}
                    {!overCash && overWater && <Status tone="bad">{d.scen.byWater}</Status>}
                    <TactileButton variant="quiet" size="sm" onClick={() => setChosen((c) => c.filter((x) => x !== id))}>
                      <X aria-hidden />{d.scen.remove}
                    </TactileButton>
                  </li>
                );
              })}
            </ul>
            <p className="meta">{d.scen.runNote}</p>
          </div>
        )}

        <div className="form-actions sticky-foot">
          {step < 3 ? (
            <TactileButton variant="primary" tactical onClick={next}>
              {d.common.continue}
            </TactileButton>
          ) : (
            <TactileButton variant="primary" tactical disabled={!chosen.length} onClick={runComparison}>
              {d.scen.run}
            </TactileButton>
          )}
          {step > 0 && (
            <TactileButton variant="secondary" onClick={() => go(step - 1)}>
              <ArrowLeft aria-hidden />{d.common.back}
            </TactileButton>
          )}
          <TactileButton variant="quiet" onClick={saveDraft}>
            {d.common.saveDraft}
          </TactileButton>
          <TactileButton variant="quiet" href="/app/farm/scenarios">
            {d.common.cancel}
          </TactileButton>
        </div>
      </div>
    </>
  );
}
