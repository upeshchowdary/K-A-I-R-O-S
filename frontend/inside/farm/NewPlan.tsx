"use client";
/** A new comparison in four short steps: the fields, the other ways, what the farmer can give, and a last look. Every answer is kept as it is made. */
import { ArrowLeft, ArrowRight, Check, Droplet, Droplets, RotateCcw, Trash2, Waves } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { useDemo, useHydrated } from "@/grain/app/data";
import { addDays, useToday } from "@/grain/app/now";
import { parseRupees } from "@/lib/format";
import { Badge, Button, ButtonLink, Choice, Empty, Facts, Field, Ghost, Input, kit, Note, PageHead, say, Stepper, Steps, Tick } from "../kit";
import { fill, rupee } from "../words";
import { useOwnFarm } from "../land/own";
import { cropId, useOpenSeason, usePatches } from "./data";
import { Thumb } from "./Land";
import { NO_DRAFT, SETS, SET_CENTS, newPlanId, useDraft, usePlans, type Draft } from "./plan-data";
import { breaks, centsOf, compare, scaleTo } from "./plans";
import { Lanes } from "./PlanList";
import { cap, useSay } from "./words";
import s from "./plans.module.css";

const WATER = { full: 1100, less: 900, little: 150 } as const;
type Water = keyof typeof WATER;
export function NewPlan({ from, field }: { from?: string; field?: string }) {
  const { t } = useSay();
  const ready = useHydrated();
  return ready ? <Form key={from ?? field ?? ""} from={from} field={field} /> : <><PageHead title={t.plans.form.title} back={{ href: "/app/farm/scenarios", label: t.plans.back }} /><Ghost h="26rem" /></>;
}

