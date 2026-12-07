"use client";
import Link from "next/link";
import { Check, Minus } from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { useI18n } from "@/lib/i18n";
import { Contour } from "./Chapters";
import { StoryFooter } from "./StoryFooter";
import "@/styles/story.css";

/** Ten-step decision loop drawn as a ring; "Approve" (the farmer) is the gold hinge. Decorative — the <ol> carries the content. */
function LoopRing({ steps }: { steps: readonly (readonly [string, string])[] }) {
  const R = 168, C = 220;
  return (
    <svg viewBox="-84 0 608 440" className="loop-ring" aria-hidden>
      <circle cx={C} cy={C} r={R} fill="none" stroke="var(--border)" strokeWidth={2} />
      <circle cx={C} cy={C} r={R} fill="none" stroke="var(--brand-700)" strokeWidth={2.5} strokeDasharray="6 10" className="loop-flow" />
      {steps.map(([label], i) => {
        const a = -Math.PI / 2 + (i / steps.length) * Math.PI * 2;
        const x = C + Math.cos(a) * R, y = C + Math.sin(a) * R;
        const lx = C + Math.cos(a) * (R + 34), ly = C + Math.sin(a) * (R + 34);
        const key = i === 5;
        return (
          <g key={label}>
            <circle cx={x} cy={y} r={key ? 13 : 8} fill={key ? "var(--gold)" : "var(--paper)"} stroke={key ? "var(--gold-ink)" : "var(--brand-800)"} strokeWidth={2.5} />
            <text x={lx} y={ly} textAnchor={Math.abs(Math.cos(a)) < 0.2 ? "middle" : Math.cos(a) > 0 ? "start" : "end"} dominantBaseline="middle"
              style={{ font: `${key ? 800 : 650} 14px var(--font-ui)`, fill: key ? "var(--gold-ink)" : "var(--ink)" }}>{label}</text>
          </g>
        );
      })}
      <text x={C} y={C - 8} textAnchor="middle" style={{ font: "400 30px var(--font-display)", fill: "var(--brand-950)" }}>kairos</text>
      <text x={C} y={C + 20} textAnchor="middle" style={{ font: "650 12px var(--font-ui)", fill: "var(--ink-muted)", letterSpacing: ".12em" }}>καιρός</text>
    </svg>
  );
}

export function AboutPage() {
  const { d } = useI18n();
  const p = d.pub;
  return (
    <div className="story pub">
      <PublicHeader />
      <main id="main">
        <section className="pub-hero">
          <div className="ch-in">
            <p className="eyebrow">{p.aboutEyebrow}</p>
            <h1 className="pub-h">{p.aboutTitle}</h1>
            <p className="ch-body" style={{ maxWidth: "58ch" }}>{p.aboutIntro}</p>
          </div>
          <Contour />
        </section>
        <section className="ch-in about-loop" aria-labelledby="loop-h">
          <div>
            <h2 id="loop-h" className="ch-title" style={{ fontSize: "clamp(30px,3.4vw,50px)" }}>{p.loopTitle}</h2>
            <p className="ch-body">{p.loopIntro}</p>
            <ol className="loop-list">{p.loop.map(([k, v], i) => <li key={k} data-key={i === 5 || undefined}><b>{k}</b><span>{v}</span></li>)}</ol>
          </div>
          <LoopRing steps={p.loop} />
        </section>
        <section className="about-scope" aria-label={`${p.isTitle} / ${p.isntTitle}`}>
          <div className="ch-in about-cols">
            <div><h2 className="about-h">{p.isTitle}</h2><ul className="about-ul">{p.is.map((x) => <li key={x}><Check aria-hidden />{x}</li>)}</ul></div>
            <div><h2 className="about-h">{p.isntTitle}</h2><ul className="about-ul about-ul-no">{p.isnt.map((x) => <li key={x}><Minus aria-hidden />{x}</li>)}</ul></div>
          </div>
        </section>
        <section className="ch-in about-two">
          <div><h2 className="about-h">{p.evidenceTitle}</h2><ul className="bullets about-bul">{p.evidence.map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div><h2 className="about-h">{p.privacyTitle}</h2><p className="ch-body" style={{ fontSize: 17 }}>{p.privacy}</p></div>
        </section>
        <section className="about-cta">
          <div className="ch-in">
            <h2 className="ch-title" style={{ color: "var(--warm-paper)", fontSize: "clamp(32px,3.6vw,54px)" }}>{p.ctaTitle}</h2>
            <div className="card-ctas"><Link className="btn btn-lg about-cta-primary" href="/demo/start">{d.nav.openDemo}</Link><Link className="btn btn-lg about-cta-secondary" href="/features">{d.nav.features}</Link></div>
          </div>
        </section>
      </main>
      <StoryFooter />
    </div>
  );
}
