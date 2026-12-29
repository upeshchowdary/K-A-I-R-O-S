"use client";
/** One season: every day is a line, and jobs, notes and money stand on the day they happened. Below it what is still to come, what was done, and the farmer's own notes. */
import { Calculator, CalendarClock, Check, ChevronLeft, ChevronRight, CalendarRange, IndianRupee, NotebookPen, Package, PenLine, Wheat, type LucideIcon } from "lucide-react";
import Link from "@/inside/Link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDemo, useHydrated } from "@/grain/app/data";
import { addDays, daysTo, useToday } from "@/grain/app/now";
import { useSize } from "../charts/kit";
import { useBooks, type SeasonId } from "../desk/data";
import { TONE } from "../desk/look";
import { Area, Badge, Button, ButtonLink, desk, Drawer, Empty, Facts, Field, Ghost, Input, Item, kit, Lined, List, Note, PageHead, Panel, say, Stepper, Tabs, type Tint } from "../kit";
import { useOwnFarm } from "../land/own";
import { dayIst, fill, monthShort, rupee, shortDay } from "../words";
import { cropId, CUT_AT, saveSeason, useSeasonLines, useSeasonMoney, useWork, type SeasonLine } from "./data";
import { NoteForm } from "./forms";
import { useChosen, usePlans } from "./plan-data";
import { goodDay } from "./sums";
import { cap, useSay } from "./words";

import s from "./season.module.css";

type Kind = "job" | "note" | "cost" | "sale";
interface Thing { id: string; day: string; kind: Kind; title: string; note?: string; amount?: number; open?: boolean; href?: string }
const KINDS: Kind[] = ["job", "note", "cost", "sale"];
const INK: Record<Kind, string> = { job: "#157a4c", note: "#7a5cc4", cost: TONE.spent, sale: TONE.sold };
/** A job that waits must not look ticked. */
const signOf = (y: Thing) => (y.kind === "job" && y.open ? { icon: CalendarClock, tint: "green" as Tint } : SIGN[y.kind]);
const SIGN: Record<Kind, { icon: LucideIcon; tint: Tint }> = { job: { icon: Check, tint: "green" }, note: { icon: NotebookPen, tint: "plain" }, cost: { icon: IndianRupee, tint: "amber" }, sale: { icon: IndianRupee, tint: "blue" } };

export function SeasonPage({ id }: { id: string }) {
  const { t } = useSay();
  const ready = useHydrated();
  const x = useSeasonLines().find((y) => y.id === id);
  if (!x) return ready ? <><PageHead title={t.season.missing} back={{ href: "/app/farm", label: t.season.back }} /><Panel id="gone" title={t.home.seasons}><Empty icon={CalendarRange} title={t.season.missing}><ButtonLink look="main" href="/app/farm">{t.season.back}</ButtonLink></Empty></Panel></> : <Ghost h="30rem" />;
  return <Full key={id} x={x} />;
}

/** Everything that belongs to the season, in the order it happened. */
function useThings(x: SeasonLine): Thing[] {
  const { job, reading, low } = useSay();
  const { open, done } = useWork();
  const money = useSeasonMoney(x.id);
  return useMemo(() => {
    const mine = new Set(x.fields.map((f) => f.id)), from = addDays(x.start, -30);
    const jobs = [...open, ...done].filter((j) => mine.has(j.job.fieldId)).map((j): Thing => ({ id: j.id, day: dayIst(j.when), kind: "job", title: job(j.job).title, note: j.job.field?.name.en, open: j.job.status !== "done", href: "/app/farm/tasks" }));
    const notes = x.fields.flatMap((f) => f.notes.map((n): Thing => { const r = reading(n); return { id: n.id, day: n.date, kind: "note", title: r.value ? `${r.name}, ${r.value}` : r.name, note: cap(low(f.name)), href: `/app/farm/fields/${f.id}?tab=notes` }; }));
    const cash = money.map((m): Thing => ({ id: m.id, day: m.day, kind: m.sale ? "sale" : "cost", title: m.what, amount: m.amount, open: m.planned, href: "/app/money/ledger" }));
    return [...jobs, ...notes, ...cash].filter((y) => y.day >= from && y.day <= addDays(x.end, 60)).sort((a, b) => a.day.localeCompare(b.day));
  }, [x, open, done, money, job, reading, low]);
}

