"use client";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight, BookOpen, ClipboardCheck, GitCompareArrows, Landmark, Layers, LineChart, Map as MapIcon, MessageCircle, Search, ShieldCheck, Sprout, Users, Wallet, type LucideIcon,
} from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useMargin, useReportingSeason } from "@/lib/data";
import { formatMoney } from "@/lib/format";
import { FEATURE_GROUPS, FEATURE_ENTRY, ROUTE_BY_ID, type FeatureId } from "@/lib/route-map";
import { Contour } from "./Chapters";
import { StoryFooter } from "./StoryFooter";
import "@/styles/story.css";

const ICON: Record<FeatureId, LucideIcon> = {
  F01: Sprout, F02: GitCompareArrows, F03: ShieldCheck, F04: LineChart, F05: Users, F06: BookOpen, F07: Wallet, F08: Layers, F09: MessageCircle, F10: ClipboardCheck, F11: Landmark, MAPS: MapIcon,
};

export function FeaturesPage() {
  const { d, locale } = useI18n();
  const [q, setQ] = useState("");
  const season = useReportingSeason();
  const m = useMargin(season).data!;
  const tryText = (f: FeatureId) => (f === "F07" ? fmt(d.pub.try.F07, { rev: formatMoney(m.revenue, locale), net: formatMoney(m.net, locale) }) : d.pub.try[f]);
  const hit = (f: FeatureId) => {
    const t = q.trim().toLowerCase();
    if (!t) return true;
    return [d.features[f].name, d.features[f].long, d.features[f].desc, tryText(f)].join(" ").toLowerCase().includes(t);
  };
  const groups = (Object.keys(FEATURE_GROUPS) as (keyof typeof FEATURE_GROUPS)[]).map((g) => ({ g, items: [...FEATURE_GROUPS[g], ...(g === "observe" ? (["MAPS"] as FeatureId[]) : [])].filter(hit) }));
  const total = groups.reduce((a, x) => a + x.items.length, 0);
  const href = (f: FeatureId) => (f === "MAPS" ? "/app/maps" : ROUTE_BY_ID[FEATURE_ENTRY[f]].path);

  return (
    <div className="story pub">
      <PublicHeader />
      <main id="main">
        <section className="pub-hero">
          <div className="ch-in">
            <p className="eyebrow">{d.pub.featuresEyebrow}</p>
            <h1 className="pub-h">{d.pub.featuresTitle}</h1>
            <p className="ch-body">{d.pub.featuresIntro}</p>
            <div className="pub-tools">
              <label className="pub-search"><Search aria-hidden width={20} /><span className="sr-only">{d.pub.searchFeatures}</span>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={d.pub.searchFeatures} aria-describedby="fs-h" /></label>
              <nav aria-label={d.common.pageSections} className="pub-jumps">
                {groups.map(({ g }) => <a key={g} href={`#g-${g}`} className="chip">{d.features.groups[g]}</a>)}
              </nav>
            </div>
            <p id="fs-h" className="meta">{d.pub.searchHint} · <span role="status">{total}</span></p>
          </div>
          <Contour />
        </section>
        <div className="ch-in pub-body">
          {total === 0 && <p className="notice notice-none" role="status">{d.pub.noMatch}</p>}
          {groups.filter((x) => x.items.length).map(({ g, items }, gi) => (
            <section key={g} id={`g-${g}`} className="fgroup" aria-labelledby={`gh-${g}`}>
              <div className="fgroup-side">
                <p className="ch-num"><span>{String(gi + 1).padStart(2, "0")}</span></p>
                <h2 id={`gh-${g}`} className="fgroup-h">{d.features.groups[g]}</h2>
                <p className="meta">{d.pub.groupIntro[g]}</p>
              </div>
              <ol className="flist">
                {items.map((f) => {
                  const I = ICON[f];
                  return (
                    <li key={f} className="fitem">
                      <span className="fitem-ico"><I aria-hidden /></span>
                      <div className="fitem-main">
                        <h3 className="fitem-h">{d.features[f].name}</h3>
                        <p className="fitem-long">{d.features[f].long}</p>
                        <p className="fitem-d">{d.features[f].desc}</p>
                        <p className="fitem-try"><span>{d.pub.tryIt}</span>{tryText(f)}</p>
                      </div>
                      <Link className="fitem-go" href={href(f)} aria-label={`${d.pub.open}: ${d.features[f].name}`}>{d.pub.open}<ArrowRight aria-hidden /></Link>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          <section className="pub-cta">
            <h2 className="ch-title" style={{ fontSize: "clamp(30px,3.2vw,46px)" }}>{d.pub.ctaTitle}</h2>
            <div className="card-ctas"><Link className="btn btn-primary btn-lg" href="/demo/start">{d.nav.openDemo}</Link><Link className="btn btn-secondary btn-lg" href="/">{d.nav.backToOverview}</Link></div>
          </section>
        </div>
      </main>
      <StoryFooter />
    </div>
  );
}
