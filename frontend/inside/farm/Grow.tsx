"use client";
/** What to plant next, what to put beside it, and a whole year of it: the farmer picks a crop and the twelve months fill up. Every answer comes from the site's own rules with their sources. */
import { Ban, Check, ChevronRight, CirclePlus, Globe, ListPlus, Plus, RotateCcw, SlidersHorizontal, Sparkles, Sprout, Undo2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDemo, useHydrated } from "@/grain/app/data";
import { daysTo, useToday } from "@/grain/app/now";
import { growChoices, groundOf, useGrowAdvice, useGrowOutlook, usePairCheck, useYearPlans } from "@/lib/data/grow";
import { yearStart } from "@/lib/grow/sequence";
import type { Advice, CropId, GrowFacts, PlantPlan, Practice, Suggestion } from "@/lib/grow/types";
import { addDays } from "@/lib/grow/engine";
import { Badge, Button, desk, Empty, Field, Ghost, Lined, Note, PageHead, Panel, say, Select } from "../kit";
import { fill, monthShort, rupee, shortDay } from "../words";
import { useMarked } from "../land/own";
import { cropId, saveJob, usePatches } from "./data";
import { KIND, CropSheet, FactsSheet, HowSheet, Reasons, whenWords } from "./GrowSheets";
import { keep } from "./kept";
import { useSay } from "./words";
import { blank, choicesAt, cropName, factsOf, groupOf, layYear, nextFree, sumYear, type FactKey, type Step } from "./year";
import s from "./grow.module.css";

const NEW = "new";
const low1 = (x: string) => x.charAt(0).toLowerCase() + x.slice(1);
/** The farmer's corrections of a field's facts, and the year picked for it, by field. */
const useFacts = keep<Record<string, { set: Partial<GrowFacts>; touched: FactKey[] }>>("kairos-grow-facts", {});
const useYear = keep<Record<string, CropId[]>>("kairos-grow-year", {});
type Sheet = { what: "facts" } | { what: "crop"; plan: PlantPlan } | { what: "how"; practice: Practice; at?: Suggestion } | null;

