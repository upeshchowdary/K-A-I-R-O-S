"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Cpu,
  Droplets,
  Layers,
  MapPin,
  Sparkles,
  Sprout,
  Wind,
} from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { useMotion } from "@/components/layout/Prefs";
import { SmoothScroll, TactileButton } from "@/components/ui/MotionPrimitives";
import { sampleSelection, useCatalog } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { useDemo, useHydrated, type MotionPref, type QualityPref } from "@/lib/store";
import "@/styles/story.css";

const ACRE_TO_HA = 0.40468564224;

const MOTION_TIERS: {
  id: MotionPref;
  title: string;
  tag: string;
  desc: string;
}[] = [
  {
    id: "full",
    title: "Full Motion Engine",
    tag: "Recommended",
    desc: "Smooth Lenis scrolling, GSAP timelines, and magnetic tactile transitions.",
  },
  {
    id: "reduced",
    title: "Reduced Motion",
    tag: "Balanced",
    desc: "Subtle opacity transitions without continuous scroll-linked travel or parallax.",
  },
  {
    id: "off",
    title: "Static / Off",
    tag: "Instant",
    desc: "Zero decorative motion; immediate state shifts for focus and battery savings.",
  },
];

const SHADER_TIERS: {
  id: QualityPref;
  title: string;
  tag: string;
  desc: string;
}[] = [
  {
    id: "high",
    title: "High · 3D WebGL Shaders",
    tag: "GPU Accelerated",
    desc: "Full topographic elevation shaders, 3D field extrusion, and orbital decision scenes.",
  },
  {
    id: "auto",
    title: "Auto · Adaptive Tier",
    tag: "Device Aware",
    desc: "Automatically calibrates WebGL resolution and shader passes to your hardware.",
  },
  {
    id: "light",
    title: "Lightweight · 2D Vector",
    tag: "Zero WebGL",
    desc: "Crisp 2D field boundaries, SVG charts, and still editorial plates without 3D shaders.",
  },
];

