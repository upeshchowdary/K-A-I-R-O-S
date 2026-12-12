"use client";
import { useState } from "react";
import { ArrowRight, Check, Lock, Minus, Scale, ShieldCheck } from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { CountUp, Reveal, SmoothScroll, TactileButton } from "@/components/ui/MotionPrimitives";
import { DecisionLoopCanvas } from "@/components/three/TerrainCanvas";
import { useI18n } from "@/lib/i18n";
import { Contour } from "./Chapters";
import { StoryFooter } from "./StoryFooter";
import "@/styles/story.css";

const ORBITAL_STAGES = [
  {
    id: "observe",
    label: "Observe",
    color: "#114b2b",
    stepIndices: [0, 1],
    summary: "Fields, weather, soil, and satellite proxies — each stamped with source, date, and freshness checks.",
  },
  {
    id: "decide",
    label: "Decide",
    color: "#19647e",
    stepIndices: [2, 3, 4],
    summary: "Range-based price and margin projections compared against real cash, water, and labour constraints.",
  },
  {
    id: "act",
    label: "Act",
    color: "#c48b28",
    stepIndices: [5, 6],
    summary: "Explicit farmer approval of exact terms before any action. Zero silent orders, payments, or doses.",
  },
  {
    id: "verify",
    label: "Verify",
    color: "#266d45",
    stepIndices: [7, 8, 9],
    summary: "Receipts reconciled against approved terms; verified actuals separated strictly from estimates.",
  },
] as const;

