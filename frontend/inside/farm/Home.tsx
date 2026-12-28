"use client";
/** My farm: how the fields are doing, in one sentence and in rows of plants; then the seasons on one calendar, the jobs and the weather. */
import { ArrowRight, Calculator, Check, CloudDrizzle, CloudRain, Leaf, List as ListIcon, Map as MapIcon, MapPinned, NotebookPen, Plus, Sprout, SquarePen, Sun, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "@/inside/Link";
import { useState, type CSSProperties } from "react";
import { useDemo, useHydrated } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { useDaysAhead, useHours } from "../desk/data";
import { TONE } from "../desk/look";
import { Badge, Button, ButtonLink, desk, Drawer, Empty, Ghost, Lined, Panel, say, Tile } from "../kit";
import { clock, dayTag, fill } from "../words";
import { TONES, usePatches, useWork, type Patch } from "./data";
import { FieldForm, NoteForm } from "./forms";
import { LandView, type Sign } from "../land/LandView";
import { useMarked, usePlaces } from "../land/own";
import { apart, piecesOf } from "../land/cut";
import { factOf } from "../desk/Stage";
import lv from "../land/land.module.css";
import { Land, Thumb } from "./Land";
import { perPlant, shaped } from "./rows";
import { Seasons } from "./Seasons";
import { cap, useSay } from "./words";
import s from "./farm.module.css";

export function Home() {
  const { d } = useI18n();
  const { t, land } = useSay();
  const h = t.home;
  const ready = useHydrated();
  const patches = usePatches();
  const { now: air } = useHours();
  const [picked, setPicked] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [form, setForm] = useState<{ what: "note" | "field"; field?: string } | null>(null);
  const lands = useMarked(), places = usePlaces(), l = d.inside.land;
  const [placeId, setPlace] = useState<string | null>(null);
  const place = places.find((p) => p.id === placeId && places.length > 1) ?? null;
  const change = (id: string) => setForm({ what: "field", field: id });
  usePageControl("farm", (p) => {
    if (typeof p.selectFieldId === "string") setPicked(p.selectFieldId);
    if (p.openObs === true) setForm({ what: "note" });
    if (p.openAddField === true) setForm({ what: "field" });
  });
  const pick = (id: string | null) => { if (id && innerWidth <= 700) setSheet(id); else setPicked((o) => (id === o ? null : id)); };
  const one = patches.find((p) => p.id === picked) ?? null;
  const isMarked = (id: string) => lands.some((x) => x.id === id), drawn = (id: string) => (lands.length ? isMarked(id) : shaped(id));
  const known = patches.filter((p) => drawn(p.id)), rest = known.length ? patches.filter((p) => !drawn(p.id)) : [];
  const beds = (known.length ? known : patches).map((p) => ({ plot: p.plot, acres: p.acres }));
  const jobs = d.inside.jobs, now = useNow().getTime();
  const signs = (known.length ? known : patches).map((p) => ({ id: p.id, name: p.name, tone: TONES[p.state], fact: p.next && p.next.when - now < 72 * 3_600_000 ? `${jobs[p.next.id]?.short ?? p.next.title}, ${dayTag(p.next.when, now).replace(/^To/, "to")}` : t.states[p.state] }));
  const real: Sign[] = signs.map((n) => ({ ...n, fact: factOf(patches.find((p) => p.id === n.id)!, n.fact, l) }));
  // picking a name in the list below shows its place too
  const inView = (place ? place.lands : lands), far = places.length > 1 ? Math.max(...places.flatMap((a) => places.map((b) => apart(a.at, b.at)))) / 1000 : 0;
  const cuts = piecesOf(inView).length;
  const acres = patches.reduce((a, p) => a + p.acres, 0);
  const sheeted = patches.find((p) => p.id === sheet);
  const bar = (
    <div className={`${desk.bar} ${s.bar}`}><div><h1>{h.title}</h1><p>{fill(h.note, { fields: patches.length === 1 ? h.oneField : fill(h.fields, { n: patches.length }), land: land(acres) })}{places.length > 1 && `, ${fill(l.places, { n: places.length })}. ${fill(l.apart, { n: far < 10 ? Math.round(far * 10) / 10 : Math.round(far) })}`}</p></div>
      {patches.length > 0 && <div className={s.acts}><Button icon={Plus} onClick={() => setForm({ what: "field" })}>{h.addField}</Button><Button look="main" icon={NotebookPen} onClick={() => setForm({ what: "note", field: picked ?? undefined })}>{h.addNote}</Button></div>}</div>);
  const forms = <>{form?.what === "note" && <NoteForm fieldId={form.field} close={() => setForm(null)} />}{form?.what === "field" && <FieldForm key={form.field ?? "new"} old={patches.find((p) => p.id === form.field)?.field} close={() => setForm(null)} />}</>;
  if (!patches.length) return <>{bar}{ready ? <section className={s.stage}><Empty icon={Sprout} title={h.empty} note={h.emptyNote}><ButtonLink look="main" big icon={MapPinned} href="/app/maps?mark=new">{l.invite.mark}</ButtonLink> <Button big icon={Plus} onClick={() => setForm({ what: "field" })}>{h.addField}</Button></Empty></section> : <Ghost h="30rem" />}{forms}</>;
  return (
    <>
      {bar}
      <section className={s.stage} aria-labelledby="fields-now">
        <div className={s.scene} style={{ "--tall": `${8 + Math.ceil(cuts / 3) * 13}rem` } as CSSProperties}>
          <div className={s.say}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={one?.id ?? "all"} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}>
                {one ? <One p={one} close={() => setPicked(null)} note={() => setForm({ what: "note", field: one.id })} tell={() => change(one.id)} /> : <Lead patches={patches} tell={change} />}
              </motion.div>
            </AnimatePresence>
          </div>
          {lands.length ? (
            <LandView lands={inView} signs={real} picked={picked} focus={one && inView.some((x) => x.id === one.id) ? one.id : null} pick={pick} note={one?.field.ring ? l.shape : undefined} room={(w, hh, tall) => (tall ? { x: 8, y: 6, w: w - 16, h: hh - 12 } : { x: Math.max(w * 0.33, 420), y: 18, w: w - Math.max(w * 0.33, 420) - 24, h: hh - 132 })}>
              {places.length > 1 && !one && <div className={lv.chips} role="group" aria-label={l.which}><button type="button" aria-pressed={!place} onClick={() => setPlace(null)}>{l.all}</button>{places.map((p) => <button key={p.id} type="button" aria-pressed={place?.id === p.id} onClick={() => setPlace(p.id)}>{p.name ?? p.lands[0]!.name}</button>)}</div>}
            </LandView>
          ) : <><p className={lv.sample}>{known.length ? l.invite.sample : ""}<Link className={lv.go} href="/app/maps?mark=new"><MapPinned size={16} aria-hidden="true" />{l.invite.mark}</Link></p>
          <div className={s.view}><Land beds={beds} signs={signs} wind={air?.windKmh ?? 6} picked={picked} pick={pick} room={(w, hh, tall) => (tall ? { x: 12, y: 44, w: w - 24, h: hh - 62 } : { x: w * 0.1, y: 92, w: w * 0.885, h: hh - 168 })} /></div>
          <p className={s.legend}>{fill(known.length ? h.plant : h.plantPlain, { n: known.length ? 10 : perPlant(beds) })}</p></>}
        </div>
        {rest.length > 0 && <div className={s.apart}><div><strong>{h.unshaped}</strong><small>{h.unshapedNote}</small><Link href={`/app/maps?mark=${rest.find((p) => p.own)?.id ?? "new"}`}>{h.mark}<ArrowRight size={15} aria-hidden="true" /></Link></div><ul>{rest.map((p) => <li key={p.id}><button type="button" aria-pressed={picked === p.id} onClick={() => pick(p.id)}><Thumb bed={{ plot: p.plot, acres: p.acres }} scale={1.1} w={116} h={66} /><span><strong>{p.name}</strong><small>{land(p.acres)}</small></span></button></li>)}</ul></div>}
      </section>
      <div className={desk.grid}>
        <Seasons className={desk.w8} />
        <div className={`${desk.w4} ${desk.stack}`}><Jobs /><Air /></div>
      </div>
      <nav className={s.ask} aria-label={d.inside.desk.menu.plan}>
        {([["grow", "/app/farm/grow", Leaf], ["plans", "/app/farm/scenarios", Calculator]] as const).map(([id, href, icon]) => <Link key={id} href={href}><Tile big icon={icon} tint="green" /><span><strong>{h.ask[id]}</strong><small>{h.ask[`${id}Note`]}</small></span><ArrowRight size={18} aria-hidden="true" /></Link>)}
      </nav>
      {sheeted && <Drawer low title={sheeted.name} note={line(sheeted, t, land)} close={() => setSheet(null)}><OneFacts p={sheeted} /><div className={s.oneActs}>{sheeted.state === "untold" && <Button look="main" big icon={SquarePen} onClick={() => { setSheet(null); change(sheeted.id); }}>{l.tell}</Button>}<ButtonLink look="main" big href={`/app/farm/fields/${sheeted.id}`}>{h.open}<ArrowRight size={17} aria-hidden="true" /></ButtonLink><Button big icon={NotebookPen} onClick={() => { setSheet(null); setForm({ what: "note", field: sheeted.id }); }}>{h.addNote}</Button></div></Drawer>}
      {forms}
    </>
  );
}

