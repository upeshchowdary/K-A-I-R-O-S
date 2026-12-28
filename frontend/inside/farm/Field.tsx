"use client";
/** One field: how it stands in a sentence, the field itself in rows, its life as counted lines, then what to do, what the satellite sees, soil and water, and every note. */
import { ArrowRight, BookOpen, Calculator, CalendarRange, Camera, Check, CloudOff, Droplets, Leaf, Map as MapIcon, NotebookPen, PenLine, Plus, Satellite, Sprout, SquarePen, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "@/inside/Link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { catalog, moveDay, useDemo, useHealth, useHydrated, useNotes, useShift } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import type { IndexObservation } from "@/lib/demo/types";
import { useHours } from "../desk/data";
import { T, TONE } from "../desk/look";
import { Badge, Button, ButtonLink, desk, Empty, Facts, Ghost, Item, Lined, Lines, List, Note, PageHead, Panel, say, Tabs } from "../kit";
import { clock, dayTag, fill, shortDay } from "../words";
import { readingOf, removeNote, TONES, usePatches, useSeasonLines, useWork, type Patch, type ReadingId } from "./data";
import { FieldForm, JobForm, NoteForm, useOwn } from "./forms";
import { howGreen } from "../desk/FieldTable";
import { LandView } from "../land/LandView";
import { soilOf, useMarked } from "../land/own";
import { askLooks } from "../land/seen";
import { Land } from "./Land";
import { Life } from "./Life";
import { perPlant, shaped } from "./rows";
import { useSay } from "./words";
import f from "./farm.module.css";
import s from "./field.module.css";

type Tab = "overview" | "health" | "soil" | "notes";
const TABS: Tab[] = ["overview", "health", "soil", "notes"];
type Form = { what: "note"; kind?: ReadingId | "words" } | { what: "job" } | { what: "field" } | null;

export function FieldPage({ id, tab: first, tell }: { id: string; tab?: string; tell?: boolean }) {
  const { t } = useSay();
  const o = t.one;
  const ready = useHydrated();
  const p = usePatches().find((x) => x.id === id);
  if (!p) return ready ? <><PageHead title={o.missing} back={{ href: "/app/farm/fields", label: o.back }} /><Panel id="gone" title={t.fields.title}><Empty icon={Sprout} title={o.missing} note={o.missingNote}><ButtonLink look="main" href="/app/farm/fields">{o.all}</ButtonLink></Empty></Panel></> : <Ghost h="34rem" />;
  return <Full key={id} p={p} first={TABS.includes(first as Tab) ? (first as Tab) : "overview"} tell={!!tell && p.state === "untold"} />;
}

function Full({ p, first, tell }: { p: Patch; first: Tab; tell: boolean }) {
  const { t, land, low, day } = useSay();
  const o = t.one;
  const router = useRouter();
  const own = useOwn(p.id);
  const { now: air } = useHours();
  const [tab, setTabIn] = useState<Tab>(first);
  const [form, setForm] = useState<Form>(tell ? { what: "field" } : null);
  const l = useI18n().d.inside.land, marked = useMarked().filter((x) => x.id === p.id);
  const [layer, setLayer] = useState<"NDVI" | "NDMI">("NDVI");
  const setTab = (x: Tab) => { setTabIn(x); history.replaceState(history.state, "", x === "overview" ? location.pathname : `${location.pathname}?tab=${x}`); };
  usePageControl("field_detail", (c) => {
    const to = { overview: "overview", satellite: "health", soilWater: "soil", observations: "notes" }[String(c.tab)] as Tab | undefined;
    if (to) setTab(to);
    if (c.layer === "NDVI" || c.layer === "NDMI") { setLayer(c.layer); setTab("health"); }
    if (c.openObs === true) setForm({ what: "note" });
  });
  const beds = useMemo(() => [{ plot: p.plot, acres: p.acres }], [p.plot, p.acres]);
  const said = answer(p, t, day, l);
  return (
    <>
      <section className={`${f.stage} ${s.top}`} aria-labelledby="field-name">
        <div className={s.scene}>
          <div className={s.lead}>
            <Link className={s.back} href="/app/farm/fields"><ArrowRight size={15} aria-hidden="true" />{o.back}</Link>
            <h1 id="field-name">{p.name}</h1>
            <p className={s.what}><Badge tone={TONES[p.state]}>{t.states[p.state]}</Badge><span>{[p.crop ? `${p.crop}${p.variety ? ` ${p.variety}` : ""}` : null, land(p.acres)].filter(Boolean).join(", ")}</span></p>
            {said.map((x) => <p key={x} className={s.why}>{x}</p>)}
            <div className={s.acts}>{p.untold && <Button look="main" icon={SquarePen} onClick={() => setForm({ what: "field" })}>{l.tell}</Button>}<Button look={p.untold ? "soft" : "main"} icon={NotebookPen} onClick={() => setForm({ what: "note" })}>{o.addNote}</Button>{!p.crop && !p.untold && <ButtonLink icon={Leaf} href={`/app/farm/grow?field=${p.id}`}>{o.say.plantNext}</ButtonLink>}{own && !p.untold && <Button icon={PenLine} onClick={() => setForm({ what: "field" })}>{o.change}</Button>}</div>
          </div>
          {marked.length ? <LandView lands={marked} focus={p.id} note={l.shape} room={(w, h, tall) => (tall ? { x: 8, y: 10, w: w - 16, h: h - 14 } : { x: Math.max(w * 0.4, 430), y: 6, w: w - Math.max(w * 0.4, 430) - 24, h: h - 92 })} /> : <><div className={s.view}><Land beds={beds} wind={air?.windKmh ?? 6} room={(w, h, tall) => (tall ? { x: 22, y: 34, w: w - 44, h: h - 58 } : { x: w * 0.4, y: 66, w: w * 0.55, h: h - 118 })} /></div>
          <p className={s.shape}>{fill(o.plant, { shape: shaped(p.id) ? o.shape : o.plain, n: shaped(p.id) ? 10 : perPlant(beds) })}</p></>}
        </div>
        <Life p={p} />
      </section>
      <div className={s.tabs}><Tabs name={o.tabs.name} on={tab} set={setTab} items={TABS.map((id) => ({ id, label: o.tabs[id] }))} /></div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          {tab === "overview" && <Overview p={p} open={setForm} go={setTab} />}
          {tab === "health" && <Health p={p} layer={layer} setLayer={setLayer} />}
          {tab === "soil" && <Soil p={p} open={setForm} />}
          {tab === "notes" && <Notes p={p} open={setForm} />}
        </motion.div>
      </AnimatePresence>
      {form?.what === "note" && <NoteForm fieldId={p.id} kind={form.kind} close={() => setForm(null)} />}
      {form?.what === "job" && <JobForm fieldId={p.id} close={() => setForm(null)} />}
      {form?.what === "field" && own && <FieldForm old={own} close={() => setForm(null)} gone={() => router.push("/app/farm/fields")} />}
      <span className="sr">{low(p.name)}</span>
    </>
  );
}

/** How the field stands, from what is really known about it: two sentences at most. */
function answer(p: Patch, t: ReturnType<typeof useSay>["t"], day: (d: string | null) => string, l: ReturnType<typeof useI18n>["d"]["inside"]["land"]): string[] {
  const o = t.one.say;
  if (p.untold) return [...(p.last?.value != null ? [fill(l.seenNote, { is: l.is[howGreen(p.last.value)], day: day(p.last.date) })] : []), l.lead.note];
  if (p.state === "rest") return [o.rest];
  if (p.mown) return [fill(l.mownOne, { n: Math.round(p.last!.value! * 100), day: day(p.last!.date) })];
  if (p.state === "ready") return [p.grain ? fill(p.grain.value <= p.aim ? o.dryNow : o.ready, { n: p.grain.value, day: day(p.grain.day), aim: p.aim }) : o.ripe];
  const water = p.water ? (p.water.value > 0 ? fill(o.water, { n: p.water.value }) : o.dry) : null;
  const seen = p.thin ? fill(l.thinOne, { n: Math.round(p.last!.value! * 100), day: day(p.last!.date) }) : p.state === "look" ? fill(o.look, { day: day(p.last?.date ?? null) }) : !p.last ? null : fill({ up: o.greener, down: o.paler, same: o.same, one: o.oneSeen }[p.trend], { day: day(p.last.date) });
  const wrote = p.wrote ? fill(o.wrote, { day: day(p.wrote.date), words: p.wrote.type.en.replace(/[.\s]+$/, "") }) : null; // the farmer's own words count as much as a picture
  const out = [seen, water].filter((x): x is string => !!x);
  return [...(out.length ? out : [wrote ? o.unmeasured : o.fresh]), ...(wrote ? [wrote] : [])];
}

function Overview({ p, open, go }: { p: Patch; open: (f: Form) => void; go: (t: Tab) => void }) {
  const { t, land, job, reading, day, low } = useSay();
  const o = t.one;
  const now = useNow().getTime();
  const setTask = useDemo((x) => x.setTask);
  const jobs = useWork().open.filter((j) => j.job.fieldId === p.id);
  const season = useSeasonLines().find((x) => x.id === p.seasonId);
  const seen = new Set<string>(), latest = p.notes.filter((n) => { const k = readingOf(n.type.en) ?? n.type.en; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 3);
  return (
    <div className={desk.grid}>
      <div className={`${desk.w8} ${desk.stack} ${s.stack}`}>
        <Panel id="here-jobs" title={o.jobs.title} flush tools={<Button look="plain" icon={Plus} onClick={() => open({ what: "job" })}>{o.jobs.add}</Button>}>
          <ul className={s.jobs}><AnimatePresence initial={false} mode="popLayout">{jobs.map((j) => { const w = job(j.job); return (
            <motion.li key={j.id} layout exit={{ opacity: 0, x: 24 }} transition={{ type: "spring", stiffness: 480, damping: 40 }}>
              <button type="button" className={f.tick} aria-label={fill(t.home.finish, { job: w.short })} onClick={() => { setTask(j.id, "done"); say(fill(t.home.didIt, { job: w.short }), () => setTask(j.id, "todo")); }}><Check size={13} strokeWidth={3} aria-hidden="true" /></button>
              <span><strong>{w.title}</strong><small>{w.why}</small></span><span className={f.due}>{j.when < now - 12 * 3_600_000 ? t.home.late : dayTag(j.when, now)}<small>{clock(j.when)}</small></span>
            </motion.li>); })}</AnimatePresence>{!jobs.length && <li className={s.none}>{o.jobs.none}</li>}</ul>
          <Link className={f.more} href="/app/farm/tasks">{o.jobs.open}<ArrowRight size={16} aria-hidden="true" /></Link>
        </Panel>
        <Panel id="here-last" title={o.last.title} tools={latest.length ? <Button look="plain" onClick={() => go("notes")}>{o.last.all}</Button> : undefined}>
          {latest.length ? <ul className={s.meters}>{latest.map((n) => { const r = reading(n), v = parseFloat(n.value), top = { water: 10, grain: 30, shoots: 20 }; return (
            <li key={n.id}><p><span>{r.name}</span><small>{day(n.date)}</small></p>{r.value && <strong>{r.value}</strong>}
              {r.id && Number.isFinite(v) && <><Lined n={Math.max(top[r.id], v)} fills={[{ from: 0, to: v, tone: r.id === "water" ? TONE.sold : r.id === "grain" ? (v <= p.aim ? TONE.profit : "#d99a28") : TONE.profit }]} /><small>{o.last.line[r.id]}{r.id === "grain" ? `. ${fill(o.last.aim, { n: p.aim })}` : ""}</small></>}{n.note && <small>{n.note.en}</small>}</li>); })}</ul>
            : <Empty icon={NotebookPen} title={o.last.none} note={o.last.noneNote}><Button look="main" onClick={() => open({ what: "note" })}>{o.addNote}</Button></Empty>}
        </Panel>
      </div>
      <div className={`${desk.w4} ${desk.stack} ${s.stack}`}>
        <Panel id="here-facts" title={o.facts.title}><Facts rows={[[o.facts.size, land(p.acres)], [o.facts.crop, p.crop ?? (p.untold ? t.none : o.facts.nothing)], ...(p.crop ? [[o.facts.variety, p.variety || t.none], [o.facts.planted, day(p.planted)]] as [string, string][] : []), [o.facts.water, t.field.waters[p.field.irrigation.en as keyof typeof t.field.waters] ?? p.field.irrigation.en], [o.facts.soil, p.field.soilType.en.replace(/\s*\(.*\)$/, "")], [o.facts.season, season?.name.en ?? t.none]]} /></Panel>
        <Panel id="here-go" title={o.go.title} flush><List>
          {season && <Item icon={CalendarRange} tint="green" title={fill(o.go.season, { name: season.name.en })} note={o.go.seasonNote} href={`/app/farm/seasons/${season.id}`} />}
          <Item icon={Leaf} tint="green" title={o.go.grow} note={o.go.growNote} href={`/app/farm/grow?field=${p.id}`} />
          <Item icon={Calculator} tint="amber" title={o.go.plans} note={o.go.plansNote} href={`/app/farm/scenarios/new?field=${p.id}`} />
          <Item icon={MapIcon} tint="blue" title={shaped(p.id) || p.marked ? o.go.map : o.mark} note={o.go.mapNote} href={p.marked ? `/app/maps?selected=${p.id}` : `/app/maps${p.own ? `?mark=${p.id}` : ""}`} />
        </List></Panel>
      </div>
      <span className="sr">{low(p.name)}</span>
    </div>
  );
}

function Health({ p, layer, setLayer }: { p: Patch; layer: "NDVI" | "NDMI"; setLayer: (x: "NDVI" | "NDMI") => void }) {
  const { t, day } = useSay();
  const h = t.one.health;
  const every = useHealth(p.id);
  const seen = useMemo(() => every.filter((x) => x.index === layer).sort((a, b) => a.date.localeCompare(b.date)), [every, layer]);
  const clear = seen.filter((x) => x.value != null);
  const [at, setAt] = useState<string | null>(null);
  const cur: IndexObservation | undefined = seen.find((x) => x.id === at) ?? seen.at(-1), last = clear.at(-1), pct = (v: number) => Math.round(v * 100);
  const points = useMemo(() => seen.map((x) => ({ x: T(x.date), y: x.value == null ? null : pct(x.value) })), [seen]);
  const none = !every.length || every.every((x) => x.value == null);
  const sick = <Panel id="here-sick" title={h.sick} note={h.sickNote}><ButtonLink className={s.wideButton} look="main" icon={Camera} href="/app/eye">{h.photo}</ButtonLink></Panel>;
  const l = useI18n().d.inside.land, lands = useMarked().filter((x) => x.id === p.id), sky = p.sky === "seen" ? "cloudy" : p.sky ?? "wait";
  if (none && p.marked) return <div className={desk.grid}><Panel id="here-health" title={h.title} className={desk.w8}><Empty icon={sky === "wait" ? Satellite : CloudOff} title={l.health[sky]} note={l.health[`${sky}Note`]}>{sky === "failed" && <Button look="main" onClick={() => askLooks(lands, true)}>{l.again}</Button>}</Empty></Panel><div className={desk.w4}>{sick}</div></div>;
  if (none) return <div className={desk.grid}><Panel id="here-health" title={h.title} className={desk.w8}><Empty icon={CloudOff} title={h.none} note={every.length ? h.smallNote : h.ownNote}>{!every.length && <ButtonLink icon={MapIcon} href="/app/maps">{t.one.mark}</ButtonLink>}</Empty></Panel><div className={desk.w4}>{sick}</div></div>;
  return (
    <div className={desk.grid}>
      <Panel id="here-health" title={h.title} className={desk.w8} note={last ? fill(layer === "NDVI" ? h.greenNote : h.wetNote, { n: pct(last.value!), day: day(last.date) }) : undefined} tools={<>{!p.marked && <Badge tone="plain">{t.sample}</Badge>}<Tabs name={h.which} on={layer} set={setLayer} items={[{ id: "NDVI", label: h.green }, { id: "NDMI", label: h.wet }]} /></>}>
        {clear.length > 1 ? <Lines key={layer} label={h.title} height={250} series={[{ id: layer, tone: layer === "NDVI" ? TONE.profit : TONE.sold, area: true, points }]} from={points[0]!.x} to={points.at(-1)!.x} ticks={(p.marked ? [seen[0]!, seen[Math.floor(seen.length / 2)]!, seen.at(-1)!] : seen).map((x) => ({ at: T(x.date), text: shortDay(x.date) }))} format={(v) => `${v}%`} marks={points.map((x) => x.x)} onAt={(i) => i !== null && setAt(seen[i]!.id)} tip={(i) => <><strong>{points[i]!.y === null ? h.clouds : `${points[i]!.y}%`}</strong><p>{shortDay(seen[i]!.date)}</p></>} extra={({ x, y }) => points.map((q) => q.y !== null && <circle key={q.x} cx={x(q.x)} cy={y(q.y)} r="4" fill="#fff" stroke={layer === "NDVI" ? TONE.profit : TONE.sold} strokeWidth="2" />)} />
          : last && <div className={s.single}><strong>{pct(last.value!)}%</strong><span>{h.oneTitle}, {day(last.date)}</span><Lined size="l" n={50} fills={[{ from: 0, to: pct(last.value!) / 2, tone: layer === "NDVI" ? TONE.profit : TONE.sold }]} /></div>}
        <p className={s.caveat}>{h.caveat}</p>
      </Panel>
      <div className={`${desk.w4} ${desk.stack} ${s.stack}`}>
        <Panel id="here-pictures" title={h.list} flush><ul className={s.pictures}>{[...seen].reverse().map((x) => <li key={x.id}><button type="button" aria-pressed={cur?.id === x.id} onClick={() => setAt(x.id)}>{x.value == null ? <CloudOff size={18} aria-hidden="true" /> : <Satellite size={18} aria-hidden="true" />}<span><strong>{day(x.date)}</strong><small>{fill(h.clear, { n: x.coveragePct })}{x.quality === "stale" ? `, ${h.old.toLowerCase()}` : ""}</small></span><b>{x.value == null ? h.clouds : `${pct(x.value)}%`}</b></button></li>)}</ul>
          {cur && cur.value == null && last && <div className={s.pad}><Button onClick={() => setAt(last.id)}>{h.back}</Button></div>}</Panel>
        {sick}
      </div>
    </div>
  );
}

function Soil({ p, open }: { p: Patch; open: (f: Form) => void }) {
  const { t, day } = useSay();
  const h = t.one.soil;
  const shift = useShift();
  const water = p.notes.filter((n) => readingOf(n.type.en) === "water").slice(0, 6), mine = soilOf(useMarked().find((x) => x.id === p.id)), soil = mine.length ? mine : catalog.SOIL.filter((x) => x.fieldId === p.id);
  const top = Math.max(10, ...water.map((n) => parseFloat(n.value) || 0));
  return (
    <div className={desk.grid}>
      <div className={`${desk.w7} ${desk.stack} ${s.stack}`}>
        <Panel id="here-water" title={h.water} note={water[0] ? fill(h.waterNow, { n: water[0].value, day: day(water[0].date) }) : undefined} tools={<Button look="plain" icon={Plus} onClick={() => open({ what: "note", kind: "water" })}>{h.add}</Button>}>
          {water.length ? <><ul className={s.depths}>{water.map((n) => <li key={n.id}><span>{day(n.date)}</span><Lined n={top} fills={[{ from: 0, to: parseFloat(n.value) || 0, tone: TONE.sold }]} /><strong>{n.value} cm</strong></li>)}</ul><p className={s.unit}>{h.waterLine}</p></> : <Empty icon={Droplets} title={h.waterNone} note={t.readings.water.hint}><Button look="main" onClick={() => open({ what: "note", kind: "water" })}>{h.add}</Button></Empty>}
        </Panel>
        {p.crop === "Paddy" && <Note tone="info" icon={BookOpen}><strong>{h.save}.</strong> {h.saveNote} <Link className={s.link} href="/app/knowledge/kn-awd-irrigation">{h.read}</Link></Note>}
      </div>
      <Panel id="here-soil" title={h.soil} className={desk.w5} tools={soil.length && !mine.length ? <Badge tone="plain">{t.sample}</Badge> : undefined}>
        {soil.length ? <ul className={s.soils}>{soil.map((x) => <li key={x.id}><p><strong>{h.names[x.property.en] ?? x.property.en}</strong><b>{x.value}{x.unit ? (x.unit === "%" ? "%" : ` ${x.unit}`) : ""}</b></p><small>{h.tell[x.property.en]}</small><small>{h.kinds[x.kind]}, {day(mine.length ? x.date : moveDay(x.date, shift))}. {x.depthCm === "surface" ? h.surface : fill(h.depth, { n: x.depthCm })}.{x.kind === "coarse-estimate" ? ` ${h.estimate}` : ""}</small></li>)}</ul> : <Empty icon={Sprout} title={h.none} note={h.noneNote} />}
      </Panel>
    </div>
  );
}

function Notes({ p, open }: { p: Patch; open: (f: Form) => void }) {
  const { t, reading, day } = useSay();
  const h = t.one.notes;
  const mine = useDemo((x) => x.observations);
  const every = useNotes(p.id);
  return (
    <Panel id="here-notes" title={h.title} note={every.length ? fill(h.count, { n: every.length }) : undefined} flush tools={every.length ? <Button look="plain" icon={Plus} onClick={() => open({ what: "note" })}>{t.one.addNote}</Button> : undefined}>
      {every.length ? <ul className={s.notes}><AnimatePresence initial={false}>{every.map((n) => { const r = reading(n), own = mine.some((x) => x.id === n.id), old = every.some((x) => x.correctionOf === n.id); return (
        <motion.li key={n.id} layout="position" exit={{ opacity: 0, x: 20 }} data-old={old || undefined}>
          <time dateTime={n.date}>{day(n.date)}</time>
          <span><strong>{r.name}</strong>{n.note && <small>{n.note.en}</small>}</span>
          {n.correctionOf ? <Badge tone="info">{h.correction}</Badge> : old ? <Badge tone="plain">{h.corrected}</Badge> : own ? <Badge tone="good">{h.yours}</Badge> : <Badge tone="plain">{t.sample}</Badge>}
          <b>{r.value}</b>
          {own ? <button type="button" className={s.bin} aria-label={fill(h.removeOf, { what: r.name })} title={h.remove} onClick={() => say(t.note.removed, removeNote(n.id))}><Trash2 size={17} /></button> : <i />}
        </motion.li>); })}</AnimatePresence></ul> : <Empty icon={NotebookPen} title={h.none} note={h.noneNote}><Button look="main" onClick={() => open({ what: "note" })}>{t.one.addNote}</Button></Empty>}
    </Panel>
  );
}