function Form({ from, field }: { from?: string; field?: string }) {
  const { t, land, low } = useSay();
  const p = t.plans, o = p.form;
  const router = useRouter();
  const today = useToday();
  const season = useOpenSeason();
  const patches = usePatches(), own = useOwnFarm();
  const old = usePlans().find((x) => x.id === from);
  const [kept, setKept] = useDraft();
  const first = useMemo<Draft>(() => {
    const start = patches.find((x) => x.id === field), kind = start ? (start.crop ? "paddy" : "empty") : "paddy", set = SETS[kind];
    const like: Draft = { title: "", fieldIds: start ? [start.id] : set.fieldIds.filter((id) => patches.some((x) => x.id === id)), chosen: set.options.filter((x) => x.kind === "alternative").slice(0, 2).map((x) => x.id), cash: own ? "" : String(set.limits.cash / 100), water: kind === "empty" ? "little" : "full", labour: set.limits.labourDays, step: 0 };
    if (old) return { ...like, title: old.title.en, fieldIds: old.fieldIds.filter((id) => patches.some((x) => x.id === id)), chosen: old.options.filter((x) => x.kind === "alternative").map((x) => x.id), cash: String(old.limits.cash / 100), water: (Object.keys(WATER) as Water[]).find((k) => old.limits.waterMm >= WATER[k]) ?? "little", labour: old.limits.labourDays };
    return like;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the starting answers are read once, when the form opens
  }, []);
  // a comparison that is copied or begun from a field starts fresh; otherwise the kept draft goes on
  const [d, setD] = useState<Draft>(() => (from || field ? first : { ...first, ...clean(kept, patches.map((x) => x.id)) }));
  const [bad, setBad] = useState("");
  const [way, setWay] = useState(1);
  const head = useRef<HTMLHeadingElement>(null), sent = useRef(false);
  const put = (x: Partial<Draft>) => { setBad(""); const next = { ...d, ...x }; setD(next); setKept(() => next); };
  const fields = patches.filter((x) => d.fieldIds.includes(x.id)), empty = fields.length > 0 && fields.every((x) => !x.crop && !x.untold), paddy = fields.length > 0 && fields.every((x) => cropId(x.crop) === "paddy");
  const kind = empty ? "empty" : "paddy", set = SETS[kind], cents = centsOf(fields.map((x) => x.acres));
  const ways = set.options.filter((x) => x.kind === "alternative"), chosen = d.chosen.filter((id) => ways.some((x) => x.id === id));
  const cash = parseRupees(d.cash), limits = { cash: cash ?? Number.MAX_SAFE_INTEGER /* not written yet: nothing is ruled out for it */, waterMm: WATER[d.water as Water] ?? WATER.full, labourDays: d.labour };
  const go = (step: number) => { setWay(step > d.step ? 1 : -1); put({ step }); requestAnimationFrame(() => { head.current?.focus({ preventScroll: true }); scrollTo({ top: 0, behavior: "smooth" }); }); };
  const next = () => {
    if (d.step === 0) { const why = !fields.length ? o.fieldsBad : fields.some((x) => x.untold) ? o.fieldsUntold : empty || paddy ? "" : fields.some((x) => x.crop) && fields.some((x) => !x.crop) ? o.fieldsMixed : o.fieldsOther; if (why) { setBad(why); return; } }
    if (d.step === 1 && !chosen.length) { setBad(o.waysBad); return; }
    if (d.step === 2 && cash === null) { setBad(o.cashBad); return; }
    go(d.step + 1);
  };
  const asked = { fieldIds: fields.map((x) => x.id), cents, seasonId: season, chosen, limits, created: today, expires: addDays(today, 30) };
  const run = () => {
    if (sent.current) return;
    if (!chosen.length) { setBad(o.waysBad); return; }
    if (cash === null) { setBad(o.cashBad); return; }
    sent.current = true;
    const id = newPlanId(), title = d.title.trim() || fill(o.autoName, { fields: cap(fields.map((x) => low(x.name)).join(` ${t.home.and} `)), n: chosen.length + 1 });
    useDemo.getState().addScenario(compare(set, SET_CENTS[kind], { id, title: title.slice(0, 120), ...asked }));
    setKept(() => NO_DRAFT);
    router.push(`/app/farm/scenarios/${id}`);
  };
  if (!patches.length) return <><PageHead title={o.title} back={{ href: "/app/farm/scenarios", label: p.back }} /><section className={s.form}><Empty icon={Waves} title={o.noFields}><ButtonLink look="main" href="/app/farm/fields?add=1">{t.home.addField}</ButtonLink></Empty></section></>;
  const titles = [o.fields, o.ways, o.limits, o.check], notes = [o.fieldsNote, o.waysNote, o.limitsNote, fill(o.scaled, { land: land(cents / 100) })];
  return (
    <>
      <PageHead title={o.title} back={{ href: "/app/farm/scenarios", label: p.back }} note={o.kept}><Button icon={RotateCcw} onClick={() => { const was = d; setWay(-1); setD({ ...first, step: 0 }); setKept(() => NO_DRAFT); say(o.cleared, () => { setD(was); setKept(() => was); }); }}>{o.clear}</Button></PageHead>
      <div className={s.beside}><div className={s.form}>
        <Steps names={o.steps} at={d.step} />
        <AnimatePresence mode="wait" initial={false} custom={way}>
          <motion.div key={d.step} initial={{ opacity: 0, x: 26 * way }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 * way }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
            <h2 ref={head} tabIndex={-1}>{titles[d.step]}</h2><p className={s.formNote}>{notes[d.step]}</p>
            {d.step === 0 && <div className={kit.form}>
              <ul className={s.picks}>{patches.map((x) => <li key={x.id} data-on={d.fieldIds.includes(x.id) || undefined}><Tick on={d.fieldIds.includes(x.id)} set={(v) => put({ fieldIds: v ? [...d.fieldIds, x.id] : d.fieldIds.filter((y) => y !== x.id) })} label={x.name} note={[land(x.acres), x.crop ? `${x.crop}${x.variety ? ` ${x.variety}` : ""}` : x.untold ? t.states.untold : t.states.rest].join(", ")} /><Thumb bed={{ plot: x.plot, acres: x.acres }} scale={0.72} w={92} h={50} /></li>)}</ul>
              <Field label={o.name} hint={o.nameHint} optional>{(a) => <Input {...a} autoComplete="off" maxLength={80} value={d.title} onChange={(e) => put({ title: e.target.value })} />}</Field>
            </div>}
            {d.step === 1 && <><div className={s.today}><Check size={18} strokeWidth={2.6} aria-hidden="true" /><span><strong>{p.ways[set.options[0]!.id]!.name}</strong><small>{o.today}</small></span></div>
              <ul className={s.picks}>{ways.map((x) => <li key={x.id} data-on={chosen.includes(x.id) || undefined}><Tick on={chosen.includes(x.id)} set={(v) => { if (v && chosen.length >= 3) { setBad(o.waysMany); return; } put({ chosen: v ? [...chosen, x.id] : chosen.filter((y) => y !== x.id) }); }} label={<>{p.ways[x.id]!.name}{x.support === "assumed-yield" && <> <Badge tone="warn">{o.guess}</Badge></>}</>} note={p.ways[x.id]!.note} /></li>)}</ul></>}
            {d.step === 2 && <div className={kit.form}>
              <Field label={o.cash}>{(a) => <Input {...a} inputMode="numeric" autoComplete="off" before="₹" value={d.cash} onChange={(e) => put({ cash: e.target.value.replace(/[^\d,.]/g, "").slice(0, 11) })} />}</Field>
              <div className={s.group}><p>{o.water}</p><Choice wide label={o.water} on={(d.water in WATER ? d.water : "full") as Water} set={(v) => put({ water: v })} items={([["full", Waves], ["less", Droplets], ["little", Droplet]] as const).map(([id, icon]) => ({ id, icon, tint: "blue" as const, ...o.waters[id] }))} /></div>
              <Field label={o.labour}>{() => <Stepper label={o.labour} value={d.labour} set={(v) => put({ labour: v })} min={0} max={400} step={2} unit={o.days} />}</Field>
            </div>}
            {d.step === 3 && <><ul className={s.check}>{chosen.map((id) => { const x = scaleTo(ways.find((y) => y.id === id)!, cents, SET_CENTS[kind]), over = breaks(x, limits); return <li key={id} data-over={over.some((y) => y !== "labour") || undefined}><span><strong>{p.ways[id]!.name}</strong><small>{over.length ? over.map((y) => fill(o.over[y], { n: y === "cash" ? rupee(x.cashNeed / 100) : x.labourDays })).join(". ") : o.fits}</small></span><button type="button" aria-label={fill(o.away, { plan: p.ways[id]!.short.toLowerCase() })} onClick={() => put({ chosen: chosen.filter((y) => y !== id) })}><Trash2 size={18} aria-hidden="true" /></button></li>; })}</ul>
              <Facts rows={[[o.steps[0], fields.map((x) => x.name).join(", ")], [o.cash, cash === null ? t.none : rupee(cash / 100)], [o.water, o.waters[(d.water in WATER ? d.water : "full") as Water].label], [o.labour, `${d.labour} ${o.days}`]]} /></>}
          </motion.div>
        </AnimatePresence>
        {bad && <div className={s.bad} role="alert"><Note tone="bad">{bad}</Note></div>}
        <div className={kit.foot}>{d.step > 0 ? <Button big icon={ArrowLeft} onClick={() => go(d.step - 1)}>{o.prev}</Button> : <ButtonLink big href="/app/farm/scenarios">{o.cancel}</ButtonLink>}{d.step < 3 ? <Button look="main" big onClick={next}>{o.next}<ArrowRight size={18} aria-hidden="true" /></Button> : <Button look="main" big icon={Check} onClick={run}>{o.run}</Button>}</div>
      </div>
      <aside className={s.soFar} aria-labelledby="so-far"><h2 id="so-far">{o.soFar}</h2>{fields.length && (empty || paddy) ? <><p>{fill(o.soFarNote, { land: land(cents / 100) })}</p><Lanes options={compare(set, SET_CENTS[kind], { id: "", title: "", ...asked }).options} /></> : <p>{o.soFarNone}</p>}</aside></div>
    </>
  );
}
/** A draft from an earlier visit, or from the older page, keeps only what still makes sense. */
export function clean(k: Partial<Draft>, ids: string[]): Partial<Draft> {
  const out: Partial<Draft> = {};
  if (typeof k.title === "string") out.title = k.title.slice(0, 80);
  if (Array.isArray(k.fieldIds)) { const mine = k.fieldIds.filter((x) => ids.includes(x)); if (mine.length) out.fieldIds = mine; }
  if (Array.isArray(k.chosen)) out.chosen = k.chosen.filter((x) => typeof x === "string").slice(0, 3);
  if (typeof k.cash === "string") out.cash = k.cash;
  if (typeof k.water === "string" && k.water in WATER) out.water = k.water;
  if (typeof k.labour === "number" && Number.isFinite(k.labour)) out.labour = k.labour;
  if (typeof k.step === "number") out.step = Math.min(3, Math.max(0, Math.trunc(k.step)));
  return out;
}