type Tab = "calendar" | "done" | "notes";
function Full({ x }: { x: SeasonLine }) {
  const { t, low } = useSay();
  const o = t.season;
  const today = useToday();
  const all = useThings(x);
  const [off, setOff] = useState<Kind[]>([]);
  const [tab, setTab] = useState<Tab>(x.over ? "done" : "calendar");
  const [form, setForm] = useState<"note" | "season" | null>(null);
  const things = all.filter((y) => !off.includes(y.kind));
  const names = (l: typeof x.fields) => cap(l.map((f) => fill(t.home.the, { name: low(f.name) })).join(` ${t.home.and} `));
  const ripe = x.fields.filter((f) => f.state === "ready"), later = x.fields.filter((f) => f.harvest && f.harvest > today && f.state !== "ready").sort((a, b) => a.harvest!.localeCompare(b.harvest!)), first = later.filter((f) => f.harvest === later[0]!.harvest);
  const note = x.over ? fill(o.over, { a: shortDay(x.start), b: shortDay(x.end) }) : x.start > today ? fill(o.ahead, { day: shortDay(x.start) }) : [fill(o.dayOf, { a: x.day, b: x.days }), ripe.length ? fill(ripe.some((f) => f.grain && f.grain.value > f.aim) ? o.cutDry : o.cutNow, { names: names(ripe), n: ripe[0]!.aim }) : "", first.length ? fill(o.cut, { names: names(first), day: shortDay(first[0]!.harvest!) }) : ""].filter(Boolean).join(" ");
  return (
    <>
      <PageHead title={x.name.en} note={note} back={{ href: "/app/farm", label: o.back }}>{!x.over && <><Button icon={PenLine} onClick={() => setForm("season")}>{o.change}</Button><Button look="main" icon={NotebookPen} onClick={() => setForm("note")}>{o.did}</Button></>}</PageHead>
      {x.over && <div className={s.closed}><Note>{o.closed}</Note></div>}
      <Panel id="season-strip" title={o.strip} note={all.length ? o.stripNote : o.nothingYet} flush className={s.panel}>
        {all.length > 0 && <div className={s.kinds}>{KINDS.map((k) => { const mine = all.filter((y) => y.kind === k); return mine.length > 0 && <button key={k} type="button" aria-pressed={!off.includes(k)} onClick={() => setOff((v) => (v.includes(k) ? v.filter((z) => z !== k) : [...v, k]))}><i style={{ background: INK[k] }} />{o.kinds[k]}<span>{mine.length}</span></button>; })}<small>{o.pale}</small></div>}
        <Strip x={x} things={things} today={today} />
      </Panel>
      <div className={s.tabs}><Tabs name={o.tabs.name} on={tab} set={setTab} items={(["calendar", "done", "notes"] as const).map((id) => ({ id, label: o.tabs[id] }))} /></div>
      <div className={desk.grid}>
        <div className={`${desk.w8} ${desk.stack} ${s.stack}`}>
          {tab === "calendar" && <Calendar x={x} all={all} today={today} />}
          {tab === "done" && <Done all={all} add={x.over ? undefined : () => setForm("note")} />}
          {tab === "notes" && <Own x={x} edit={x.over ? undefined : () => setForm("season")} />}
        </div>
        <Money id={x.id as SeasonId} />
      </div>
      {form === "note" && <NoteForm fieldId={x.fields.length === 1 ? x.fields[0]!.id : undefined} kind="words" close={() => setForm(null)} />}
      {form === "season" && <Change x={x} close={() => setForm(null)} />}
    </>
  );
}

