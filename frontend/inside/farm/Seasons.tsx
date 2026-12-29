"use client";
/** Every season on one calendar of counted lines: a line is five days. What is gone is green, the time to cut is gold, and today runs through them all. */
import { ChevronRight } from "lucide-react";
import Link from "@/inside/Link";
import { useState } from "react";
import { daysTo, useToday } from "@/grain/app/now";
import { Badge, Lined, Panel, Switch } from "../kit";
import { fill, monthShort, shortDay } from "../words";
import { useSeasonLines, type SeasonLine } from "./data";
import { cap, useSay } from "./words";
import s from "./farm.module.css";

const next = (m: string) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); };
export function Seasons({ className }: { className?: string }) {
  const { t, low } = useSay();
  const h = t.home;
  const today = useToday();
  const all = useSeasonLines();
  const [past, setPast] = useState(false);
  const seasons = all.filter((x) => past || !x.over).sort((a, b) => a.start.localeCompare(b.start));
  const old = all.some((x) => x.over);
  if (!all.length) return null;
  const shown = seasons.length ? seasons : all;
  const from = `${shown[0]!.start.slice(0, 7)}-01`, last = shown.map((x) => x.end).sort().at(-1)!, to = `${next(last.slice(0, 7))}-01`;
  const days = daysTo(from, to), at = (day: string) => `${Math.min(100, Math.max(0, (daysTo(from, day) / days) * 100))}%`;
  const months: string[] = [];
  for (let m = from.slice(0, 7); m < to.slice(0, 7); m = next(m)) months.push(m);
  // the harvest that comes first and has not been cut yet
  const cut = shown.flatMap((x) => (x.cut && !x.over ? x.fields.filter((f) => f.harvest && f.harvest >= x.cut! && f.crop).map((f) => ({ name: low(f.name), day: f.harvest! })) : [])).filter((x) => x.day >= today).sort((a, b) => a.day.localeCompare(b.day));
  const first = cut.filter((x) => x.day === cut[0]!.day), now = shown.flatMap((x) => (x.over ? [] : x.fields.filter((f) => f.state === "ready" && !f.mown)));
  const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} ${h.and} ${names.at(-1)!}` : names[0]!);
  const note = [now.length ? fill(h.cutNow, { names: cap(list(now.map((f) => fill(h.the, { name: low(f.name) })))) }) : "", first.length ? fill(now.length ? h.cutThen : h.seasonsNote, { names: list(first.map((x) => fill(h.the, { name: x.name }))), day: shortDay(first[0]!.day) }) : ""].filter(Boolean).join(" ");
  return (
    <Panel id="farm-seasons" title={h.seasons} className={className} note={note || h.seasonsNone}>
      <div className={s.years}>
        <div className={s.months} aria-hidden="true">{months.map((m, i) => <span key={m} style={{ left: at(`${m}-01`) }} data-thin={(months.length > 12 && i % 2 === 1) || undefined} data-under={(today >= from && Math.abs(daysTo(`${m}-08`, today)) < days / 22) || undefined} data-near={(today >= from && Math.abs(daysTo(`${m}-10`, today)) < days / 11) || undefined}>{monthShort(`${m}-01`)}</span>)}</div>
        <ul>{shown.map((x) => <Line key={x.id} x={x} at={at} today={today} />)}</ul>
        {today >= from && today <= to && <span className={s.today} style={{ left: at(today) }}><b>{h.today}</b></span>}
      </div>
      <div className={s.yearFoot}><ul>{(["gone", "ahead", "cut"] as const).map((k) => <li key={k}><i data-kind={k} />{h.key[k]}</li>)}<li>{h.lineDays}</li></ul>{old && <div><Switch label={h.past} on={past} set={setPast} /></div>}</div>
    </Panel>
  );
}

function Line({ x, at, today }: { x: SeasonLine; at: (d: string) => string; today: string }) {
  const { t } = useSay();
  const h = t.home;
  const gone = Math.min(x.days, x.day), cut = x.cut ? daysTo(x.start, x.cut) : null;
  const wide = parseFloat(at(x.end)) - parseFloat(at(x.start));
  return (
    <li>
      <Link href={`/app/farm/seasons/${x.id}`}>
        <span className={s.who}><strong>{x.name.en}</strong><small>{x.fields.map((f) => f.name).join(", ") || x.crop.en}</small><Badge tone={x.over ? "plain" : "good"}>{x.over ? h.over : fill(h.dayOf, { a: gone, b: x.days })}</Badge><ChevronRight size={16} aria-hidden="true" /></span>
        <span className={s.track}>
          <span style={{ left: at(x.start), width: `${wide}%` }}><Lined size="l" n={x.days / 5} fills={x.over ? [{ from: 0, to: x.days / 5, tone: "#a9b9b0" }] : [...(cut !== null ? [{ from: Math.max(cut, 0) / 5, to: x.days / 5, tone: "#f0cf8a" }] : []), { from: 0, to: gone / 5, tone: cut !== null && gone > cut ? "linear-gradient(90deg, #157a4c, #d99a28)" : "#157a4c" }]} /></span>
        </span>
        <span className={s.marks}><small style={{ left: at(x.start) }}>{fill(h.started, { day: shortDay(x.start) })}</small>{x.over ? <small data-end="" style={{ right: `${100 - parseFloat(at(x.end))}%` }}>{fill(h.ended, { day: shortDay(x.end) })}</small> : x.cut && <small data-end="" style={{ right: `${100 - parseFloat(at(x.end))}%` }}>{fill(h.cut, { day: shortDay(x.cut) })}</small>}</span>
        {!x.over && x.fields.some((f) => f.planted && f.harvest) && <span className={s.beds}>{x.fields.map((f) => f.planted && f.harvest && <span key={f.id}><b style={{ right: `${100.8 - parseFloat(at(f.planted))}%`, maxWidth: `max(4rem, ${parseFloat(at(f.planted)) - 0.8}%)` }}>{f.name}</b><span style={{ left: at(f.planted), width: `${parseFloat(at(f.harvest)) - parseFloat(at(f.planted))}%` }}><Lined size="s" n={f.long / 5} fills={[{ from: 0, to: Math.min(f.long, Math.max(0, daysTo(f.planted, today))) / 5, tone: f.state === "ready" ? "#d99a28" : f.state === "look" ? "#e0a24a" : "#6db38d" }]} /></span><small style={{ left: `calc(${at(f.harvest)} + .5rem)` }}>{f.harvest <= today ? h.dueNow : fill(h.dueIn, { n: daysTo(today, f.harvest) })}</small></span>)}</span>}
      </Link>
    </li>
  );
}