export function Grow({ field }: { field?: string }) {
  const { t } = useSay();
  const o = t.grow;
  const ready = useHydrated();
  const today = useToday();
  const patches = usePatches();
  const [picked, setPicked] = useState(field ?? "");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [facts, setFacts] = useFacts();
  const row = useRef<HTMLDivElement>(null);
  const p = patches.find((x) => x.id === picked) ?? (picked === NEW ? undefined : patches.find((x) => !x.crop) ?? patches[0]);
  const id = p?.id ?? NEW, place = useMarked().find((x) => x.id === id);
  const base = useMemo(() => (p ? factsOf(p.field, cropId(p.crop), today, place && groundOf(place)) : blank(today)), [p, today, place]);
  const mine = facts[id];
  const now = useMemo<GrowFacts>(() => ({ ...base.facts, ...mine?.set }), [base, mine]);
  const { outlook } = useGrowOutlook(now.district);
  const advice = useGrowAdvice(useMemo(() => ({ ...now, outlook }), [now, outlook]), today).data!;
  const guessed = base.guessed.filter((k) => !mine?.touched.includes(k));
  const change = (set: Partial<GrowFacts>, key: FactKey) => setFacts((was) => ({ ...was, [id]: { set: { ...was[id]?.set, ...set }, touched: [...new Set([...(was[id]?.touched ?? []), key])] } }));
  const best = useMemo(() => { const y = yearStart(advice, today); return choicesAt(advice.facts, y.from, y.previous, addDays(y.from, 365))[0]; }, [advice, today]);
  const old = now.state.kind === "crop" ? now.state.crop : null;
  const tree = !!old && growChoices.cropInfo[old].perennial;
  // a crop these rules do not know still stands in the field: nothing may be sown over it
  const strange = p?.crop && !cropId(p.crop) && !mine?.touched.includes("state") ? p.crop : null;
  const lead = strange ? fill(o.lead.strange, { crop: strange }) : p?.untold && !mine?.touched.includes("state") ? o.lead.untold : tree ? fill(o.lead.tree, { crop: cropName(old!).toLowerCase() }) : !best ? o.lead.none : `${fill(old ? o.lead.after : best.sowFrom > addDays(today, 7) ? o.lead.wait : o.lead.now, { day: shortDay(best.sowFrom), crop: old ? cropName(best.crop).toLowerCase() : cropName(best.crop), old: old ? cropName(old).toLowerCase() : "" })}${best.money?.marginA2flRs != null && best.money.marginA2flRs > 0 ? ` ${fill(o.lead.money, { money: rupee(best.money.marginA2flRs) })}` : ""}`;
  // on a phone the chosen field may stand off to the side
  useEffect(() => { const on = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]'); if (on && row.current) row.current.scrollLeft = on.offsetLeft - (row.current.clientWidth - on.offsetWidth) / 2; }, [id, ready]);
  if (!ready) return <><PageHead title={o.title} back={{ href: "/app/farm", label: o.back }} /><Ghost h="30rem" /></>;
  return (
    <>
      <PageHead title={o.title} note={lead} back={{ href: "/app/farm", label: o.back }}><Button icon={SlidersHorizontal} onClick={() => setSheet({ what: "facts" })}>{o.facts}{guessed.length > 0 && <Badge tone="warn">{fill(o.factsCheck, { n: guessed.length })}</Badge>}</Button></PageHead>
      <div ref={row} className={s.fields} role="group" aria-label={o.fields}>{[...patches.map((x) => ({ id: x.id, name: x.name })), { id: NEW, name: o.other }].map((x) => <button key={x.id} type="button" aria-pressed={x.id === id} onClick={() => setPicked(x.id)}>{x.name}</button>)}</div>
      {!tree && <Year key={id} id={id} advice={advice} today={today} why={(plan) => setSheet({ what: "crop", plan })} />}
      <div className={desk.grid}>
        <div className={`${desk.w7} ${desk.stack} ${s.stack}`}>
          <Beside advice={advice} open={(x) => setSheet({ what: "how", practice: x.practice, at: x })} />
          <Abroad open={(practice) => setSheet({ what: "how", practice })} />
        </div>
        <div className={`${desk.w5} ${desk.stack} ${s.stack}`}><Pair key={id} first={old} /><Out advice={advice} /></div>
      </div>
      <p className={s.source}>{fill(o.source, { place: advice.climate.place ?? "" })}{outlook ? ` ${fill(o.sourceWx, { n: outlook.days.filter((x) => x.date >= today).length })}` : ""}. {o.sourceEnd}</p>
      {sheet?.what === "facts" && <FactsSheet facts={now} guessed={guessed} today={today} change={change} reset={mine ? () => { const was = facts; setFacts((x) => { const y = { ...x }; delete y[id]; return y; }); say(o.form.resetDone, () => setFacts(() => was)); } : undefined} close={() => setSheet(null)} />}
      {sheet?.what === "crop" && <CropSheet plan={sheet.plan} open={(x) => setSheet({ what: "how", practice: x.practice, at: x })} close={() => setSheet(null)} />}
      {sheet?.what === "how" && <HowSheet p={sheet.practice} at={sheet.at} clash={advice.conflicts.filter((c) => sheet.practice.id === c.a || c.b.split(",").includes(sheet.practice.id)).map((c) => c.why.en)} close={() => setSheet(null)} />}
    </>
  );
}

/** Twelve months as one row of lines. What is picked below takes its place in the row. */
function Year({ id, advice, today, why }: { id: string; advice: Advice; today: string; why: (p: PlantPlan) => void }) {
  const { t } = useSay();
  const o = t.grow.year, k = t.grow.pick;
  const [years, setYears] = useYear();
  const { from, previous } = useMemo(() => yearStart(advice, today), [advice, today]);
  const f = advice.facts, end = addDays(from, 365);
  const chosen = years[id];
  const steps = useMemo(() => layYear(f, from, previous, chosen ?? []), [f, from, previous, chosen]);
  const free = nextFree(steps, from), last = steps.at(-1)?.crop ?? previous;
  const choices = useMemo(() => choicesAt(f, free, last, end).slice(0, 6), [f, free, last, end]);
  const best = useYearPlans(advice, today)[0];
  const set = (crops: CropId[]) => { const was = years[id]; setYears((y) => ({ ...y, [id]: crops })); return () => setYears((y) => { const z = { ...y }; if (was) z[id] = was; else delete z[id]; return z; }); };
  const crops = steps.map((x) => x.crop), sum = sumYear(steps), top = Math.max(2000, ...choices.map((c) => c.money?.marginA2flRs ?? 0));
  const written = useDemo((x) => x.localTasks), sowings = steps.map((x) => ({ fieldId: id, title: fill(o.jobTitle, { crop: cropName(x.crop).toLowerCase() }), due: x.from < today ? today : x.from })).filter((x) => !written.some((y) => y.fieldId === id && y.title === x.title && y.due === x.due));
  const jobs = () => { const undo = sowings.map(saveJob); say(fill(o.jobsDone, { n: undo.length }), () => undo.forEach((u) => u())); };
  return (
    <section className={s.stage} aria-labelledby="grow-year">
      <header className={s.head}><div><h2 id="grow-year">{f.state.kind === "crop" ? o.titleAfter : o.title}</h2><p>{o.note}</p></div>
        <div className={s.tools}>{steps.length > 0 && <><Button icon={Undo2} onClick={() => set(crops.slice(0, -1))}>{o.undo}</Button><Button icon={RotateCcw} onClick={() => set([])}>{o.clear}</Button></>}{best && best.steps.map((x) => x.crop).join() !== crops.join() && <Button look={steps.length ? "soft" : "main"} icon={Sparkles} onClick={() => say(o.bestDone, set(best.steps.map((x) => x.crop)))}>{steps.length ? o.bestShort : o.best}</Button>}</div></header>
      <Strip f={f} steps={steps} today={today} from={from} end={end} free={choices.length ? free : null} />
      <AnimatePresence initial={false}>{steps.length > 0 && <motion.div className={s.sums} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}><dl>
        <div><dt>{o.money}</dt><dd>{sum.money === null ? o.moneyNone : rupee(sum.money)}</dd><small>{sum.money === null ? o.moneyNoneNote : o.moneyNote}</small></div>
        <div><dt>{o.monthsLabel}</dt><dd>{fill(o.months, { n: Math.min(12, sum.months) })}</dd><Lined n={12} size="s" fills={[{ from: 0, to: Math.min(12, sum.months), tone: "#157a4c" }]} /></div>
        <div><dt>{o.water}</dt><dd>{sum.water === null ? o.waterNone : `${sum.water.toLocaleString("en-IN")} mm`}</dd><small>{sum.water === null ? o.waterNoneNote : o.waterNote}</small></div>
        <div><dt>{o.soil}</dt><dd>{sum.pulse ? o.soilGood : o.soilPlain}</dd><small>{sum.pulse ? o.soilNote : o.soilPlainNote}</small></div>
      </dl><p><span>{o.kept}</span>{id !== NEW && <Button look="plain" icon={sowings.length ? ListPlus : Check} disabled={!sowings.length} onClick={jobs}>{o.jobs}</Button>}</p></motion.div>}</AnimatePresence>
      <div className={s.choose}><h3>{choices.length ? fill(steps.length ? o.next : o.empty, { day: free <= today ? o.now.toLowerCase() : shortDay(free) }) : steps.length ? o.full : o.nothing}</h3>
        {choices.length > 0 && <><ul>{choices.map((c, i) => { const m = c.money?.marginA2flRs ?? null; return (
          <li key={c.crop} data-group={groupOf(c.crop)}>
            <div><strong>{cropName(c.crop)}{i === 0 && <Badge tone="good">{k.best}</Badge>}</strong><small>{c.sowFrom === c.sowTo || c.sowFrom <= today ? fill(k.sowOne, { b: shortDay(c.sowTo) }) : fill(k.sow, { a: shortDay(c.sowFrom), b: shortDay(c.sowTo) })}</small><small>{fill(k.cut, { a: shortDay(c.harvestBy[0]), b: shortDay(c.harvestBy[1]) })}</small></div>
            <div className={s.money}><b data-low={(m !== null && m < 0) || undefined}>{m === null ? (c.money?.breakEvenRsPerQ != null ? fill(k.above, { n: rupee(c.money.breakEvenRsPerQ) }) : k.noMoney) : fill(m < 0 ? k.loss : k.money, { n: rupee(Math.abs(m)) })}</b>{m !== null && m > 0 && <Lined n={top / 2000} size="s" fills={[{ from: 0, to: m / 2000, tone: `var(--${groupOf(c.crop)})` }]} />}</div>
            <div className={s.pick}><Button look="plain" aria-label={fill(k.whyOf, { crop: cropName(c.crop).toLowerCase() })} onClick={() => why(c)}>{k.why}</Button><button type="button" className={s.plus} aria-label={fill(k.add, { crop: cropName(c.crop).toLowerCase() })} onClick={() => set([...crops, c.crop])}><Plus size={20} strokeWidth={2.4} aria-hidden="true" /></button></div>
          </li>); })}</ul><p className={s.unit}>{k.line}</p></>}</div>
    </section>
  );
}