/** The strip itself. On a phone a day keeps its width and the strip slides, starting at today. */
function Strip({ x, things, today }: { x: SeasonLine; things: Thing[]; today: string }) {
  const { t } = useSay();
  const o = t.season;
  const [ref, room] = useSize();
  const scroll = useRef<HTMLDivElement>(null);
  const from = things[0] && things[0].day < x.start ? addDays(things[0].day, -4) : addDays(x.start, -4), last = things.at(-1)?.day ?? x.end, to = addDays(last > x.end ? last : x.end, 4);
  const n = daysTo(from, to) + 1, each = Math.max(room < 700 ? 7 : 4.6, (room - 44) / n), w = n * each, pad = 22;
  const X = (day: string) => pad + daysTo(from, day) * each + each / 2;
  const by = useMemo(() => { const m = new Map<string, Thing[]>(); for (const y of things) m.set(y.day, [...(m.get(y.day) ?? []), y]); return m; }, [things]);
  const days = [...by.keys()];
  const [at, setAt] = useState<string>(() => days.find((d) => d >= today) ?? days.at(-1) ?? today);
  const day = at >= from && at <= to ? at : today;
  const top = Math.max(1, ...things.map((y) => Math.abs(y.amount ?? 0)));
  const slide = (d: string) => { const el = scroll.current; if (el && el.scrollWidth > el.clientWidth) el.scrollTo({ left: X(d) - el.clientWidth / 2, behavior: "smooth" }); };
  // where the strip is wider than the page it opens on today
  const opening = Math.max(0, X(today < from ? from : today > to ? to : today) - room / 2);
  useEffect(() => { if (room && scroll.current) scroll.current.scrollLeft = opening; }, [room, opening]);
  const step = (dir: 1 | -1) => { const next = dir > 0 ? days.find((d) => d > day) : days.findLast((d) => d < day); if (next) { setAt(next); slide(next); } };
  const pick = (e: React.PointerEvent<SVGSVGElement>) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left; const near = days.filter((d) => Math.abs(X(d) - px) < Math.max(12, each)).sort((a, b) => Math.abs(X(a) - px) - Math.abs(X(b) - px))[0]; setAt(near ?? addDays(from, Math.max(0, Math.min(n - 1, Math.floor((px - pad) / each))))); };
  const BASE = 172, H = 214;
  // heads of jobs that stand close to each other take turns in height
  const levels = new Map<string, number>(); let prev: { x: number; l: number } | null = null;
  for (const y of things) if (y.kind === "job") { const px = X(y.day); const l: number = prev && px - prev.x < 24 ? (prev.l + 1) % 3 : 0; levels.set(y.id, l); prev = { x: px, l }; }
  const months: string[] = []; for (let m = `${from.slice(0, 7)}-01`; m <= to; m = `${addDays(m, 32).slice(0, 7)}-01`) months.push(m < from ? from : m);
  const here = by.get(day) ?? [];
  return (
    <>
      <div ref={ref} className={s.strip}>
        <div ref={scroll} className={s.scroll} tabIndex={0} role="group" aria-label={`${o.strip}. ${shortDay(day)}`} onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1); } }}>
          {room > 0 && <svg width={w + pad * 2} height={H} aria-hidden="true" onPointerDown={(e) => e.pointerType === "mouse" && pick(e)} onPointerMove={(e) => e.pointerType === "mouse" && e.buttons === 1 && pick(e)} onPointerUp={(e) => e.pointerType !== "mouse" && pick(e)}>
            {x.cut && <g><rect x={X(x.cut) - each / 2} y="26" width={Math.max(0, X(x.end) - X(x.cut) + each)} height={BASE - 26} rx="10" fill="#fdf3dc" /></g>}
            <rect x={X(day) - Math.max(each, 12) / 2} y="26" width={Math.max(each, 12)} height={BASE - 4} rx="6" className={s.here} />
            {months.map((m) => <text key={m} x={X(m) - each / 2} y={H - 6} className={s.month}>{monthShort(m)}</text>)}
            {Array.from({ length: n }, (_, i) => addDays(from, i)).map((d) => <line key={d} x1={X(d)} x2={X(d)} y1={BASE - (d.endsWith("-01") ? 18 : 11)} y2={BASE} strokeWidth={Math.min(3, each * 0.42)} className={s.day} data-gone={(d <= today && d >= x.start) || undefined} data-out={d < x.start || d > x.end || undefined} />)}
            {things.map((y) => { const px = X(y.day); if (y.kind === "job") { const cy = 62 + levels.get(y.id)! * 24; return <g key={y.id} opacity={y.open ? 1 : 0.95}><line x1={px} x2={px} y1={cy} y2={BASE} stroke={INK.job} strokeWidth="1.5" opacity=".55" /><circle cx={px} cy={cy} r="9" fill={y.open ? "#fff" : INK.job} stroke={INK.job} strokeWidth="2" />{!y.open && <path d={`M${px - 3.6} ${cy + 0.2}l2.6 2.7 4.8-5.3`} fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}</g>; }
              if (y.kind === "note") return <circle key={y.id} cx={px} cy={BASE + 11} r="4.500" fill={INK.note} />;
              const h = 16 + 90 * Math.sqrt(Math.abs(y.amount!) / top); return <rect key={y.id} x={px - Math.max(2, each * 0.42)} y={BASE - h} width={Math.max(4, each * 0.84)} height={h} rx="2" fill={INK[y.kind]} opacity={y.open ? 0.4 : 1} />; })}
            {today >= from && today <= to && <g><line x1={X(today)} x2={X(today)} y1="20" y2={BASE + 18} stroke="#113f2a" strokeWidth="1.500" /><rect x={X(today) - 27} y="2" width="54" height="22" rx="11" fill="#113f2a" /><text x={X(today)} y="17" textAnchor="middle" className={s.now}>{o.today}</text></g>}
            {x.cut && <text x={X(x.cut) - each / 2 + 10} y="44" className={s.gold}>{o.harvest}</text>}
          </svg>}
        </div>
      </div>
      <div className={s.card} aria-live="polite">
        <Button aria-label={o.earlier} title={o.earlier} disabled={!days.some((d) => d < day)} onClick={() => step(-1)}><ChevronLeft size={19} /></Button>
        <div><p><strong>{shortDay(day)}</strong><small>{day === today ? o.today : fill(t.home.dayOf, { a: Math.max(0, daysTo(x.start, day)), b: x.days })}</small></p>
          {here.length ? <ul>{here.map((y) => <li key={y.id}><i style={{ background: INK[y.kind] }} />{y.href ? <Link href={y.href}>{y.title}</Link> : y.title}<small>{[y.note, y.amount !== undefined ? rupee(y.amount) : null, y.kind === "job" ? (y.open ? o.open : o.done) : y.open ? o.planned : null].filter(Boolean).join(", ")}</small></li>)}</ul> : <p className={s.nothing}>{o.nothing}</p>}</div>
        <Button aria-label={o.later} title={o.later} disabled={!days.some((d) => d > day)} onClick={() => step(1)}><ChevronRight size={19} /></Button>
      </div>
    </>
  );
}

