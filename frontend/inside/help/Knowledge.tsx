"use client";
/** Does this practice really work? What helps the crop that stands on the farm now, the steps of proof, and every practice with its limits. */
import { ArrowRight, Bookmark, BookOpen, SearchX } from "lucide-react";
import Link from "@/inside/Link";
import { useDeferredValue, useState } from "react";
import { Badge, Button, ButtonLink, Empty, PageHead, Panel, Search, Select, Tabs } from "@/inside/kit";
import { usePageControl } from "@/lib/assistant/store";
import { COLLECTED_ON, useLibrary, type Card, type FieldSeason, type Filters } from "@/lib/data/knowledge";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { LADDER } from "@/lib/knowledge/ladder";
import type { Verdict } from "@/lib/knowledge/types";
import { useOwnFarm } from "../land/own";
import { fill } from "../words";
import { Photo } from "./Photo";
import { Proof, Stairs } from "./Proof";
import s from "./know.module.css";

const STAGES = ["before-sowing", "nursery", "early", "flowering", "ripening", "harvest", "storage"] as const;
/** words the assistant or an old link may send for the proof filter */
const OLD_TIER: Record<string, string> = { experiment: "field-trials", "adjusted-estimate": "farm-comparisons", association: "farm-comparisons", "farmer-report": "farmer-reports" };
export const TONE: Record<Verdict, "good" | "warn" | "bad"> = { works: "good", depends: "warn", weak: "bad" };
type View = "all" | "mine" | "saved";

export function useFieldWords() {
  const { d, locale } = useI18n();
  const t = d.inside.help.know;
  return (f: FieldSeason) => {
    const v = { field: lt(f.name, locale), crop: f.crop ? t.crops[f.crop].toLowerCase() : "", day: f.day ?? 0 };
    return fill(!f.crop ? t.nowEmpty : f.overdue ? t.nowOld : f.day === null ? t.nowPlain : f.transplanted ? t.nowOnT : t.nowOn, v);
  };
}

