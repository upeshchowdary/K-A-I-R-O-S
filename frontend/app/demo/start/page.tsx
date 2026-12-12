"use client";
/**
 * /demo/start — one calm screen (redesign 2026-12-12): a photograph on the left, and on the right two plain
 * choices (which sample farm, how much motion) and one primary action. Everything stays in this browser.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { ArrowUpRight } from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { useMotion } from "@/components/layout/Prefs";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { SplitReveal } from "@/components/story/v2/motion";
import { sampleSelection, useCatalog } from "@/lib/data";
import { useI18n, fmt } from "@/lib/i18n";
import { formatNumber } from "@/lib/format";
import { lt } from "@/lib/demo/types";
import { useDemo, type MotionPref } from "@/lib/store";
import "@/styles/v2.css";

export default function DemoStart() {
  const { FARMS, FIELDS, SEASONS } = useCatalog();
  const { d } = useI18n();
  const t = d.start;
  const router = useRouter();
  const st = useDemo();
  const motion = useMotion();

  const farms = useMemo(() => FARMS.map((f) => {
    const fields = FIELDS.filter((x) => f.fieldIds.includes(x.id));
    const acres = fields.reduce((a, x) => a + x.areaAcres, 0);
    const crops = [...new Set(fields.map((x) => x.crop?.en).filter((x): x is string => Boolean(x)))];
    return { farm: f, fields: fields.length, acres, crops };
  }), [FARMS, FIELDS]);

  const selectFarm = (farmId: string) => {
    const seasons = SEASONS.filter((s) => s.farmId === farmId);
    st.set("farmId", farmId);
    st.set("seasonId", seasons.find((s) => s.status === "active")?.id ?? seasons[0]?.id ?? "");
  };
  const enter = () => { st.set("onboarded", true); router.push("/app/today"); };

  return (
    <div className="v2">
      <PublicHeader />
      <main id="main" className="st-main">
        <div className="st-grid">
          <aside className="st-photo" aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/story/v2/seedlings-1600.webp" srcSet="/story/v2/seedlings-960.webp 960w, /story/v2/seedlings-1600.webp 1600w, /story/v2/seedlings-2560.webp 2560w" sizes="(min-width: 900px) 42vw, 100vw" alt="" />
            <p className="st-photo-cap">{t.photoNote}</p>
          </aside>

          <div className="st-form">
            <p className="v2-eyebrow">{t.eyebrow}</p>
            <SplitReveal as="h1" onLoad className="v2-h2 st-h1">{t.title}</SplitReveal>
            <p className="v2-lede v2-lede-ink">{t.lede}</p>

            <fieldset className="st-fs">
              <legend className="stamp">{t.farmLegend}</legend>
              {farms.map(({ farm, fields, acres, crops }) => {
                const on = st.farmId === farm.id;
                return (
                  <label key={farm.id} className="st-opt" data-on={on || undefined}>
                    <input type="radio" name="farm" className="sr-only" checked={on} onChange={() => selectFarm(farm.id)} />
                    <span className="st-dot" aria-hidden />
                    <span className="st-opt-main">
                      <span className="st-opt-t">{lt(farm.name, "en")}</span>
                      <span className="st-opt-d">{t.kinds[farm.kind]}</span>
                    </span>
                    <span className="st-opt-meta num">
                      {fields ? fmt(t.facts, { fields, acres: formatNumber(acres, "en", 2), crop: crops.join(", ") || d.common.notRecorded }) : t.emptyFacts}
                    </span>
                  </label>
                );
              })}
            </fieldset>

            <fieldset className="st-fs">
              <legend className="stamp">{t.motionLegend}</legend>
              <div className="seg" role="radiogroup" aria-label={t.motionLegend}>
                {(["full", "reduced", "off"] as MotionPref[]).map((m) => (
                  <label key={m} className="seg-opt">
                    <input type="radio" name="motion" checked={motion === m} onChange={() => st.set("motion", m)} />
                    <span>{d.prefs[`motion${m[0]!.toUpperCase()}${m.slice(1)}` as "motionFull"]}</span>
                  </label>
                ))}
              </div>
              <p className="meta">{t.motionNote}</p>
            </fieldset>

            <div className="v2-ctas">
              <TactileButton variant="primary" size="lg" onClick={enter}>{t.enter}<ArrowUpRight aria-hidden /></TactileButton>
              <TactileButton variant="secondary" size="lg" onClick={() => { const s = sampleSelection(); st.set("farmId", s.farmId); st.set("seasonId", s.seasonId); enter(); }}>{t.quick}</TactileButton>
            </div>
            <p className="meta st-foot">{t.privacy} <Link className="link" href="/app/more/settings">{t.reset}</Link></p>
          </div>
        </div>
      </main>
    </div>
  );
}