function Calendar({ x, all, today }: { x: SeasonLine; all: Thing[]; today: string }) {
  const { t, land, low } = useSay();
  const o = t.season.calendar;
  const cuts = x.fields.filter((f) => f.harvest && f.harvest >= today && f.state !== "ready").map((f): Thing & { icon: LucideIcon } => ({ id: `cut-${f.id}`, day: f.harvest!, kind: "job", title: fill(o.cutField, { name: low(f.name) }), note: cropId(f.crop) === "paddy" ? o.cutNote : o.cutNoteOther, href: `/app/farm/fields/${f.id}`, icon: Wheat }));
  const ahead = [...all.filter((y) => y.open), ...cuts].sort((a, b) => a.day.localeCompare(b.day));
  return (
    <>
      <Panel id="season-ahead" title={o.ahead} flush>{ahead.length ? <List>{ahead.map((y) => <Item key={y.id} icon={"icon" in y ? (y as { icon: LucideIcon }).icon : signOf(y).icon} tint={"icon" in y ? "amber" : signOf(y).tint} title={y.title} note={y.note ?? cap(t.season.planned)} end={y.day < today ? t.home.late : shortDay(y.day)} endNote={y.amount !== undefined ? rupee(y.amount) : undefined} href={y.href} />)}</List> : <Empty icon={CalendarRange} title={o.none} note={o.noneNote}><ButtonLink href="/app/farm/tasks">{t.home.allJobs}</ButtonLink></Empty>}</Panel>
      <Panel id="season-fields" title={o.fields} flush>{x.fields.length ? <ul className={s.fields}>{x.fields.map((f) => <li key={f.id}><Link href={`/app/farm/fields/${f.id}`}><span><strong>{f.name}</strong><small>{[land(f.acres), f.crop ? f.variety || f.crop : f.untold ? "" : t.states.rest].filter(Boolean).join(", ")}</small></span>{f.grown !== null && f.day !== null ? <span className={s.grow}><Lined n={f.long / 5} fills={[{ from: 0, to: (f.grown * f.long) / 5, tone: f.state === "ready" ? "#d99a28" : TONE.profit }]} /></span> : <span className={s.grow} />}<span className={s.left}>{f.harvest ? (f.harvest <= today ? t.home.dueNow : fill(t.home.dueIn, { n: daysTo(today, f.harvest) })) : t.stages[f.stage]}</span><ChevronRight size={17} aria-hidden="true" /></Link></li>)}</ul> : <p className={s.pad}>{o.noFields}</p>}</Panel>
    </>
  );
}

