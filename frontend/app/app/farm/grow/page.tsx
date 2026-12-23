"use client";
import { useMemo, useState } from "react";
import { Repeat2, Sprout } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useMotion } from "@/components/layout/Prefs";
import { Notice } from "@/components/ui/primitives";
import { FactsPanel } from "@/components/grow/FactsPanel";
import { GrowCard, Reasons } from "@/components/grow/GrowCard";
import { YearRibbon } from "@/components/grow/YearRibbon";
import { ClimateChart } from "@/components/grow/ClimateChart";
import { CropNowCard } from "@/components/grow/CropNowCard";
import { MoneyBlock } from "@/components/grow/MoneyBlock";
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { blankField, growChoices, todayIST, useGrowAdvice, useGrowFields, useGrowOutlook, usePairCheck, useYearPlans, type FactKey, type GrowField } from "@/lib/data/grow";
import { YearPlans } from "@/components/grow/YearPlans";
import { daysBetween } from "@/lib/grow/engine";
import { PRACTICE_BY_ID } from "@/lib/grow/practices";
import type { Conflict, CropId, GrowFacts } from "@/lib/grow/types";

const fill = (s: string, vals: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vals[k] ?? ""));

function PairCheck() {
  const { d, locale } = useI18n();
  const t = d.grow;
  const [a, setA] = useState<CropId>("maize");
  const [b, setB] = useState<CropId>("blackgram");
  const fit = usePairCheck(a, b);
  const opts = growChoices.crops.map((c) => <option key={c} value={c}>{lt(growChoices.cropInfo[c].name, locale)}</option>);
  return (
    <section className="gw-pair" aria-labelledby="gw-pair-h">
      <h2 id="gw-pair-h" className="gw-sh">{t.sections.pair}</h2>
      <p className="meta">{t.sections.pairSub}</p>
      <div className="gw-pair-pick">
        <label className="gf-row"><span className="gf-label">{t.pairA}</span><select className="select" value={a} onChange={(e) => setA(e.target.value as CropId)}>{opts}</select></label>
        <span className="gw-plus" aria-hidden>+</span>
        <label className="gf-row"><span className="gf-label">{t.pairB}</span><select className="select" value={b} onChange={(e) => setB(e.target.value as CropId)}>{opts}</select></label>
      </div>
      <p className="gw-verdict" data-v={fit.verdict} aria-live="polite">{t.verdict[fit.verdict]}</p>
      <Reasons items={fit.reasons} />
    </section>
  );
}

function Clashes({ list }: { list: Conflict[] }) {
  const { d, locale } = useI18n();
  if (!list.length) return null;
  return (
    <div className="gw-clash">
      <Notice tone="warn" title={d.grow.sections.clash}>
        <ul className="gw-list">{list.map((c) => <li key={c.a + c.b}>{lt(c.why, locale)}</li>)}</ul>
      </Notice>
    </div>
  );
}

