"use client";
/** Every field on one line, and behind each line its season: greenness from above, what was measured, what is left to do. */
import { ArrowRight } from "lucide-react";
import Link from "@/inside/Link";
import { useFields, useHealth, useJobs, useNotes } from "@/grain/app/data";
import { daysTo, useNow, useToday } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { useFieldRows } from "../board/data";
import { longOf } from "../farm/sums";
import { useMarked } from "../land/own";
import { useLooks } from "../land/seen";
import { dayTag, fill, landOf, shortDay } from "../words";
import { CropTile } from "./icons";
import { T, TONE } from "./look";
import { Badge, Drawer, Lined, Lines, Panel, Row, slide, Spark, useSort } from "./parts";
import s from "./desk.module.css";

export const STATES = { good: "good", look: "warn", ready: "info", rest: "plain", fresh: "plain", untold: "plain" } as const;
/** A real satellite passes every few days and clouds are common: only after this many days without a clear picture is it worth a walk. */
const BLIND_DAYS = 20;
export type How = "strong" | "growing" | "thin" | "bare";
export const howGreen = (v: number): How => (v >= 0.6 ? "strong" : v >= 0.4 ? "growing" : v >= 0.2 ? "thin" : "bare");

export function useFieldStates() {
  const plots = useFields();
  const health = useHealth();
  const today = useToday(), looks = useLooks(useMarked());
  return useFieldRows().map((f) => {
    const variety = plots.find((p) => p.id === f.id)?.variety?.en ?? "";
    const seen = health.filter((h) => h.fieldId === f.id && h.index === "NDVI").sort((a, b) => a.date.localeCompare(b.date));
    const last = seen.findLast((h) => h.value != null) ?? null;
    const cloudy = !!last && (f.marked ? daysTo(last.date, today) > BLIND_DAYS : seen.at(-1)!.value == null);
    const values = seen.flatMap((h) => (h.value == null ? [] : [h.value]));
    const by = values.length > 1 ? values.at(-1)! - values.at(-2)! : null;
    const long = longOf(variety), clear = values.slice(-2);
    // two clear pictures in a row that show little green on a crop that should cover the ground by now
    const thin = f.marked && !!f.crop && f.day !== null && f.day >= 40 && f.day < long * 0.85 && clear.length > 1 && clear.every((v) => v < 0.3);
    // a ripe crop that stood green and is bare now has most likely been cut
    const mown = f.marked && f.stage === "mature" && clear.length > 1 && clear.every((v) => v < 0.25) && Math.max(...values) >= 0.5;
    const state: keyof typeof STATES = f.untold ? "untold" : !f.crop ? "rest" : f.stage === "mature" ? "ready" : cloudy || thin ? "look" : !last && !f.last ? "fresh" : "good";
    return { ...f, variety, thin: thin && !cloudy, mown: mown && !cloudy, sky: f.marked ? looks[f.id]?.status ?? ("wait" as const) : null, long, seen, last, cloudy, state, values, trend: by === null ? ("one" as const) : by > 0.03 ? ("up" as const) : by < -0.03 ? ("down" as const) : ("same" as const), grown: f.day === null || !f.crop ? null : Math.min(1, f.day / long), reading: f.last };
  });
}

export function FieldDrawer({ id, close }: { id: string; close: () => void }) {
  const { d } = useI18n();
  const one = useFieldStates().find((f) => f.id === id);
  if (!one) return null;
  return <Drawer title={one.name} note={[one.crop, one.variety, landOf(d.inside.farm.units, one.acres)].filter(Boolean).join(", ")} close={close}><Detail id={one.id} seen={one.seen.map((h) => ({ x: T(h.date), day: h.date, y: h.value == null ? null : Math.round(h.value * 100) }))} /></Drawer>;
}