function Done({ all, add }: { all: Thing[]; add?: () => void }) {
  const { t } = useSay();
  const o = t.season.list;
  const rows = all.filter((y) => !y.open).reverse();
  const months = [...new Set(rows.map((y) => y.day.slice(0, 7)))];
  return (
    <Panel id="season-done" title={o.title} note={rows.length ? fill(o.count, { n: rows.length }) : undefined} flush>
      {rows.length ? months.map((m) => <div key={m} className={s.monthly}><h3>{monthShort(`${m}-01`)} {m.slice(0, 4)}</h3><List>{rows.filter((y) => y.day.startsWith(m)).map((y) => <Item key={y.id} icon={SIGN[y.kind].icon} tint={SIGN[y.kind].tint} title={y.title} note={y.note ?? t.season[y.kind === "sale" ? "sale" : "cost"]} end={y.amount !== undefined ? rupee(y.amount) : shortDay(y.day)} endNote={y.amount !== undefined ? shortDay(y.day) : undefined} href={y.href} />)}</List></div>)
        : <Empty icon={NotebookPen} title={o.none} note={o.noneNote}>{add && <Button look="main" onClick={add}>{t.season.did}</Button>}</Empty>}
    </Panel>
  );
}

function Own({ x, edit }: { x: SeasonLine; edit?: () => void }) {
  const { t } = useSay();
  const o = t.season.notes;
  const n = x.note, any = n?.sowDate || n?.targetMoisture || n?.note;
  const [chosen] = useChosen();
  const plans = usePlans().flatMap((p) => { const c = p.seasonId === x.id && !p.old ? p.options.find((y) => y.id === chosen[p.id]) : undefined; return c ? [{ id: p.id, name: t.plans.ways[c.id]?.short ?? c.label.en }] : []; });
  return (
    <Panel id="season-notes" title={o.title} tools={any && edit ? <Button look="plain" icon={PenLine} onClick={edit}>{t.one.change}</Button> : undefined}>
      {any ? <><Facts rows={[[o.began, shortDay(x.start)], [o.aim, fill(o.aimIs, { n: n?.targetMoisture ?? CUT_AT })]]} />{n?.note && <div className={s.words}><Note><strong>{o.words}.</strong> {n.note}</Note></div>}<div className={s.words}><Badge tone="good">{t.onPhone}</Badge></div></>
        : <Empty icon={NotebookPen} title={o.none}>{edit && <Button look="main" onClick={edit}>{t.season.change}</Button>}</Empty>}
      {plans.length > 0 && <div className={s.words}><Facts rows={plans.map((p) => [o.plan, <Link key={p.id} className={s.link} href={`/app/farm/scenarios/${p.id}`}>{p.name}</Link>])} /></div>}
    </Panel>
  );
}