function Strip({ f, steps, today, from, end, free }: { f: GrowFacts; steps: Step[]; today: string; from: string; end: string; free: string | null }) {
  const { t } = useSay();
  const o = t.grow.year;
  const days = Math.max(1, daysTo(today, end)), at = (d: string) => Math.min(100, Math.max(0, (daysTo(today, d) / days) * 100));
  const months: string[] = []; for (let m = addDays(`${today.slice(0, 7)}-01`, 32); m <= end; m = addDays(`${m.slice(0, 7)}-01`, 32)) months.push(`${m.slice(0, 7)}-01`);
  const old = f.state.kind === "crop" && from > today ? f.state.crop : null;
  const groups = [...new Set(steps.map((x) => groupOf(x.crop)))];
  return (
    <div className={s.strip}>
      <div className={s.months} aria-hidden="true">{months.map((m) => <span key={m} style={{ left: `${at(m)}%` }}>{monthShort(m)}</span>)}</div>
      <div className={s.lines} style={{ "--n": Math.round(days / 5) } as React.CSSProperties} aria-hidden="true">
        {old && <i className={s.old} style={{ left: 0, width: `${at(addDays(from, -7))}%` }} />}
        <AnimatePresence>{steps.map((x) => <motion.i key={x.crop + x.from} data-group={groupOf(x.crop)} style={{ left: `${at(x.from)}%`, width: `${at(x.till) - at(x.from)}%` }} initial={{ clipPath: "inset(0 100% 0 0)" }} animate={{ clipPath: "inset(0 0% 0 0)" }} exit={{ clipPath: "inset(0 100% 0 0)" }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} />)}</AnimatePresence>
      </div>
      {free && free < end && <span className={s.gap} style={{ left: `${at(free)}%`, width: `${100 - at(free)}%` }} aria-hidden="true"><CirclePlus size={18} /></span>}
      {(old || steps.length > 0) && <ol className={s.names}>
        {old && <li style={{ left: 0 }} data-old=""><strong>{cropName(old)}</strong><small>{fill(o.till, { day: shortDay(addDays(from, -7)) })}</small></li>}
        {steps.map((x) => <li key={x.crop + x.from} data-group={groupOf(x.crop)} style={{ left: `${at(x.from)}%`, maxWidth: `${Math.max(12, at(x.till) - at(x.from))}%` }}><strong>{cropName(x.crop)}</strong><small>{fill(o.from, { day: shortDay(x.from) })}, {fill(o.till, { day: shortDay(x.till) })}</small></li>)}
      </ol>}
      {groups.length > 1 && <ul className={s.key}>{groups.map((g) => <li key={g} data-group={g}>{o.key[g]}</li>)}</ul>}
    </div>
  );
}

