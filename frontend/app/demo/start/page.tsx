"use client";
import Link from "next/link";
import { sampleSelection, useCatalog } from "@/lib/data";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { LOCALES } from "@/lib/i18n/types";
import { useDemo, useHydrated, type MotionPref } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { useMotion } from "@/components/layout/Prefs";

export default function DemoStart() {
  const { FARMS, SEASONS } = useCatalog();
  const { d, locale, setLocale } = useI18n();
  const router = useRouter();
  const hydrated = useHydrated();
  const st = useDemo();
  const motion = useMotion();
  const [step, setStep] = useState(0);
  const head = useRef<HTMLHeadingElement>(null);
  const total = 3;
  const go = (n: number) => { setStep(n); requestAnimationFrame(() => head.current?.focus()); };
  const enter = () => { st.set("onboarded", true); router.push("/app/today"); };
  const farmDesc: Record<string, string> = { main: d.onboarding.farmMain, small: d.onboarding.farmSmall, empty: d.onboarding.farmEmpty };
  const titles = [d.onboarding.langTitle, d.onboarding.farmTitle, d.onboarding.prefsTitle];
  const bodies = [d.onboarding.langBody, d.onboarding.farmBody, d.onboarding.prefsBody];

  return (
    <>
      <PublicHeader />
      <main id="main" className="onb wrap">
        <div className="onb-card">
          <p className="eyebrow">{d.common.demoBadge}</p>
          <ol className="onb-steps" aria-label={fmt(d.onboarding.step, { n: step + 1, total })}>
            {titles.map((t, i) => <li key={i} data-state={i < step ? "done" : i === step ? "current" : "todo"} aria-current={i === step ? "step" : undefined}>{i < step ? <Check aria-hidden /> : <span>{i + 1}</span>}<span className="sr-only">{t}</span></li>)}
          </ol>
          <p className="meta" style={{ margin: "12px 0 0" }}>{fmt(d.onboarding.step, { n: step + 1, total })}</p>
          <h1 ref={head} tabIndex={-1} className="onb-h">{titles[step]}</h1>
          <p className="meta" style={{ fontSize: 16, margin: "0 0 20px" }}>{bodies[step]}</p>

          {step === 0 && (
            <div role="radiogroup" aria-label={d.onboarding.langTitle} className="onb-options">
              {LOCALES.map((l) => (
                <label key={l} className="onb-opt" data-checked={locale === l || undefined}>
                  <input type="radio" name="lang" checked={locale === l} onChange={() => setLocale(l)} />
                  <span className="onb-opt-t" lang={l}>{d.locales[l]}</span>
                </label>
              ))}
            </div>
          )}
          {step === 1 && hydrated && (
            <div role="radiogroup" aria-label={d.onboarding.farmTitle} className="onb-options">
              {FARMS.map((f) => (
                <label key={f.id} className="onb-opt" data-checked={st.farmId === f.id || undefined}>
                  <input type="radio" name="farm" checked={st.farmId === f.id} onChange={() => { st.set("farmId", f.id); st.set("seasonId", SEASONS.find((s) => s.farmId === f.id)?.id ?? ""); }} />
                  <span><span className="onb-opt-t">{lt(f.name, locale)}</span><span className="meta" style={{ display: "block" }}>{farmDesc[f.kind]}</span></span>
                </label>
              ))}
            </div>
          )}
          {step === 2 && hydrated && (
            <div className="stack">
              <fieldset className="onb-fs"><legend className="label">{d.prefs.textSize}</legend>
                <div className="seg">{(["normal", "large"] as const).map((v) => <label key={v} className="seg-opt"><input type="radio" name="fs" checked={st.fontSize === v} onChange={() => st.set("fontSize", v)} /><span>{v === "normal" ? d.prefs.textNormal : d.prefs.textLarge}</span></label>)}</div>
              </fieldset>
              <fieldset className="onb-fs"><legend className="label">{d.prefs.motion}</legend>
                <div className="seg">{(["full", "reduced", "off"] as MotionPref[]).map((v) => <label key={v} className="seg-opt"><input type="radio" name="mo" checked={motion === v} onChange={() => st.set("motion", v)} /><span>{v === "full" ? d.prefs.motionFull : v === "reduced" ? d.prefs.motionReduced : d.prefs.motionOff}</span></label>)}</div>
              </fieldset>
            </div>
          )}

          <div className="onb-actions">
            {step > 0 && <button type="button" className="btn btn-secondary" onClick={() => go(step - 1)}><ArrowLeft aria-hidden />{d.common.back}</button>}
            {step < total - 1
              ? <button type="button" className="btn btn-primary" onClick={() => go(step + 1)}>{d.common.continue}</button>
              : <button type="button" className="btn btn-primary" onClick={enter}>{d.onboarding.enterDemo}</button>}
          </div>
          <div className="onb-secondary">
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => { const sel = sampleSelection(); st.set("farmId", sel.farmId); st.set("seasonId", sel.seasonId); enter(); }}>{d.onboarding.useSample}</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={enter}>{d.onboarding.skip}</button>
            <Link className="btn btn-quiet btn-sm" href="/app/more/settings">{d.onboarding.resetLink}</Link>
          </div>
        </div>
      </main>
    </>
  );
}