export function AboutPage() {
  const { d } = useI18n();
  const p = d.pub;
  const [stage, setStage] = useState(0);
  const activeMeta = ORBITAL_STAGES[stage] ?? ORBITAL_STAGES[0];

  const isItems = [
    p.is[0],
    p.is[1],
    "English-first interface with large touch targets, tabular numerals, and readable contrast.",
  ];

  return (
    <div className="story pub">
      <SmoothScroll />
      <PublicHeader />
      <main id="main">
        <section className="pub-hero">
          <div className="ch-in">
            <p className="eyebrow">{p.aboutEyebrow}</p>
            <h1 className="pub-h">{p.aboutTitle}</h1>
            <p className="ch-body" style={{ maxWidth: "58ch" }}>
              {p.aboutIntro}
            </p>
          </div>
          <Contour />
        </section>

        {/* Capabilities & invariants strip */}
        <section className="ch-in about-metrics-wrap" aria-label="Platform scope metrics">
          <Reveal className="about-metrics">
            <div className="about-metric-card">
              <p className="about-metric-val">
                <CountUp to={11} />
              </p>
              <p className="about-metric-k">Capabilities</p>
              <p className="meta">From living field twin and mandi ranges to double-entry ledger attribution.</p>
            </div>
            <div className="about-metric-card">
              <p className="about-metric-val">
                <CountUp to={4} />
              </p>
              <p className="about-metric-k">Regional markets</p>
              <p className="meta">Observed modal prices, arrivals, and 7-to-14 day forecast intervals kept separate.</p>
            </div>
            <div className="about-metric-card">
              <p className="about-metric-val">
                <CountUp to={0} />
              </p>
              <p className="about-metric-k">Silent executions</p>
              <p className="meta">Every commitment requires explicit review and approval of exact terms.</p>
            </div>
          </Reveal>
        </section>

        {/* Interactive 3D orbital decision loop */}
        <section className="ch-in about-loop" aria-labelledby="loop-h">
          <div>
            <p className="eyebrow" style={{ marginBottom: 8 }}>Architecture</p>
            <h2 id="loop-h" className="ch-title" style={{ fontSize: "clamp(30px,3.4vw,50px)" }}>
              {p.loopTitle}
            </h2>
            <p className="ch-body" style={{ marginTop: 14 }}>
              {p.loopIntro}
            </p>

            <div className="about-stage-pills" role="tablist" aria-label="Decision loop stages">
              {ORBITAL_STAGES.map((s, idx) => {
                const selected = stage === idx;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className="about-stage-pill"
                    data-active={selected || undefined}
                    onMouseEnter={() => setStage(idx)}
                    onFocus={() => setStage(idx)}
                    onClick={() => setStage(idx)}
                  >
                    <span className="about-stage-dot" style={{ background: s.color }} aria-hidden />
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>

            <ol className="loop-list">
              {p.loop.map(([k, v], i) => {
                const inStage = (activeMeta.stepIndices as readonly number[]).includes(i);
                return (
                  <li
                    key={k}
                    data-key={i === 5 || undefined}
                    data-active={inStage || undefined}
                  >
                    <b>{k}</b>
                    <span>{v}</span>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="about-3d-stage">
            <div className="about-3d-head">
              <span className="eyebrow">Orbital Model · 4 Phases</span>
              <span className="mono about-3d-code">kairos / καιρός</span>
            </div>
            <div className="about-3d-viewport">
              <DecisionLoopCanvas activeStage={stage} className="about-3d-canvas" />
              <div className="about-3d-rings" aria-hidden />
            </div>
            <div className="about-3d-foot" role="status">
              <div className="about-3d-badge">
                <span className="about-stage-dot" style={{ background: activeMeta.color }} aria-hidden />
                <strong>{activeMeta.label}</strong>
              </div>
              <p className="meta" style={{ margin: 0 }}>{activeMeta.summary}</p>
            </div>
          </div>
        </section>

        {/* Scope boundary cards */}
        <section className="about-scope" aria-label={`${p.isTitle} / ${p.isntTitle}`}>
          <div className="ch-in about-cards-grid">
            <Reveal className="about-card">
              <div className="about-card-head">
                <span className="about-card-ico about-card-ico-ok"><Check aria-hidden width={18} height={18} /></span>
                <h2 className="about-h" style={{ margin: 0 }}>{p.isTitle}</h2>
              </div>
              <ul className="about-ul">
                {isItems.map((x) => (
                  <li key={x}>
                    <Check aria-hidden />
                    <span>{x}</span>
                  </li>
                ))}
              </ul>
            </Reveal>

            <Reveal delay={0.08} className="about-card">
              <div className="about-card-head">
                <span className="about-card-ico about-card-ico-no"><Minus aria-hidden width={18} height={18} /></span>
                <h2 className="about-h" style={{ margin: 0 }}>{p.isntTitle}</h2>
              </div>
              <ul className="about-ul about-ul-no">
                {p.isnt.map((x) => (
                  <li key={x}>
                    <Minus aria-hidden />
                    <span>{x}</span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
        </section>

        {/* Principled trust & methodology cards */}
        <section className="ch-in about-two" aria-label="Trust and methodology">
          <Reveal className="about-card">
            <div className="about-card-head">
              <span className="about-card-ico about-card-ico-ok"><Scale aria-hidden width={18} height={18} /></span>
              <h2 className="about-h" style={{ margin: 0 }}>{p.evidenceTitle}</h2>
            </div>
            <ul className="bullets about-bul">
              {p.evidence.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </Reveal>

          <Reveal delay={0.08} className="about-card about-card-stack">
            <div>
              <div className="about-card-head">
                <span className="about-card-ico about-card-ico-ok"><Lock aria-hidden width={18} height={18} /></span>
                <h2 className="about-h" style={{ margin: 0 }}>{p.privacyTitle}</h2>
              </div>
              <p className="ch-body" style={{ fontSize: 17, marginBottom: 18 }}>
                {p.privacy}
              </p>
            </div>
            <div className="about-trust-callout">
              <ShieldCheck aria-hidden width={18} height={18} />
              <span>All ledger entries, drafts, and farm selections stay in local browser storage until reset.</span>
            </div>
          </Reveal>
        </section>

        <section className="about-cta">
          <div className="ch-in">
            <h2 className="ch-title" style={{ color: "var(--warm-paper)", fontSize: "clamp(32px,3.6vw,54px)" }}>
              {p.ctaTitle}
            </h2>
            <div className="card-ctas">
              <TactileButton href="/demo/start" variant="primary" size="lg" magnetic tactical className="about-cta-primary">
                {d.nav.openDemo}
                <ArrowRight className="btn-arrow" aria-hidden />
              </TactileButton>
              <TactileButton href="/features" variant="secondary" size="lg" magnetic className="about-cta-secondary">
                {d.nav.features}
              </TactileButton>
            </div>
          </div>
        </section>
      </main>
      <StoryFooter />
    </div>
  );
}
