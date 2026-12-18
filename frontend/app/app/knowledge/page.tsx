"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Bookmark, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { Status, EmptyState } from "@/components/ui/primitives";
import { TierMeter } from "@/components/features/knowledge";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

export default function KnowledgePage() {
  const { GUIDANCE } = useCatalog();
  const { d, locale } = useI18n();
  const bookmarks = useDemo((s) => s.bookmarks);
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const [tier, setTier] = useState("all");

  usePageControl("knowledge", (patch) => {
    if (typeof patch.q === "string") {
      setQ(patch.q);
      setApplied(patch.q.trim());
    }
    if (typeof patch.tier === "string") setTier(patch.tier);
  });
  const rows = GUIDANCE.filter((g) => (tier === "all" || g.tier === tier) && (!applied || [lt(g.title, "en"), lt(g.title, locale), lt(g.summary, locale), lt(g.stage, "en")].join(" ").toLowerCase().includes(applied.toLowerCase())));
  const tiers = ["experiment", "adjusted-estimate", "association", "farmer-report"] as const;
  const rung = (t: string) => 4 - tiers.indexOf(t as (typeof tiers)[number]);
  return (
    <>
      <PageHeader />
      <div className="wrap stack">
        <form className="kn-search" role="search" onSubmit={(e) => { e.preventDefault(); setApplied(q.trim()); }}>
          <label className="srch-input"><Search aria-hidden width={18} /><span className="sr-only">{d.know.search}</span><input value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setApplied(""); }} placeholder={d.know.search} /></label>
          <TactileButton type="submit" variant="primary">{d.know.searchBtn}</TactileButton>
        </form>
        <div className="kn-ladder" role="group" aria-label={d.know.tier}>
          <button type="button" className="kn-rung kn-all" aria-pressed={tier === "all"} onClick={() => setTier("all")}>
            <span className="kn-rung-l">{d.schemes.all}</span><span className="kn-rung-n num">{GUIDANCE.length}</span>
          </button>
          {tiers.map((t) => (
            <button key={t} type="button" className="kn-rung" aria-pressed={tier === t} onClick={() => setTier(tier === t ? "all" : t)} title={d.know.tierHelp[t]}>
              <span className="kn-steps" aria-hidden>{[1, 2, 3, 4].map((i) => <i key={i} data-on={i <= rung(t) || undefined} />)}</span>
              <span className="kn-rung-l">{d.know.tiers[t]}</span>
              <span className="kn-rung-h">{d.know.tierHelp[t]}</span>
              <span className="kn-rung-n num">{GUIDANCE.filter((g) => g.tier === t).length}</span>
            </button>
          ))}
        </div>
        <p className="meta">{d.know.synthetic}</p>
        {rows.length === 0 ? <EmptyState title={d.know.none} /> : (
          <Reveal>
            <ul className="kn-list">
              {rows.map((g) => (
                <li key={g.id}><Link className="kn-item" href={`/app/knowledge/${g.id}`}>
                  <span className="kn-body">
                    <span className="kn-title">{lt(g.title, locale)}{bookmarks.includes(g.id) && <Bookmark aria-label={d.know.bookmarked} className="kn-bm" />}</span>
                    <span className="kn-sum">{lt(g.summary, locale)}</span>
                    <span className="meta">{lt(g.stage, locale)} · {lt(g.region, locale)} · {d.know.reviewed} <span className="num">{formatDate(g.reviewed, locale)}</span></span>
                  </span>
                  <span className="kn-side">
                    <TierMeter tier={g.tier} />
                    {g.appliesToFarm === "insufficient" && <Status tone="none">{d.know.insufficient}</Status>}
                    <ArrowRight aria-hidden className="kn-go" />
                  </span>
                </Link></li>
              ))}
            </ul>
          </Reveal>
        )}
      </div>
    </>
  );
}
