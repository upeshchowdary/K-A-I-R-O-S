"use client";
import { useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  GitCompareArrows,
  Landmark,
  Layers,
  LineChart,
  Map as MapIcon,
  MessageCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Sprout,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { useMotion } from "@/components/layout/Prefs";
import { Reveal, SmoothScroll, TactileButton } from "@/components/ui/MotionPrimitives";
import { TopographicFieldCanvas } from "@/components/three/TerrainCanvas";
import { useI18n, fmt } from "@/lib/i18n";
import { useMargin, useReportingSeason } from "@/lib/data";
import { formatMoney } from "@/lib/format";
import { FEATURE_GROUPS, FEATURE_ENTRY, ROUTE_BY_ID, type FeatureId } from "@/lib/route-map";
import { StoryFooter } from "./StoryFooter";
import "@/styles/story.css";

const ICON: Record<FeatureId, LucideIcon> = {
  F01: Sprout,
  F02: GitCompareArrows,
  F03: ShieldCheck,
  F04: LineChart,
  F05: Users,
  F06: BookOpen,
  F07: Wallet,
  F08: Layers,
  F09: MessageCircle,
  F10: ClipboardCheck,
  F11: Landmark,
  MAPS: MapIcon,
};

type GroupFilter = "all" | keyof typeof FEATURE_GROUPS;

export function FeaturesPage() {
  const { d, locale } = useI18n();
  const motionPref = useMotion();
  const [q, setQ] = useState("");
  const [activeGroup, setActiveGroup] = useState<GroupFilter>("all");
  const season = useReportingSeason();
  const m = useMargin(season).data!;

  const featureMeta = (f: FeatureId) => {
    if (f === "F09") {
      return {
        name: d.features.F09.name,
        long: d.features.F09.long,
        desc: "Ask in English by voice, text or photo with confirmed inputs before drafting.",
      };
    }
    return d.features[f];
  };

  const tryText = (f: FeatureId) => {
    if (f === "F07") return fmt(d.pub.try.F07, { rev: formatMoney(m.revenue, locale), net: formatMoney(m.net, locale) });
    if (f === "F09") return "Ask in English and confirm the amount KAIROS heard before anything is drafted.";
    return d.pub.try[f];
  };

  const hit = (f: FeatureId) => {
    const t = q.trim().toLowerCase();
    if (!t) return true;
    const meta = featureMeta(f);
    return [meta.name, meta.long, meta.desc, tryText(f), f].join(" ").toLowerCase().includes(t);
  };

  const groupKeys = Object.keys(FEATURE_GROUPS) as (keyof typeof FEATURE_GROUPS)[];
  const allGroups = groupKeys.map((g) => ({
    g,
    items: [...FEATURE_GROUPS[g], ...(g === "observe" ? (["MAPS"] as FeatureId[]) : [])].filter(hit),
  }));
  const visibleGroups = activeGroup === "all" ? allGroups : allGroups.filter((x) => x.g === activeGroup);
  const total = visibleGroups.reduce((a, x) => a + x.items.length, 0);
  const href = (f: FeatureId) => (f === "MAPS" ? "/app/maps" : ROUTE_BY_ID[FEATURE_ENTRY[f]].path);

  const filterTabs: { id: GroupFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: allGroups.reduce((a, x) => a + x.items.length, 0) },
    ...allGroups.map(({ g, items }) => ({ id: g, label: d.features.groups[g], count: items.length })),
  ];

  return (
    <div className="story pub">
      <SmoothScroll />
      <PublicHeader onDark />
      <main id="main">
        <section className="pub-hero pub-hero-forest">
          <TopographicFieldCanvas className="pub-hero-canvas" />
          <div className="pub-hero-scrim" aria-hidden />
          <div className="ch-in pub-hero-inner">
            <p className="eyebrow pub-hero-eyebrow">{d.pub.featuresEyebrow}</p>
            <h1 className="pub-h pub-h-light">{d.pub.featuresTitle}</h1>
            <p className="ch-body pub-body-light">{d.pub.featuresIntro}</p>

            <div className="pub-tools-dock">
              <div className="pub-tools">
                <label className="pub-search">
                  <Search aria-hidden width={19} />
                  <span className="sr-only">{d.pub.searchFeatures}</span>
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder={d.pub.searchFeatures}
                    aria-describedby="fs-h"
                  />
                  {q && (
                    <button
                      type="button"
                      className="pub-search-clear"
                      onClick={() => setQ("")}
                      aria-label="Clear search"
                    >
                      <X aria-hidden width={16} height={16} />
                    </button>
                  )}
                </label>

                <div role="tablist" aria-label="Filter capabilities by decision stage" className="pub-filter-pills">
                  {filterTabs.map((tab) => {
                    const selected = activeGroup === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        className="pub-filter-pill"
                        data-active={selected || undefined}
                        onClick={() => setActiveGroup(tab.id)}
                      >
                        {selected &&
                          (motionPref === "full" ? (
                            <motion.span
                              layoutId="feat-filter-pill"
                              className="pub-filter-bg"
                              transition={{ type: "spring", stiffness: 420, damping: 32 }}
                            />
                          ) : (
                            <span className="pub-filter-bg" />
                          ))}
                        <span className="pub-filter-label">
                          {tab.label}
                          <span className="pub-filter-count num">{tab.count}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <p id="fs-h" className="meta pub-search-hint">
                {d.pub.searchHint} · <span role="status" className="num">{total} shown</span>
              </p>
            </div>
          </div>
        </section>

        <div className="ch-in pub-body">
          {total === 0 && (
            <div className="notice notice-none" role="status">
              <div className="notice-body">
                <p style={{ margin: 0, fontWeight: 650 }}>{d.pub.noMatch}</p>
              </div>
              <TactileButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setQ("");
                  setActiveGroup("all");
                }}
              >
                Reset filters
              </TactileButton>
            </div>
          )}

          {visibleGroups
            .filter((x) => x.items.length > 0)
            .map(({ g, items }, gi) => (
              <section key={g} id={`g-${g}`} className="fgroup" aria-labelledby={`gh-${g}`}>
                <div className="fgroup-side">
                  <p className="ch-num">
                    <span>{String(gi + 1).padStart(2, "0")}</span>
                    <span className="ch-eyebrow">{items.length} {items.length === 1 ? "capability" : "capabilities"}</span>
                  </p>
                  <h2 id={`gh-${g}`} className="fgroup-h">
                    {d.features.groups[g]}
                  </h2>
                  <p className="meta">{d.pub.groupIntro[g]}</p>
                </div>
                <ol className="flist">
                  {items.map((f, idx) => {
                    const I = ICON[f];
                    const meta = featureMeta(f);
                    return (
                      <li key={f}>
                        <Reveal delay={Math.min(idx * 0.04, 0.16)} y={12} className="fitem">
                          <span className="fitem-ico">
                            <I aria-hidden />
                          </span>
                          <div className="fitem-main">
                            <div className="fitem-top">
                              <span className="fitem-code mono">{f}</span>
                              <p className="fitem-long">{meta.long}</p>
                            </div>
                            <h3 className="fitem-h">{meta.name}</h3>
                            <p className="fitem-d">{meta.desc}</p>
                            <p className="fitem-try">
                              <span>{d.pub.tryIt}</span>
                              {tryText(f)}
                            </p>
                          </div>
                          <TactileButton
                            href={href(f)}
                            variant="secondary"
                            size="sm"
                            className="fitem-go"
                            ariaLabel={`${d.pub.open}: ${meta.name}`}
                          >
                            {d.pub.open}
                            <ArrowRight className="btn-arrow" aria-hidden width={16} height={16} />
                          </TactileButton>
                        </Reveal>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}

          <Reveal y={14}>
            <section className="pub-cta pub-cta-card">
              <p className="eyebrow">Ready to explore</p>
              <h2 className="ch-title" style={{ fontSize: "clamp(30px,3.2vw,46px)", marginTop: 8 }}>
                {d.pub.ctaTitle}
              </h2>
              <p className="ch-body" style={{ marginTop: 12, marginBottom: 24 }}>
                Configure your sample farm profile and engine tier, or step inside the 4K Monsoon Cinema story.
              </p>
              <div className="card-ctas">
                <TactileButton href="/demo/start" variant="primary" size="lg" magnetic tactical>
                  {d.nav.openDemo}
                  <ArrowRight className="btn-arrow" aria-hidden />
                </TactileButton>
                <TactileButton href="/preview/story" variant="secondary" size="lg" magnetic>
                  <Sparkles aria-hidden width={17} height={17} />
                  4K Monsoon Cinema
                </TactileButton>
                <TactileButton href="/" variant="quiet" size="lg">
                  {d.nav.backToOverview}
                </TactileButton>
              </div>
            </section>
          </Reveal>
        </div>
      </main>
      <StoryFooter />
    </div>
  );
}