type T = ReturnType<typeof useSay>["t"];
const line = (p: Patch, t: T, land: (n: number) => string) => [p.crop ? `${p.crop}${p.variety ? ` ${p.variety}` : ""}` : p.state === "untold" ? "" : t.states.rest, land(p.acres)].filter(Boolean).join(", ");

/** The answer to the page's question. */
function Lead({ patches, tell }: { patches: Patch[]; tell: (id: string) => void }) {
  const { t, low, day } = useSay();
  const l = useI18n().d.inside.land;
  const h = t.home;
  const crops = patches.filter((p) => p.crop), look = crops.filter((p) => p.state === "look"), ripe = crops.filter((p) => p.state === "ready"), fresh = crops.filter((p) => p.state === "fresh"), fine = crops.length - look.length - fresh.length;
  const mute = patches.filter((p) => p.state === "untold");
  if (mute.length && !crops.length) return (
    <>
      <h2 id="fields-now">{mute.length === 1 ? fill(l.lead.one, { name: low(mute[0]!.name) }) : fill(l.lead.many, { n: mute.length })}</h2>
      <p className={s.why}>{l.lead.note}</p>
      <div className={s.oneActs} style={{ marginTop: "1.1rem" }}>{mute.slice(0, 3).map((p, i) => <Button key={p.id} look={i ? "soft" : "main"} className={i ? s.quiet : undefined} icon={SquarePen} onClick={() => tell(p.id)}>{mute.length === 1 ? l.tell : p.name}</Button>)}</div>
      <p className={s.hint}><Link href="/app/farm/fields"><ListIcon size={16} aria-hidden="true" />{h.list}</Link></p>
    </>
  );
  const title = !crops.length ? h.noCrop : crops.length === 1 && fine ? h.oneFine : !fine ? (look.length ? h.noneFine : h.unmeasured) : fine < crops.length ? fill(h.fine, { a: fine, b: crops.length }) : fill(h.allFine, { n: crops.length });
  const lines = [
    ...ripe.map((p) => (p.mown ? fill(l.mown, { name: low(p.name), n: Math.round(p.last!.value! * 100), day: day(p.last!.date) }) : !p.grain ? fill(h.ready, { name: low(p.name) }) : fill(p.grain.value <= p.aim ? h.dryNow : h.readyGrain, { name: low(p.name), n: p.grain.value, day: day(p.grain.day), aim: p.aim }))),
    ...look.map((p) => p.thin ? fill(l.thin, { name: low(p.name), n: Math.round(p.last!.value! * 100), day: day(p.last!.date) }) : fill(h.look, { name: low(p.name), day: day(p.last?.date ?? null) })),
    ...(fresh.length ? [fill(fresh.length === 1 ? h.measure : h.measureMany, { name: low(fresh[0]!.name), n: fresh.length })] : []),
    ...(mute[0] ? [fill(l.lead.also, { name: low(mute[0].name) })] : []),
  ];
  return (
    <>
      <h2 id="fields-now">{title}</h2>
      {(crops.length ? (lines.length ? lines : [h.allGood]) : [h.noCropNote]).slice(0, 3).map((x) => <p key={x} className={s.why}>{x}</p>)}
      {crops.length ? <p className={s.hint}><Link href="/app/farm/fields"><ListIcon size={16} aria-hidden="true" />{h.list}</Link></p> : <ButtonLink look="main" icon={Leaf} href="/app/farm/grow">{h.next}</ButtonLink>}
    </>
  );
}