export function Practices({ cards }: { cards: Card[] }) {
  const { d } = useI18n();
  const t = d.inside.help.know;
  return (
    <ul className={s.list}>
      {cards.map((c) => (
        <li key={c.p.id}>
          <Link href={`/app/knowledge/${c.p.id}`}>
            <span className={s.about}><strong>{c.p.title}{c.saved && <Bookmark size={15} fill="currentColor" aria-label={t.saved} />}</strong><small>{c.p.answer.t}</small></span>
            <span className={s.marks}><Badge tone={TONE[c.p.verdict]}>{t.verdictShort[c.p.verdict]}</Badge><Proof s={c.p.strength} /><small>{t.tested[c.p.tested.in]}</small><small>{t.unchecked}</small></span>
            <ArrowRight className={s.arrow} size={17} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Knowledge() {
  const { d } = useI18n();
  const t = d.inside.help.know;
  const [q, setQ] = useState("");
  const [view, setView] = useState<View>("all");
  const [crop, setCrop] = useState<NonNullable<Filters["crop"]>>("all");
  const [stage, setStage] = useState<NonNullable<Filters["stage"]>>("all");
  const [strength, setStrength] = useState<NonNullable<Filters["strength"]>>("all");
  const words = useFieldWords(), farm = useOwnFarm();
  const query = useDeferredValue(q.trim());
  const whole = useLibrary({}).data!;
  const lib = useLibrary({ q: query, crop, stage, strength }).data!;
  const all = [...whole.cards, ...whole.claims];
  const fits = whole.cards.filter((c) => c.fit.now && c.fit.level !== "not-grown").length;
  const seen = (c: Card) => view === "all" || (view === "saved" ? c.saved : c.fit.level !== "not-grown" && (c.fit.level !== "claim" || c.fit.crop !== null || c.p.crops.includes("all")));
  const cards = lib.cards.filter(seen), claims = lib.claims.filter(seen);
  const n = cards.length + claims.length;
  const asked = !!query || crop !== "all" || stage !== "all" || strength !== "all" || view !== "all";
  const clear = () => { setQ(""); setCrop("all"); setStage("all"); setStrength("all"); setView("all"); };
  const step = (x: typeof strength) => { setStrength(x); if (x !== "all") document.getElementById("practices")?.scrollIntoView({ block: "center", behavior: "smooth" }); };

  usePageControl("knowledge", (patch) => {
    const isIn = <T extends string>(v: unknown, list: readonly T[]): v is T | "all" => v === "all" || (list as readonly string[]).includes(v as string);
    if (typeof patch.q === "string") setQ(patch.q);
    if (isIn(patch.crop, whole.crops)) setCrop(patch.crop);
    if (isIn(patch.stage, STAGES)) setStage(patch.stage);
    const p = typeof patch.strength === "string" ? patch.strength : typeof patch.tier === "string" ? OLD_TIER[patch.tier] ?? patch.tier : undefined;
    if (isIn(p, LADDER)) setStrength(p);
  });

  const lead = whole.now[0];
  return (
    <>
      <PageHead title={fits ? (fits === 1 ? t.titleOne : fill(t.title, { n: fits })) : t.titleNone} note={whole.nowField ? (farm ? words(whole.nowField) : `${words(whole.nowField)} ${t.sample}`) : undefined} />
      <div className={s.top}>
        {lead && (
          <section className={s.lead} aria-labelledby="lead">
            <Photo photo={lead.photo} />
            <p className={s.kicker}>{t.now}</p>
            <h2 id="lead">{lead.p.title}</h2>
            <p className={s.say}>{lead.p.answer.t}</p>
            <p className={s.meta}><Proof s={lead.p.strength} /><span>{t.tested[lead.p.tested.in]}</span><span>{t.unchecked}</span></p>
            <ButtonLink look="main" big icon={BookOpen} href={`/app/knowledge/${lead.p.id}`}>{t.read}</ButtonLink>
            {whole.now.length > 1 && <div className={s.also}><h3>{t.also}</h3><ul>{whole.now.slice(1).map((c) => <li key={c.p.id}><Link href={`/app/knowledge/${c.p.id}`}><span>{c.p.title}</span><Proof s={c.p.strength} quiet /><ArrowRight className={s.arrow} size={16} aria-hidden="true" /></Link></li>)}</ul></div>}
          </section>
        )}
        <Stairs cards={all} on={strength} set={step} />
      </div>
      <Panel id="practices" title={asked ? (n === 1 ? t.foundOne : fill(t.found, { n })) : t.list} note={fill(t.status, { date: formatDate(COLLECTED_ON) })} flush>
        <div className={s.find} role="search">
          <Search value={q} set={setQ} label={t.search} />
          <Tabs name={t.show} items={(["all", "mine", "saved"] as const).map((id) => ({ id, label: t.views[id] }))} on={view} set={setView} />
          <Select aria-label={t.crop} value={crop} onChange={(e) => setCrop(e.target.value as typeof crop)}><option value="all">{t.allCrops}</option>{whole.crops.map((c) => <option key={c} value={c}>{t.crops[c]}</option>)}</Select>
          <Select aria-label={t.stage} value={stage} onChange={(e) => setStage(e.target.value as typeof stage)}><option value="all">{t.allStages}</option>{STAGES.map((x) => <option key={x} value={x}>{t.stages[x]}</option>)}</Select>
        </div>
        {strength !== "all" && <p className={s.only}><Proof s={strength} /><span>{t.rules[strength]}</span><Button look="plain" onClick={() => setStrength("all")}>{t.reset}</Button></p>}
        {n === 0 && (view === "saved" && !query ? <Empty icon={Bookmark} title={t.noSaved} note={t.noSavedNote}><Button look="main" onClick={clear}>{t.reset}</Button></Empty> : <Empty icon={SearchX} title={t.none} note={t.noneNote}><Button look="main" onClick={clear}>{t.reset}</Button></Empty>)}
        {cards.length > 0 && <Practices cards={cards} />}
        {claims.length > 0 && <><header className={s.claims}><h3>{t.claims}</h3><p>{t.claimsNote}</p></header><Practices cards={claims} /></>}
      </Panel>
    </>
  );
}
