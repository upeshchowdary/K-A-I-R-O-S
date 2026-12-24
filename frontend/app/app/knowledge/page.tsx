"use client";
import { useDeferredValue, useState } from "react";
import { Search, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState } from "@/components/ui/primitives";
import { Ladder, Row } from "@/components/knowledge/bits";
import { UsefulNow } from "@/components/knowledge/UsefulNow";
import { fmt, useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/format";
import { useLibrary, type Filters } from "@/lib/data/knowledge";
import { LADDER } from "@/lib/knowledge/ladder";
import { usePageControl } from "@/lib/assistant/store";

const STAGES = ["before-sowing", "nursery", "early", "flowering", "ripening", "harvest", "storage"] as const;
/** words the assistant or an old link may send for the proof filter */
const OLD_TIER: Record<string, string> = { experiment: "field-trials", "adjusted-estimate": "farm-comparisons", association: "farm-comparisons", "farmer-report": "farmer-reports" };

export default function KnowledgePage() {
  const { d, locale } = useI18n();
  const t = d.know;
  const [q, setQ] = useState("");
  const [crop, setCrop] = useState<NonNullable<Filters["crop"]>>("all");
  const [stage, setStage] = useState<NonNullable<Filters["stage"]>>("all");
  const [strength, setStrength] = useState<NonNullable<Filters["strength"]>>("all");
  const query = useDeferredValue(q.trim());
  const lib = useLibrary({ q: query, crop, stage, strength });
  const { cards, claims, now, nowField, crops } = lib.data!;

  const isCrop = (v: unknown): v is typeof crop => v === "all" || (crops as string[]).includes(v as string);
  const isStage = (v: unknown): v is typeof stage => v === "all" || (STAGES as readonly string[]).includes(v as string);
  const isStrength = (v: unknown): v is typeof strength => v === "all" || (LADDER as string[]).includes(v as string);
  const clear = () => { setQ(""); setCrop("all"); setStage("all"); setStrength("all"); };

  usePageControl("knowledge", (patch) => {
    if (typeof patch.q === "string") setQ(patch.q);
    if (isCrop(patch.crop)) setCrop(patch.crop);
    if (isStage(patch.stage)) setStage(patch.stage);
    const s = typeof patch.strength === "string" ? patch.strength : typeof patch.tier === "string" ? OLD_TIER[patch.tier] ?? patch.tier : undefined;
    if (isStrength(s)) setStrength(s);
  });

  const asked = !!query || crop !== "all" || stage !== "all" || strength !== "all";
  const n = cards.length + claims.length;
  return (
    <>
      <PageHeader />
      <div className="wrap kl">
        <div className="kl-find">
          <form className="kl-search" role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
            <Search aria-hidden />
            <input type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.placeholder} aria-label={t.search} autoComplete="off" />
            {q && <button type="button" className="icon-btn" onClick={() => setQ("")} aria-label={t.clear}><X aria-hidden /></button>}
          </form>
          <div className="kl-filters" role="group" aria-label={t.filters}>
            <select className="select select-pill" aria-label={t.crop} value={crop} data-on={crop !== "all" || undefined} onChange={(e) => setCrop(e.target.value as typeof crop)}>
              <option value="all">{t.allCrops}</option>
              {crops.map((c) => <option key={c} value={c}>{t.crops[c]}</option>)}
            </select>
            <select className="select select-pill" aria-label={t.stage} value={stage} data-on={stage !== "all" || undefined} onChange={(e) => setStage(e.target.value as typeof stage)}>
              <option value="all">{t.allStages}</option>
              {STAGES.map((s) => <option key={s} value={s}>{t.stages[s]}</option>)}
            </select>
            <select className="select select-pill" aria-label={t.proof} value={strength} data-on={strength !== "all" || undefined} onChange={(e) => setStrength(e.target.value as typeof strength)}>
              <option value="all">{t.allProof}</option>
              {LADDER.map((s) => <option key={s} value={s}>{t.strength[s]}</option>)}
            </select>
            {asked && <button type="button" className="btn btn-quiet btn-sm" onClick={clear}>{t.reset}</button>}
          </div>
        </div>

        {!asked && <UsefulNow cards={now} field={nowField} />}

        <section className="kl-all" aria-labelledby="kl-all-h">
          <h2 id="kl-all-h" className="kl-h" aria-live="polite">{asked ? (n === 1 ? t.foundOne : fmt(t.found, { n })) : t.list}</h2>
          {n === 0
            ? <EmptyState title={t.none} body={t.noneBody} action={<button type="button" className="btn btn-secondary" onClick={clear}>{t.reset}</button>} />
            : <ul className="kl-list">{cards.map((c) => <Row key={c.p.id} c={c} />)}</ul>}
        </section>

        {claims.length > 0 && (
          <section className="kl-all" aria-labelledby="kl-claims-h">
            <h2 id="kl-claims-h" className="kl-h">{t.claims}</h2>
            <p className="meta kl-note">{t.claimsNote}</p>
            <ul className="kl-list">{claims.map((c) => <Row key={c.p.id} c={c} />)}</ul>
          </section>
        )}

        <div className="kl-foot">
          <Ladder />
          <p className="meta">{fmt(t.status, { date: formatDate(lib.asOf!, locale) })}</p>
        </div>
      </div>
    </>
  );
}