function Beside({ advice, open }: { advice: Advice; open: (x: Suggestion) => void }) {
  const { t } = useSay();
  const o = t.grow.beside;
  const row = (x: Suggestion) => { const I = KIND[x.practice.kind]; return (
    <li key={x.practice.id}><button type="button" onClick={() => open(x)}><span className={s.sign}><I size={19} strokeWidth={1.9} aria-hidden="true" /></span><span><strong>{x.practice.title.en}</strong><small>{x.practice.gist.en}</small><em>{t.grow.kinds[x.practice.kind]}, {low1(whenWords(x.when, o))}</em></span><ChevronRight size={18} aria-hidden="true" /></button></li>); };
  return (
    <>
      {advice.mode !== "empty" && <Panel id="grow-now" title={o.title} note={o.note} flush>
        {advice.conflicts.some((c) => c.season === "this") && <div className={s.clash}><Note tone="warn" icon={Ban}>{fill(o.clashes, { n: advice.conflicts.filter((c) => c.season === "this").length + 1 })}</Note></div>}
        {advice.now.length ? <ul className={s.ideas}>{advice.now.map(row)}</ul> : <Empty icon={Sprout} title={o.none} />}</Panel>}
      {advice.later.length > 0 && <Panel id="grow-later" title={o.later} note={o.laterNote} flush><ul className={s.ideas}>{advice.later.map(row)}</ul></Panel>}
    </>
  );
}