function Money({ id }: { id: SeasonId }) {
  const { t } = useSay();
  const o = t.season.money;
  const b = useBooks(id), own = useOwnFarm();
  const top = Math.max(b.sold, b.spent, 1), n = Math.max(10, Math.ceil(top / 1000));
  return (
    <div className={`${desk.w4} ${desk.stack} ${s.stack}`}>
      <Panel id="season-money" title={o.title} tools={own ? undefined : <Badge tone="plain">{t.sample}</Badge>}>
        {b.sold || b.spent ? <dl className={s.sums}>{([["sold", b.sold, TONE.sold], ["spent", b.spent, TONE.spent]] as const).filter(([, v]) => v > 0).map(([k, v, tone]) => <div key={k}><dt>{o[k]}</dt><dd>{rupee(v)}</dd><Lined n={n} fills={[{ from: 0, to: v / 1000, tone }]} /></div>)}<div data-total=""><dt>{b.now < 0 ? o.back : o.left}</dt><dd>{rupee(Math.abs(b.now))}</dd></div></dl> : <p className={s.nothing}>{o.none}</p>}
      </Panel>
      <Panel id="season-go" title={t.one.go.title} flush><List><Item icon={IndianRupee} tint="blue" title={o.all} href="/app/money/ledger" /><Item icon={Package} tint="amber" title={o.stock} href="/app/inputs" /><Item icon={Calculator} tint="green" title={o.plans} href="/app/farm/scenarios" /></List></Panel>
    </div>
  );
}

function Change({ x, close }: { x: SeasonLine; close: () => void }) {
  const { t } = useSay();
  const o = t.season.form;
  const was = useDemo((y) => y.seasonNotes[x.id]);
  const [day, setDay] = useState(x.start);
  const [aim, setAim] = useState(Number(was?.targetMoisture) || CUT_AT);
  const [words, setWords] = useState(was?.note ?? "");
  const [bad, setBad] = useState("");
  const form = useRef<HTMLFormElement>(null), sent = useRef(false);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (sent.current) return;
    if (!goodDay(day, addDays(x.end, -366), addDays(x.end, -1))) { setBad(o.beganBad); return; }
    sent.current = true;
    say(o.saved, saveSeason(x.id, { sowDate: day, targetMoisture: String(aim), note: words.trim().slice(0, 280) || undefined }));
    form.current?.closest("dialog")?.querySelector<HTMLButtonElement>("header button")?.click();
  };
  return (
    <Drawer title={o.title} note={x.name.en} close={close}>
      <form ref={form} className={kit.form} onSubmit={save} noValidate>
        <Field label={o.began} hint={o.beganHint} error={bad}>{(a) => <Input {...a} type="date" value={day} min={addDays(x.end, -366)} max={addDays(x.end, -1)} onChange={(e) => setDay(e.target.value)} />}</Field>
        <Field label={o.aim} hint={o.aimHint}>{() => <Stepper label={o.aim} value={aim} set={setAim} min={14} max={26} unit="%" />}</Field>
        <Field label={o.words} hint={o.wordsHint} optional>{(a) => <Area {...a} rows={4} maxLength={280} value={words} onChange={(e) => setWords(e.target.value)} />}</Field>
        <Button type="submit" look="main" big>{o.save}</Button>
      </form>
    </Drawer>
  );
}