export default function GrowPage() {
  const { d, locale } = useI18n();
  const t = d.grow;
  const motion = useMotion();
  const fieldsR = useGrowFields();
  const today = useMemo(() => todayIST(), []);
  const fields = useMemo<GrowField[]>(() => [...(fieldsR.data ?? []), blankField(today)], [fieldsR.data, today]);
  const [sel, setSel] = useState<string>(() => fields[0]?.id ?? "new");
  const [edits, setEdits] = useState<Record<string, { facts: GrowFacts; touched: FactKey[] }>>({});
  const base = fields.find((f) => f.id === sel) ?? fields[0]!;
  const facts = edits[base.id]?.facts ?? base.facts;
  const assumed = base.assumed.filter((k) => !edits[base.id]?.touched.includes(k));
  const { outlook, status: wxStatus } = useGrowOutlook(facts.district);
  const withOutlook = useMemo(() => ({ ...facts, outlook }), [facts, outlook]);
  const advice = useGrowAdvice(withOutlook, today).data;
  const year = useYearPlans(advice, today);

  const change = (f: GrowFacts, key: FactKey) =>
    setEdits((e) => ({ ...e, [base.id]: { facts: f, touched: [...new Set([...(e[base.id]?.touched ?? []), key])] } }));

  const st = facts.state;
  const cropName = st.kind === "crop" ? lt(growChoices.cropInfo[st.crop].name, locale) : "";
  const head = !advice ? "" : advice.mode === "empty" ? t.head.empty
    : fill(advice.mode === "ending" ? t.head.ending : t.head.growing, { crop: cropName, days: st.kind === "crop" ? Math.max(0, daysBetween(st.plantedOn, today)) : 0 });
  const nextCrop = st.kind === "crop" ? fill(t.sections.laterFor, { crop: cropName.toLowerCase() }) : undefined;

  return (
    <>
      <PageHeader />
      <div className="wrap grow" data-motion={motion}>
        <nav className="grow-fields" aria-label={t.pickField}>
          {fields.map((f) => (
            <button key={f.id} type="button" className="chip" aria-pressed={f.id === base.id} onClick={() => setSel(f.id)}>
              {f.id === "new" ? <Sprout aria-hidden width={15} height={15} /> : null}
              {f.id === "new" ? t.describe : lt(f.name, locale)}
            </button>
          ))}
        </nav>

        <div className="grow-cols">
          <aside className="grow-side">
            <FactsPanel facts={facts} assumed={assumed} today={today} onChange={change} />
            <p className="meta grow-honest">{t.honest}</p>
          </aside>

          {advice && (
            <div className="grow-main" key={base.id}>
              <a className="chip grow-edit" href="#gf-h">{t.editFacts}</a>
              <section className="grow-lead" aria-labelledby="grow-lead-h">
                <h2 id="grow-lead-h" className="grow-headline">{head}</h2>
                <p className="meta tnum">{fill(t.counts, { now: advice.now.length, later: advice.later.length })}</p>
                <YearRibbon advice={advice} today={today} />
                <p className="meta grow-src">
                  {advice.climate.place ? fill(t.climateFrom, { place: advice.climate.level === "district" ? `${advice.climate.place} district` : advice.climate.place }) : ""}{" "}
                  {advice.climate.station ? <>{fill(t.climateStation, { station: advice.climate.station.name, period: advice.climate.station.period })}{" "}</> : null}
                  {advice.climate.outlookPlace ? fill(t.forecastFrom, { n: outlook?.days.length ?? 0, place: advice.climate.outlookPlace }) : wxStatus === "error" ? t.noForecast : ""}
                </p>
              </section>

              {advice.crop && <CropNowCard c={advice.crop} today={today} />}

              {advice.mode !== "empty" && (
                <section aria-labelledby="gw-now">
                  <h2 id="gw-now" className="gw-sh">{t.sections.now}</h2>
                  <p className="meta gw-sub">{t.sections.nowSub}</p>
                  <Clashes list={advice.conflicts.filter((c) => c.season === "this")} />
                  {advice.now.length ? <div className="gw-cards">{advice.now.map((s) => <GrowCard key={s.practice.id} s={s} />)}</div> : <p className="gw-none">{t.nothingNow}</p>}
                </section>
              )}

              {(advice.mode === "empty" || advice.mode === "ending") && (
                <section aria-labelledby="gw-plant">
                  <h2 id="gw-plant" className="gw-sh">{advice.mode === "ending" ? t.sections.plantAfter : t.sections.plant}</h2>
                  <p className="meta gw-sub">{t.sections.plantSub}</p>
                  {advice.plant.length ? (
                    <ol className="gw-plans">
                      {advice.plant.map((p, i) => (
                        <li key={p.crop} className="gw-plan" style={{ ["--i" as string]: i }}>
                          <div className="gw-plan-top">
                            <span className="gw-rank tnum" aria-hidden>{i + 1}</span>
                            <div>
                              <h3 className="gw-title">{lt(growChoices.cropInfo[p.crop].name, locale)}</h3>
                              <p className="meta tnum">
                                {fill(t.sow, { from: formatDate(p.sowFrom, locale), to: formatDate(p.sowTo, locale) })} · {fill(t.harvest, { from: formatDate(p.harvestBy[0], locale), to: formatDate(p.harvestBy[1], locale) })}
                              </p>
                            </div>
                          </div>
                          <Reasons items={[...p.fit, ...p.cautions]} />
                          {p.varieties && p.varieties.length > 0 && (
                            <p className="meta gw-vars"><span className="gf-label">{t.varieties}</span> {p.varieties.map((v) => `${v.name} (${fill(t.varietyDays, { d: v.days[0] === v.days[1] ? v.days[0] : `${v.days[0]}–${v.days[1]}` })})`).join(" · ")}</p>
                          )}
                          {p.money && <MoneyBlock m={p.money} />}
                          {p.climate?.water && (
                            <details className="gw-climate">
                              <summary>{t.chart.title}</summary>
                              <ClimateChart c={p.climate} name={lt(growChoices.cropInfo[p.crop].name, locale)} />
                            </details>
                          )}
                          {p.with && (
                            <div className="gw-with">
                              <span className="gw-with-k">{t.pairTested}</span>
                              <GrowCard s={p.with} compact />
                            </div>
                          )}
                          {!p.with && p.traitPair && (
                            <div className="gw-with">
                              <span className="gw-with-k">{t.pairTraits}: {lt(growChoices.cropInfo[p.traitPair.b].name, locale)}</span>
                              <Reasons items={p.traitPair.reasons.filter((r) => r.tone === "plus").slice(0, 3)} />
                            </div>
                          )}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <>
                      <p className="gw-none">{t.nothingPlant}</p>
                      {advice.plantBlocked.length > 0 && (
                        <details className="gw-why">
                          <summary>{t.nothingPlantWhy}</summary>
                          <ul className="gw-notlist">{advice.plantBlocked.map((b) => (
                            <li key={b.crop}><strong>{lt(growChoices.cropInfo[b.crop].name, locale)}</strong><Reasons items={b.reasons} /></li>
                          ))}</ul>
                        </details>
                      )}
                    </>
                  )}
                </section>
              )}

              {year.length > 0 && <YearPlans plans={year} growing={advice.mode === "growing"} />}

              {advice.later.length > 0 && (
                <section aria-labelledby="gw-later">
                  <h2 id="gw-later" className="gw-sh">{t.sections.later}</h2>
                  <p className="meta gw-sub">{t.sections.laterSub}</p>
                  <Clashes list={advice.conflicts.filter((c) => c.season === "next")} />
                  <div className="gw-cards gw-cards-later">
                    {advice.later.map((s) => <GrowCard key={s.practice.id} s={s} compact forCrop={s.practice.hosts.length && st.kind === "crop" && s.practice.hosts.includes(st.crop) ? nextCrop : undefined} />)}
                  </div>
                </section>
              )}

              <section aria-labelledby="gw-adapted" className="gw-adapted">
                <h2 id="gw-adapted" className="gw-sh">{t.sections.adapted}</h2>
                <p className="meta gw-sub">{t.sections.adaptedSub}</p>
                {growChoices.adapted.map((p) => (
                  <article key={p.id} className="gw-adapt">
                    <h3 className="gw-title"><Repeat2 aria-hidden width={17} height={17} />{lt(p.title, locale)}</h3>
                    <p className="meta">{t.from} {lt(p.origin.where, locale)}</p>
                    <p>{lt(p.gist, locale)}</p>
                    {p.adaptedFrom && (
                      <dl className="gw-adapt-dl">
                        <dt>{t.adaptedWhy}</dt><dd>{lt(p.adaptedFrom.why, locale)}</dd>
                        <dt>{t.adaptedUse}</dt><dd>{lt(PRACTICE_BY_ID[p.adaptedFrom.use]?.title, locale)}</dd>
                      </dl>
                    )}
                    <ul className="gw-sources">{p.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></li>)}</ul>
                  </article>
                ))}
              </section>

              {advice.notHere.length > 0 && (
                <details className="gw-why gw-not">
                  <summary><span className="gw-sh-s">{t.sections.notHere}</span> <span className="meta tnum">({advice.notHere.length})</span></summary>
                  <p className="meta">{t.sections.notHereSub}</p>
                  <ul className="gw-notlist">{advice.notHere.map((n) => (
                    <li key={n.practice.id}><strong>{lt(n.practice.title, locale)}</strong><Reasons items={n.reasons} /></li>
                  ))}</ul>
                </details>
              )}

              <PairCheck />
            </div>
          )}
        </div>
      </div>
    </>
  );
}