export default function DemoStart() {
  const { FARMS, FIELDS, SEASONS } = useCatalog();
  const router = useRouter();
  const hydrated = useHydrated();
  const st = useDemo();
  const motion = useMotion();
  const [step, setStep] = useState<0 | 1>(0);
  const headRef = useRef<HTMLHeadingElement>(null);

  const go = (next: 0 | 1) => {
    setStep(next);
    requestAnimationFrame(() => headRef.current?.focus());
  };

  const enter = () => {
    st.set("onboarded", true);
    router.push("/app/today");
  };

  const farmProfiles = useMemo(
    () =>
      FARMS.map((f) => {
        const fields = FIELDS.filter((fld) => f.fieldIds.includes(fld.id));
        const totalAcres = fields.reduce((acc, fld) => acc + fld.areaAcres, 0);
        const totalHa = totalAcres * ACRE_TO_HA;
        const crops = Array.from(
          new Set(fields.map((fld) => fld.crop?.en).filter((x): x is string => Boolean(x))),
        );
        const irrigations = Array.from(
          new Set(fields.map((fld) => fld.irrigation?.en).filter((x): x is string => Boolean(x))),
        );
        const seasons = SEASONS.filter((s) => s.farmId === f.id);
        const activeSeason = seasons.find((s) => s.status === "active") ?? seasons[0] ?? null;
        const kindLabel =
          f.kind === "main"
            ? "Primary Sample"
            : f.kind === "small"
              ? "Smallholder Plot"
              : "Empty State";
        const summaryNote =
          f.kind === "main"
            ? "Complete paddy telemetry, NDVI series, double-entry ledger, and mandi forecasts."
            : f.kind === "small"
              ? "Single rainfed groundnut parcel demonstrating sparse-data handling."
              : "Blank farm profile with zero fields to test initial onboarding and empty states.";
        return {
          farm: f,
          fields,
          totalAcres,
          totalHa,
          cropLabel: crops.length ? crops.join(", ") : "No crop planted",
          irrigationLabel: irrigations.length ? irrigations[0]! : "Not recorded",
          activeSeason,
          kindLabel,
          summaryNote,
        };
      }),
    [FARMS, FIELDS, SEASONS],
  );

  const selectedProfile =
    farmProfiles.find((p) => p.farm.id === st.farmId) ?? farmProfiles[0]!;

  const selectFarm = (farmId: string) => {
    const farmSeasons = SEASONS.filter((s) => s.farmId === farmId);
    const preferredSeason =
      farmSeasons.find((s) => s.status === "active")?.id ?? farmSeasons[0]?.id ?? "";
    st.set("farmId", farmId);
    st.set("seasonId", preferredSeason);
  };

  const stepTitles = ["Select Farm Profile", "Engine Motion & 3D Shader Tier"] as const;
  const stepBodies = [
    "Choose an illustrative farm profile to seed your local workspace. All records remain strictly in this browser.",
    "Calibrate animation physics and WebGL shader fidelity before entering the workspace.",
  ] as const;

  return (
    <div className="story pub">
      <SmoothScroll />
      <PublicHeader />
      <main id="main" className="onb-stage">
        <div className="ch-in">
          <div className="onb-shell">
            <header className="onb-header">
              <div className="onb-header-top">
                <p className="eyebrow" style={{ margin: 0 }}>
                  Workspace Configurator · Local Demo
                </p>
                <span className="onb-step-pill num">Step {step + 1} of 2</span>
              </div>

              <ol className="onb-progress" aria-label={`Step ${step + 1} of 2`}>
                {stepTitles.map((title, idx) => {
                  const state = idx < step ? "done" : idx === step ? "current" : "todo";
                  return (
                    <li
                      key={title}
                      className="onb-progress-item"
                      data-state={state}
                      aria-current={idx === step ? "step" : undefined}
                    >
                      <span className="onb-progress-num">
                        {idx < step ? <Check aria-hidden width={15} height={15} /> : `0${idx + 1}`}
                      </span>
                      <span className="onb-progress-label">{title}</span>
                    </li>
                  );
                })}
              </ol>

              <h1 ref={headRef} tabIndex={-1} className="onb-title">
                {stepTitles[step]}
              </h1>
              <p className="ch-body" style={{ fontSize: 17, margin: 0, maxWidth: "60ch" }}>
                {stepBodies[step]}
              </p>
            </header>

            {step === 0 && (
              <section aria-label="Select farm profile">
                <div role="radiogroup" aria-label="Farm profile" className="onb-farm-grid">
                  {farmProfiles.map((p) => {
                    const checked = hydrated ? st.farmId === p.farm.id : p.farm.kind === "main";
                    return (
                      <label
                        key={p.farm.id}
                        className="onb-farm-card"
                        data-checked={checked || undefined}
                      >
                        <input
                          type="radio"
                          name="farmProfile"
                          className="sr-only"
                          checked={checked}
                          onChange={() => selectFarm(p.farm.id)}
                        />
                        <div className="onb-farm-top">
                          <span className="onb-kind-badge">{p.kindLabel}</span>
                          <span className="onb-radio-mark" aria-hidden>
                            {checked && <Check width={14} height={14} />}
                          </span>
                        </div>
                        <h2 className="onb-farm-name">{lt(p.farm.name, "en")}</h2>
                        <p className="onb-farm-loc">
                          <MapPin aria-hidden width={14} height={14} />
                          <span>
                            {lt(p.farm.district, "en")} · {lt(p.farm.village, "en")}
                          </span>
                        </p>
                        <p className="meta" style={{ margin: "0 0 16px" }}>
                          {p.summaryNote}
                        </p>

                        <dl className="onb-farm-specs">
                          <div>
                            <dt>Area</dt>
                            <dd className="num">
                              {p.totalAcres.toFixed(2)} ac · {p.totalHa.toFixed(2)} ha
                            </dd>
                          </div>
                          <div>
                            <dt>Crop</dt>
                            <dd>{p.cropLabel}</dd>
                          </div>
                          <div>
                            <dt>Irrigation</dt>
                            <dd>{p.irrigationLabel}</dd>
                          </div>
                          <div>
                            <dt>Fields</dt>
                            <dd className="num">
                              {p.fields.length} {p.fields.length === 1 ? "field" : "fields"}
                            </dd>
                          </div>
                        </dl>
                      </label>
                    );
                  })}
                </div>

                {/* Summary metrics bar for selected profile */}
                <div className="onb-summary" aria-label="Selected profile summary">
                  <div className="onb-summary-item">
                    <span className="onb-summary-k">
                      <Layers aria-hidden width={15} height={15} /> Active Farm
                    </span>
                    <strong className="onb-summary-v">{lt(selectedProfile.farm.name, "en")}</strong>
                  </div>
                  <div className="onb-summary-item">
                    <span className="onb-summary-k">
                      <Sprout aria-hidden width={15} height={15} /> Total Area
                    </span>
                    <strong className="onb-summary-v num">
                      {selectedProfile.totalAcres.toFixed(2)} acres ({selectedProfile.fields.length}{" "}
                      {selectedProfile.fields.length === 1 ? "field" : "fields"})
                    </strong>
                  </div>
                  <div className="onb-summary-item">
                    <span className="onb-summary-k">
                      <Droplets aria-hidden width={15} height={15} /> Season &amp; Water
                    </span>
                    <strong className="onb-summary-v">
                      {selectedProfile.activeSeason
                        ? lt(selectedProfile.activeSeason.name, "en")
                        : "No active season"}{" "}
                      · {selectedProfile.irrigationLabel}
                    </strong>
                  </div>
                </div>
              </section>
            )}

            {step === 1 && (
              <section aria-label="Engine motion and 3D shader settings" className="onb-step2">
                <div className="onb-tier-section">
                  <div className="onb-tier-head">
                    <Wind aria-hidden width={18} height={18} />
                    <div>
                      <h2 className="onb-tier-title">Motion Engine</h2>
                      <p className="meta" style={{ margin: 0 }}>
                        Controls Lenis smooth scrolling, GSAP timelines, and magnetic interactions.
                      </p>
                    </div>
                  </div>
                  <div role="radiogroup" aria-label="Motion Engine" className="onb-tier-grid">
                    {MOTION_TIERS.map((tier) => {
                      const checked = motion === tier.id;
                      return (
                        <label
                          key={tier.id}
                          className="onb-tier-card"
                          data-checked={checked || undefined}
                        >
                          <input
                            type="radio"
                            name="motionTier"
                            className="sr-only"
                            checked={checked}
                            onChange={() => st.set("motion", tier.id)}
                          />
                          <div className="onb-farm-top">
                            <span className="onb-kind-badge">{tier.tag}</span>
                            <span className="onb-radio-mark" aria-hidden>
                              {checked && <Check width={14} height={14} />}
                            </span>
                          </div>
                          <h3 className="onb-tier-name">{tier.title}</h3>
                          <p className="meta" style={{ margin: 0 }}>
                            {tier.desc}
                          </p>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="onb-tier-section">
                  <div className="onb-tier-head">
                    <Cpu aria-hidden width={18} height={18} />
                    <div>
                      <h2 className="onb-tier-title">3D Shader Tier</h2>
                      <p className="meta" style={{ margin: 0 }}>
                        Controls Three.js WebGL terrain extrusion, orbital scenes, and 4K cinema shaders.
                      </p>
                    </div>
                  </div>
                  <div role="radiogroup" aria-label="3D Shader Tier" className="onb-tier-grid">
                    {SHADER_TIERS.map((tier) => {
                      const checked = hydrated ? st.quality === tier.id : tier.id === "auto";
                      return (
                        <label
                          key={tier.id}
                          className="onb-tier-card"
                          data-checked={checked || undefined}
                        >
                          <input
                            type="radio"
                            name="shaderTier"
                            className="sr-only"
                            checked={checked}
                            onChange={() => st.set("quality", tier.id)}
                          />
                          <div className="onb-farm-top">
                            <span className="onb-kind-badge">{tier.tag}</span>
                            <span className="onb-radio-mark" aria-hidden>
                              {checked && <Check width={14} height={14} />}
                            </span>
                          </div>
                          <h3 className="onb-tier-name">{tier.title}</h3>
                          <p className="meta" style={{ margin: 0 }}>
                            {tier.desc}
                          </p>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="onb-text-row">
                  <div>
                    <p className="label" style={{ margin: 0 }}>Display Text Scale</p>
                    <p className="meta" style={{ margin: 0 }}>Adjust workspace base typography scale.</p>
                  </div>
                  <div className="seg" role="radiogroup" aria-label="Display Text Scale">
                    {(["normal", "large"] as const).map((sz) => (
                      <label key={sz} className="seg-opt">
                        <input
                          type="radio"
                          name="textScale"
                          checked={(hydrated ? st.fontSize : "normal") === sz}
                          onChange={() => st.set("fontSize", sz)}
                        />
                        <span>{sz === "normal" ? "Standard" : "Large"}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </section>
            )}

            <footer className="onb-footer">
              <div className="onb-actions-row">
                {step === 1 && (
                  <TactileButton variant="secondary" size="lg" onClick={() => go(0)}>
                    <ArrowLeft aria-hidden width={17} height={17} />
                    Back to Farm Profile
                  </TactileButton>
                )}

                {step === 0 ? (
                  <TactileButton variant="primary" size="lg" magnetic onClick={() => go(1)}>
                    Continue to Engine Tier
                    <ArrowRight className="btn-arrow" aria-hidden />
                  </TactileButton>
                ) : (
                  <TactileButton variant="primary" size="lg" magnetic tactical onClick={enter}>
                    <Sparkles aria-hidden width={17} height={17} />
                    Enter KAIROS Workspace
                    <ArrowRight className="btn-arrow" aria-hidden />
                  </TactileButton>
                )}
              </div>

              <div className="onb-utility-links">
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => {
                    const sel = sampleSelection();
                    st.set("farmId", sel.farmId);
                    st.set("seasonId", sel.seasonId);
                    enter();
                  }}
                >
                  Use sample farm &amp; enter
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={enter}>
                  Skip to workspace
                </button>
                <Link className="btn btn-quiet btn-sm" href="/app/more/settings">
                  Reset demo data
                </Link>
              </div>
            </footer>
          </div>
        </div>
      </main>
    </div>
  );
}