function One({ p, close, note, tell }: { p: Patch; close: () => void; note: () => void; tell: () => void }) {
  const { t, land } = useSay();
  const l = useI18n().d.inside.land;
  const h = t.home;
  return (
    <div className={s.one}>
      <button type="button" className={s.back} onClick={close}><X size={15} aria-hidden="true" />{h.all}</button>
      <h2 id="fields-now">{p.name}</h2>
      <p className={s.why}>{line(p, t, land)}</p>
      <OneFacts p={p} />
      <div className={s.oneActs}>{p.state === "untold" && <Button look="main" icon={SquarePen} onClick={tell}>{l.tell}</Button>}<ButtonLink look={p.state === "untold" ? "soft" : "main"} className={p.state === "untold" ? s.quiet : undefined} href={`/app/farm/fields/${p.id}`}>{h.open}<ArrowRight size={16} aria-hidden="true" /></ButtonLink><Button className={s.quiet} icon={NotebookPen} onClick={note}>{h.addNote}</Button>{p.field.ring && <ButtonLink className={s.quiet} icon={MapIcon} href={`/app/maps?selected=${p.id}`}>{l.onMap}</ButtonLink>}</div>
    </div>
  );
}
function OneFacts({ p }: { p: Patch }) {
  const { d } = useI18n();
  const { t, reading, day } = useSay();
  const h = t.home, l = d.inside.land;
  const now = useNow().getTime();
  const last = p.notes[0], said = last ? reading(last) : null;
  return (
    <div className={s.oneFacts}>
      {p.grown !== null && p.day !== null && p.crop && <div className={s.age}><p><span>{fill(h.day, { a: p.day, b: p.long })}</span><Badge tone={TONES[p.state]}>{t.states[p.state]}</Badge></p><Lined n={p.long / 5} fills={[{ from: 0, to: (p.grown * p.long) / 5, tone: p.state === "ready" ? "#d99a28" : TONE.profit }]} /></div>}
      <dl>
        <div><dt>{h.nextJob}</dt><dd>{p.next ? <>{d.inside.jobs[p.next.id]?.short ?? p.next.title}<small>{dayTag(p.next.when, now)}</small></> : h.noJob}</dd></div>
        {p.marked && <div><dt>{l.seen}</dt><dd>{p.last?.value != null ? <>{fill(l.seenIs, { n: Math.round(p.last.value * 100) })}<small>{day(p.last.date)}</small></> : l.health[p.sky === "seen" ? "cloudy" : p.sky ?? "wait"]}</dd></div>}
        <div><dt>{h.last}</dt><dd>{said ? <>{said.value ? `${said.name}: ${said.value}` : said.name}<small>{day(last!.date)}</small></> : h.noReading}</dd></div>
      </dl>
    </div>
  );
}

