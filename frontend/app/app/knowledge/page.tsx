"use client";
import Link from "next/link";
import { useState } from "react";
import { Search } from "lucide-react";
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
  return (
    <>
      <PageHeader actions={<TactileButton variant="primary" tactical onClick={() => setApplied(q.trim())}>{d.know.searchBtn}</TactileButton>} />
      <div className="wrap stack">
        <form className="toolbar" role="search" onSubmit={(e) => { e.preventDefault(); setApplied(q.trim()); }}>
          <label className="srch-input" style={{ flex: "1 1 280px", maxWidth: 440 }}><Search aria-hidden width={18} /><span className="sr-only">{d.know.search}</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={d.know.search} style={{ minHeight: 46 }} /></label>
          <label className="fld" style={{ flexDirection: "row", gap: 8, alignItems: "center" }}><span className="label">{d.know.tier}</span>
            <select className="select" style={{ width: "auto" }} value={tier} onChange={(e) => setTier(e.target.value)}><option value="all">{d.schemes.all}</option>{Object.entries(d.know.tiers).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <TactileButton variant="quiet" size="sm" href="/app/ask">{d.nav.ask}</TactileButton>
        </form>
        <p className="meta">{d.know.synthetic}</p>
        {rows.length === 0 ? <EmptyState title={d.know.none} /> : (
          <Reveal>
            <ul className="row-list surface" style={{ padding: "0 18px" }}>
              {rows.map((g) => (
                <li key={g.id}><Link className="row-item" href={`/app/knowledge/${g.id}`} style={{ alignItems: "flex-start", padding: "18px 4px" }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="dir-name" style={{ display: "block" }}>{lt(g.title, locale)}{bookmarks.includes(g.id) ? " ★" : ""}</span>
                    <span style={{ display: "block", margin: "4px 0" }}>{lt(g.summary, locale)}</span>
                    <span className="meta">{lt(g.stage, locale)} · {lt(g.region, locale)} · {d.know.reviewed} <span className="num">{formatDate(g.reviewed, locale)}</span></span>
                  </span>
                  <span style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end", flex: "none" }}>
                    <TierMeter tier={g.tier} />
                    {g.appliesToFarm === "insufficient" && <Status tone="none">{d.know.insufficient}</Status>}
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