function Pair({ first }: { first: CropId | null }) {
  const { t } = useSay();
  const o = t.grow.pair;
  const [a, setA] = useState<CropId>(first && growChoices.crops.includes(first) && first !== "paddy" ? first : "maize");
  const [b, setB] = useState<CropId>("blackgram");
  const fit = usePairCheck(a, b);
  const options = growChoices.crops.map((c) => <option key={c} value={c}>{cropName(c)}</option>);
  const good = fit.verdict === "good" ? "good" : fit.verdict === "can-work" ? "info" : "bad";
  return (
    <Panel id="grow-pair" title={o.title} note={o.note}>
      <div className={s.pair}><Field label={o.a}>{(x) => <Select {...x} value={a} onChange={(e) => setA(e.target.value as CropId)}>{options}</Select>}</Field><Field label={o.b}>{(x) => <Select {...x} value={b} onChange={(e) => setB(e.target.value as CropId)}>{options}</Select>}</Field></div>
      <div aria-live="polite"><p className={s.verdict} data-tone={good}>{fit.verdict === "good" || fit.verdict === "can-work" ? <Check size={19} strokeWidth={2.6} aria-hidden="true" /> : <Ban size={18} aria-hidden="true" />}{o.verdict[fit.verdict]}</p><Reasons items={fit.reasons} /></div>
    </Panel>
  );
}

function Out({ advice }: { advice: Advice }) {
  const { t } = useSay();
  const o = t.grow.out;
  const [all, setAll] = useState(false);
  const rows = [...advice.plantBlocked.map((b) => ({ id: b.crop, name: cropName(b.crop), why: b.reasons.map((r) => r.text.en) })), ...advice.notHere.map((n) => ({ id: n.practice.id, name: n.practice.title.en, why: n.reasons.map((r) => r.text.en) }))];
  return (
    <Panel id="grow-out" title={o.title} note={rows.length ? o.note : o.none}>
      {rows.length > 0 && <ul className={s.out}>{(all ? rows : rows.slice(0, 4)).map((r) => <li key={r.id}><strong>{r.name}</strong><p>{r.why.slice(0, 2).join(" ")}</p></li>)}</ul>}
      {rows.length > 4 && <Button look="plain" onClick={() => setAll(!all)}>{all ? o.less : fill(o.more, { n: rows.length })}</Button>}
    </Panel>
  );
}

function Abroad({ open }: { open: (p: Practice) => void }) {
  const { t } = useSay();
  const o = t.grow.abroad;
  return (
    <Panel id="grow-abroad" title={o.title} note={o.note} flush>
      <ul className={s.ideas}>{growChoices.adapted.map((p) => <li key={p.id}><button type="button" onClick={() => open(p)}><span className={s.sign} data-far=""><Globe size={19} strokeWidth={1.9} aria-hidden="true" /></span><span><strong>{p.title.en}</strong><small>{p.gist.en}</small><em>{p.origin.where.en}</em></span><ChevronRight size={18} aria-hidden="true" /></button></li>)}</ul>
    </Panel>
  );
}