function Jobs() {
  const { t, job } = useSay();
  const h = t.home;
  const now = useNow().getTime();
  const { open } = useWork();
  const setTask = useDemo((x) => x.setTask);
  return (
    <Panel id="farm-jobs" title={h.jobsTitle} flush tools={open.length ? <Badge tone="plain">{fill(h.jobsNote, { n: open.length })}</Badge> : undefined}>
      <ul className={s.jobs}>
        <AnimatePresence initial={false} mode="popLayout">{open.slice(0, 3).map((j) => { const w = job(j.job); return (
          <motion.li key={j.id} layout exit={{ opacity: 0, x: 24 }} transition={{ type: "spring", stiffness: 480, damping: 40 }}>
            <button type="button" className={s.tick} aria-label={fill(h.finish, { job: w.short })} onClick={() => { setTask(j.id, "done"); say(fill(h.didIt, { job: w.short }), () => setTask(j.id, "todo")); }}><Check size={13} strokeWidth={3} aria-hidden="true" /></button>
            <span><strong>{w.short}</strong><small>{j.job.field?.name.en}</small></span><span className={s.due}>{j.when < now - 12 * 3_600_000 ? h.late : dayTag(j.when, now)}<small>{clock(j.when)}</small></span>
          </motion.li>); })}</AnimatePresence>
        {!open.length && <li className={s.none}>{h.jobsNone}</li>}
      </ul>
      <Link className={s.more} href="/app/farm/tasks">{h.allJobs}<ArrowRight size={16} aria-hidden="true" /></Link>
    </Panel>
  );
}