export function FieldTable({ open }: { open: (id: string) => void }) {
  const { d } = useI18n();
  const t = d.inside.desk.fields;
  const g = d.inside.stage.green, l = d.inside.land;
  const now = useNow().getTime(), size = (n: number) => landOf(d.inside.farm.units, n);
  const rows = useFieldStates(), growing = rows.filter((f) => f.crop).length;
  const { sorted, th } = useSort(rows, { field: (f) => f.name, crop: (f) => f.crop, stage: (f) => f.grown, next: (f) => f.next?.when ?? null, state: (f) => Object.keys(STATES).indexOf(f.state) }, { by: "next", down: false });
  const look = rows.filter((f) => f.state === "look").map((f) => f.name.toLowerCase());
  return (
    <Panel id="fields" title={t.title} note={!growing ? t.leadNone : fill(growing === 1 ? t.leadOne : t.lead, { n: growing, look: look.length ? fill(look.length === 1 ? t.look : t.lookMany, { names: look.join(", ") }) : t.allGood })} flush>
      <div className={`${s.scroll} ${s.wideOnly}`}><table className={s.table}><thead><tr>{th("field", t.field)}{th("stage", t.stage)}<th scope="col">{t.green}</th>{th("next", t.next)}{th("state", t.state)}</tr></thead>
        <tbody>{sorted.map((f) => (
          <Row key={f.id} {...slide} data-press="" onClick={() => open(f.id)}>
            <th scope="row"><span className={s.who}><CropTile state={f.state} /><span><button type="button">{f.name}</button><small>{[size(f.acres), f.variety].filter(Boolean).join(", ")}</small></span></span></th>
            <td>{f.grown !== null ? <span className={s.stage}><Lined n={f.long / 5} size="s" fills={[{ from: 0, to: (f.grown * f.long) / 5, tone: f.state === "ready" ? "#d99a28" : TONE.profit }]} />{fill(t.day, { n: f.day! })}</span> : "–"}</td>
            <td><span className={s.green}>{f.values.length > 1 && <Spark values={f.values} w={54} h={24} />}<span>{f.last ? g[f.trend] : ""}<small>{f.last ? fill(f.cloudy ? t.cloudy : t.seen, { day: shortDay(f.last.date) }) : f.sky ? l.health[f.sky === "seen" ? "cloudy" : f.sky] : f.seen.length ? t.unseen : d.inside.farm.home.unshaped}</small></span></span></td>
            <td>{f.next ? <>{d.inside.jobs[f.next.id]?.short ?? f.next.title}<small>{dayTag(f.next.when, now)}</small></> : <span className={s.quiet}>{t.nothing}</span>}</td>
            <td><Badge tone={STATES[f.state]}>{t.states[f.state]}</Badge></td>
          </Row>
        ))}</tbody></table></div>
      <ul className={`${s.list} ${s.phoneOnly}`}>{rows.map((f) => <li key={f.id}><button type="button" onClick={() => open(f.id)}><CropTile state={f.state} /><span><strong>{f.name}</strong><small>{f.crop && f.day !== null ? `${size(f.acres)}, ${fill(t.day, { n: f.day }).toLowerCase()}` : size(f.acres)}</small></span><span><Badge tone={STATES[f.state]}>{t.states[f.state]}</Badge></span></button></li>)}</ul>
    </Panel>
  );
}

function Detail({ id, seen }: { id: string; seen: { x: number; day: string; y: number | null }[] }) {
  const { d } = useI18n();
  const t = d.inside.desk.fields;
  const every = useNotes(id);
  const notes = every.filter((n) => !every.some((x) => x.correctionOf === n.id)).sort((a, b) => b.date.localeCompare(a.date));
  const jobs = useJobs().filter((j) => j.fieldId === id && j.status !== "done");
  return (
    <>
      <h3>{t.jobs}</h3>
      <ul className={s.lines}>{jobs.length ? jobs.map((j) => <li key={j.id}><span>{d.inside.jobs[j.id]?.short ?? j.title.en}<small>{d.inside.jobs[j.id]?.note}</small></span><strong>{shortDay(j.due)}</strong></li>) : <li>{t.noJobs}</li>}</ul>
      <h3>{t.readings}</h3>
      <ul className={s.lines}>{notes.length ? notes.slice(0, 5).map((n) => <li key={n.id}><span>{d.inside.today.readings[n.type.en] ?? n.type.en}<small>{shortDay(n.date)}</small></span><strong>{n.value}{n.unit ? ` ${n.unit}` : ""}</strong></li>) : <li>{t.noReadings}</li>}</ul>
      <h3>{t.greenTitle}</h3>
      {seen.filter((x) => x.y !== null).length > 1 ? <Lines label={t.greenTitle} height={180} right={14} series={[{ id: "green", tone: TONE.profit, area: true, points: seen }]} from={seen[0]!.x} to={seen.at(-1)!.x} ticks={[seen[0]!, seen.at(-1)!].map((x) => ({ at: x.x, text: shortDay(x.day) }))} format={(v) => `${v}%`} marks={seen.map((x) => x.x)} tip={(i) => <><strong>{seen[i]!.y === null ? t.clouds : `${seen[i]!.y}%`}</strong><p>{shortDay(seen[i]!.day)}</p></>} extra={({ x, y }) => seen.map((p) => p.y !== null && <circle key={p.x} cx={x(p.x)} cy={y(p.y)} r="3.500" fill="#fff" stroke={TONE.profit} strokeWidth="2" />)} />
        : <ul className={s.lines}>{seen.length ? seen.map((x) => <li key={x.x}><span>{shortDay(x.day)}</span><strong>{x.y === null ? t.clouds : `${x.y}%`}</strong></li>) : <li>{t.unseen}</li>}</ul>}
      <Link href={`/app/farm/fields/${id}`} className={s.go}>{t.open}<ArrowRight size={16} /></Link>
    </>
  );
}