/** A week of weather, small: is it dry, and when to spray. */
function Air() {
  const { d } = useI18n();
  const { t } = useSay();
  const h = t.home, b = d.inside.stage.brief, w = d.inside.desk.weather;
  const now = useNow().getTime();
  const { days, dry, rain, lastDry } = useDaysAhead();
  const { status, reload, window: good, hours } = useHours();
  const at = (x: string) => Date.parse(x + ":00+05:30");
  const { day } = useSay();
  const note = !days.length ? undefined : `${!rain ? fill(b.dryAll, { n: days.length }) : dry === 0 ? cap(fill(b.wetNow, { rain: b.rains[rain.wet!] })) : dry === 1 ? fill(t.weather.soon, { rain: b.rains[rain.wet!] }) : fill(b.dry, { day: day(lastDry), rain: b.rains[rain.wet!] })}.`;
  return (
    <Panel id="farm-air" title={h.weather} note={note} flush>
      {!days.length ? <div className={s.wait}>{status === "error" ? <><p>{w.fail}</p><Button onClick={reload}>{w.again}</Button></> : <p role="status">{w.wait}</p>}</div> : <>
        <ol className={s.week}>{days.slice(0, 7).map((x, i) => { const Sky = !x.wet ? Sun : x.wet === "drops" ? CloudDrizzle : CloudRain; return <li key={x.day} data-wet={x.wet ? "" : undefined}><small>{i ? new Date(`${x.day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" }) : d.inside.stage.days.today}</small><Sky size={20} strokeWidth={1.8} role="img" aria-label={x.wet ? b.rains[x.wet] : d.inside.stage.days.dry} /><strong>{x.max == null ? "–" : `${Math.round(x.max)}°`}</strong></li>; })}</ol>
        {hours.length > 0 && <p className={s.spray}>{good ? fill(h.spray, { day: dayTag(at(good.start), now).replace(/^To/, "to"), from: clock(at(good.start)), to: clock(at(good.end)) }) : h.noSpray}</p>}
      </>}
      <Link className={s.more} href="/app/farm/weather">{h.weatherAll}<ArrowRight size={16} aria-hidden="true" /></Link>
    </Panel>
  );
}
