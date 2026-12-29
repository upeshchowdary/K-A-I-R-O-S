"use client";
/** Live weather, read for work: now, then 48 hours with one line for each hour a farmer can spray, cut or dry, then the days ahead with two forecasts side by side. */
import { ArrowRight, ChevronDown, CircleCheck, CloudDrizzle, CloudOff, CloudRain, Droplets, ExternalLink, RefreshCw, Siren, Sun, TriangleAlert, Umbrella, Wheat, Wind } from "lucide-react";
import Link from "@/inside/Link";
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { near, useHere, useWeather } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { districtPoint } from "@/lib/grow/agro-data";
import { useI18n } from "@/lib/i18n";
import { DISTRICTS } from "@/lib/grow/zones";
import { SPRAY_LIMITS } from "@/lib/maps/agro";
import { advisories, type LiveWeather } from "@/lib/weather";
import { useSize } from "../charts/kit";
import { wetness, type Wet } from "../desk/data";
import { Badge, Button, desk, Empty, Ghost, Lined, Note, PageHead, Panel, Select, Tile } from "../kit";
import { clock, dayIst, dayTag, dayWord, fill, hourIst, hourStart, shortDay } from "../words";
import { usePatches, useWork } from "./data";
import { agree, drySpell, hourFor, needsDry, runs, type Hour, type Why, type Work } from "./sums";
import { usePlaces } from "../land/own";
import { cap, useSay } from "./words";
import f from "./farm.module.css";
import s from "./weather.module.css";

const WORKS: Work[] = ["spray", "cut", "dry"];
const LEAST: Record<Work, number> = { spray: 2, cut: 3, dry: 4 };
const week = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
const same = (a: { lat: number; lon: number }, b: { lat: number; lon: number } | null) => !!b && Math.abs(a.lat - b.lat) < 0.002 && Math.abs(a.lon - b.lon) < 0.002;

export function Weather({ lat, lon }: { lat?: number; lon?: number }) {
  const { t } = useSay();
  const b = useI18n().d.inside.stage.brief;
  const o = t.weather;
  const now = useNow().getTime();
  const here = useHere(), mine = usePlaces().slice(1), land = useI18n().d.inside.land;
  /** null: wherever the farm is, also when a field is marked while the page is open */
  const [chosen, setAt] = useState<{ lat: number; lon: number } | null>(lat !== undefined && lon !== undefined ? { lat, lon } : null);
  const at = chosen ?? here;
  const [day, setDay] = useState<string | null>(null);
  const w = useWeather(at.lat, at.lon);
  const own = mine.find((p) => same(at, near(p.at))), place = same(at, here) ? "" : own ? `at:${own.id}` : DISTRICTS.find((x) => same(at, districtPoint(x))) ?? "other";
  usePageControl("weather", (p) => { if (typeof p.pickedDate === "string") setDay(p.pickedDate); if (p.refresh === true) w.reload(); });
  const go = (name: string) => { const field = mine.find((x) => `at:${x.id}` === name), p = field ? near(field.at) : name ? districtPoint(name) : here; if (!p) return; setAt(name ? { lat: p.lat, lon: p.lon } : null); setDay(null); history.replaceState(history.state, "", name ? `${location.pathname}?lat=${p.lat}&lon=${p.lon}` : location.pathname); };
  const d = w.data;
  const ahead = useMemo(() => (d ? d.days.filter((x) => x.date >= dayIst(now) && x.rainMm !== null) : []), [d, now]);
  const wetAt = ahead.findIndex((x) => wetness(x.rainMm ?? 0)), first = ahead[wetAt];
  const lead = !ahead.length ? "" : `${wetAt < 0 ? fill(b.dryAll, { n: ahead.length }) : wetAt === 0 ? cap(fill(b.wetNow, { rain: b.rains[wetness(first!.rainMm ?? 0)!] })) : wetAt === 1 ? fill(o.soon, { rain: b.rains[wetness(first!.rainMm ?? 0)!] }) : fill(b.dry, { day: shortDay(ahead[wetAt - 1]!.date), rain: b.rains[wetness(first!.rainMm ?? 0)!] })}. `;
  const head = (
    <PageHead title={o.title} back={{ href: "/app/farm", label: o.back }} note={d ? `${lead}${fill(o.fresh, { time: clock(Date.parse(d.fetchedAt)) })}.` : undefined}>
      <span className={s.place}><Select aria-label={o.place} value={place} onChange={(e) => go(e.target.value)}><option value="">{here.own ? (here.name ? fill(land.home, { place: here.name }) : land.homeMine) : o.home}</option>{mine.map((p) => <option key={p.id} value={`at:${p.id}`}>{p.name ? fill(land.home, { place: p.name }) : `${land.homeMine}, ${p.lands.map((l) => l.name).join(", ")}`}</option>)}{place === "other" && <option value="other">{o.other}</option>}{DISTRICTS.map((x) => <option key={x} value={x}>{x}</option>)}</Select></span>
      <Button className={s.again} icon={RefreshCw} aria-label={o.refresh} onClick={w.reload} disabled={w.status === "loading"}><span>{o.refresh}</span></Button>
    </PageHead>);
  if (!d) return <>{head}{w.status === "error" ? <Panel id="wx-fail" title={o.title}><Empty icon={CloudOff} title={o.fail} note={o.failNote}><Button look="main" icon={RefreshCw} onClick={w.reload}>{o.again}</Button></Empty></Panel> : <><Ghost h="25rem" /><span className="sr" role="status">{o.reading}</span></>}</>;
  return (
    <>
      {head}
      {w.status === "error" && <div className={s.old}><Note tone="warn" icon={CloudOff}>{fill(o.old, { time: clock(Date.parse(d.fetchedAt)) })} <button type="button" onClick={w.reload}>{o.again}</button></Note></div>}
      <Hours key={`${at.lat},${at.lon}`} d={d} now={now} />
      <div className={desk.grid}>
        <Days d={d} days={ahead} open={day} set={setDay} />
        <div className={`${desk.w4} ${desk.stack} ${s.stack}`}>{!place && <Mine days={ahead} now={now} />}<Warnings d={d} today={dayIst(now)} /><Past d={d} today={dayIst(now)} /></div>
      </div>
      <p className={s.source}><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">{o.source}</a></p>
    </>
  );
}

/** The two days as one ruler: heat and rain above, and under them a row for each kind of work. The finger or the arrow keys read any hour. */
function Hours({ d, now }: { d: LiveWeather; now: number }) {
  const { t } = useSay();
  const o = t.weather, q = o.hours;
  const [ref, room] = useSize();
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const from = hourStart(now), hours = useMemo<Hour[]>(() => d.hourly.filter((h) => Date.parse(h.time) >= from).map((h) => { const x = Date.parse(h.time); return { t: x, hour: Math.floor(hourIst(x)), temp: h.tempC, rain: h.rainProb, mm: h.rainMm, wind: h.windKmh ?? null, cloud: h.cloudPct ?? null }; }), [d.hourly, from]);
  const say = useMemo(() => WORKS.map((id) => { const why = hours.map((_, i) => hourFor(id, hours, i)); return { id, why, best: runs(why.map((x) => x === "good")).find((r) => r.to - r.from >= LEAST[id]) ?? null }; }), [hours]);
  if (hours.length < 6) return null;
  const n = hours.length, unit = Math.max(room < 700 ? 17 : 14, room / n), W = unit * n, H = 132, dawn = hours.findIndex((x) => x.hour >= 9 && x.hour < 17), on = Math.min(at ?? (hours[0]!.hour >= 6 && hours[0]!.hour < 18 ? 0 : Math.max(0, dawn)), n - 1), h = hours[on]!;
  const temps = hours.flatMap((x) => (x.temp === null ? [] : [x.temp])), lo = Math.min(...temps), hi = Math.max(...temps), X = (i: number) => (i + 0.5) * unit, Y = (v: number) => 34 + (1 - (v - lo) / (hi - lo || 1)) * 58;
  const line = hours.map((x, i) => (x.temp === null ? "" : `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(x.temp).toFixed(1)}`)).join("");
  const span = (r: { from: number; to: number }) => { const a = hours[r.from]!.t, b = hours[r.to - 1]!.t + 3_600_000; return fill(q.best, { day: r.from === 0 ? o.now : dayTag(a, now), from: clock(a), to: clock(b) }); };
  const say1 = (x: Hour) => `${x.temp === null ? "–" : Math.round(x.temp)}°, ${(x.rain ?? 0) >= 10 || (x.mm ?? 0) > 0 ? fill(q.chance, { n: x.rain ?? 0 }) : q.noRain}, ${o.wind.toLowerCase()} ${x.wind === null ? "–" : Math.round(x.wind)} km/h`;
  const pick = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); setAt(Math.max(0, Math.min(n - 1, Math.floor((e.clientX - r.left) / unit)))); };
  const c = d.current, sky = (c.rainMm ?? 0) > 0.1 ? 3 : c.cloudPct == null ? null : c.cloudPct < 30 ? 0 : c.cloudPct < 70 ? 1 : 2;
  const hourName = `${dayWord(h.t, now)}, ${on === 0 ? o.now.toLowerCase() : clock(h.t)}`;
  return (
    <section className={s.stage} aria-labelledby="wx-hours">
      <div className={s.top}>
        <div className={s.now}><p>{o.now}</p><strong>{c.tempC === null ? "–" : Math.round(c.tempC)}°</strong>{sky !== null && <span>{o.sky[sky]}</span>}</div>
        <ul className={s.facts}><li><Droplets size={17} aria-hidden="true" /><span>{o.damp}<b>{c.humidity === null ? t.none : `${Math.round(c.humidity)}%`}</b></span></li><li><Wind size={17} aria-hidden="true" /><span>{o.wind}<b>{c.windKmh === null ? t.none : fill(o.kmh, { n: Math.round(c.windKmh) })}</b></span></li><li><Wind size={17} aria-hidden="true" /><span>{o.gust}<b>{c.gustKmh === null ? t.none : fill(o.kmh, { n: Math.round(c.gustKmh) })}</b></span></li><li><Umbrella size={17} aria-hidden="true" /><span>{o.rain}<b>{c.rainMm === null ? t.none : c.rainMm ? fill(o.rainNow, { n: c.rainMm }) : o.none}</b></span></li></ul>
        {d.station && <p className={s.station}>{fill(o.station, { km: d.station.distanceKm, t: Math.round(d.station.tempC), time: clock(Date.parse(d.station.time)) })}</p>}
      </div>
      <header className={s.ask}><div><h2 id="wx-hours">{q.title}</h2><p>{q.note}</p></div><div className={s.read} aria-live="polite"><strong>{hourName}</strong><span>{say1(h)}</span></div></header>
      <div ref={ref} className={s.room}>
        <div className={s.scroll}>
          <div ref={box} className={s.ruler} style={{ width: W }} tabIndex={0} role="slider" aria-label={q.label} aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={on} aria-valuetext={`${hourName}: ${say1(h)}. ${say.map((r) => `${q.rows[r.id]}: ${q.why[r.why[on]!]}`).join(". ")}`}
            onPointerDown={pick} onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons) && pick(e)} onKeyDown={(e) => { const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (by) { e.preventDefault(); setAt(Math.max(0, Math.min(n - 1, on + by))); } }}>
            {room > 0 && <svg width={W} height={H} aria-hidden="true">
              {runs(hours.map((x) => x.hour < 6 || x.hour >= 18)).map((r) => <rect key={r.from} x={r.from * unit} width={(r.to - r.from) * unit} y="0" height={H} fill="#f0f3f7" />)}
              {hours.map((x, i) => x.hour === 0 && i > 0 && i < n - 4 && <g key={x.t}><line x1={i * unit} x2={i * unit} y1="0" y2={H} stroke="#cfd8d3" /><text x={i * unit + 7} y="15" className={s.dayName}>{dayWord(x.t, now)}</text></g>)}
              {hours.map((x, i) => (x.rain ?? 0) >= 10 && <rect key={x.t} x={X(i) - unit * 0.28} width={unit * 0.56} y={H - 22 - (x.rain! / 100) * 60} height={(x.rain! / 100) * 60} rx="2" fill="#2f6fde" opacity={(x.mm ?? 0) > 0 ? 0.85 : 0.35} />)}
              <path d={line} fill="none" stroke="#e08c1c" strokeWidth="2.500" strokeLinejoin="round" strokeLinecap="round" />
              {hours.map((x, i) => i % 3 === 1 && x.temp !== null && <g key={x.t}><text x={X(i)} y={Y(x.temp) - 9} textAnchor="middle" className={s.deg}>{Math.round(x.temp)}°</text><text x={X(i)} y={H - 5} textAnchor="middle">{clock(x.t)}</text></g>)}
              {h.temp !== null && <circle cx={X(on)} cy={Y(h.temp)} r="5" fill="#fff" stroke="#e08c1c" strokeWidth="2.500" />}
            </svg>}
            {say.map((r) => <div key={r.id} className={s.row}><p><strong>{q.rows[r.id]}</strong><span data-none={!r.best || undefined}>{r.best ? span(r.best) : q.never}</span></p>
              <div aria-hidden="true">{r.why.map((x, i) => <i key={i} data-is={toneOf(x)} data-at={i === on || undefined} style={{ width: unit } as CSSProperties} />)}</div></div>)}
            <span className={s.cursor} style={{ left: X(on) }} aria-hidden="true" />
          </div>
        </div>
      </div>
      <ul className={s.answers}>{say.map((r) => <li key={r.id} data-is={toneOf(r.why[on]!)}><span>{q.rows[r.id]}</span><strong>{q.why[r.why[on]!]}</strong></li>)}</ul>
      <div className={s.foot}><ul>{(["good", "rain", "other", "night"] as const).map((k) => <li key={k}><i data-is={k} />{q.key[k]}</li>)}</ul>
        <details><summary>{q.rules}<ChevronDown size={16} aria-hidden="true" /></summary><p>{fill(q.spray, { a: SPRAY_LIMITS.minWindKmh, b: SPRAY_LIMITS.maxWindKmh, c: SPRAY_LIMITS.maxTempC, d: SPRAY_LIMITS.dryHoursAfter })}</p><p>{q.cut}</p><p>{q.dry}</p><p>{q.last}</p></details></div>
    </section>
  );
}
const toneOf = (x: Why) => (x === "good" ? "good" : x === "rain" ? "rain" : x === "dark" ? "night" : "other");

function Days({ d, days, open, set }: { d: LiveWeather; days: LiveWeather["days"]; open: string | null; set: (x: string | null) => void }) {
  const { t } = useSay();
  const o = t.weather.days;
  if (!days.length) return null;
  const spell = drySpell(days.map((x) => ({ mm: x.rainMm ?? 0 })));
  const note = spell.days === days.length ? fill(o.dryAll, { n: days.length }) : !spell.days ? o.wet : fill(spell.days >= 3 ? o.dry : o.dryShort, { n: spell.days, day: spell.from === 0 ? o.today.toLowerCase() : shortDay(days[spell.from]!.date) });
  const all = days.flatMap((x) => [x.tMax, x.tMin]).filter((x): x is number => x !== null), hi = Math.max(...all), lo = Math.min(...all), top = Math.max(16, ...days.map((x) => x.rainMm ?? 0));
  const told = d.modelsOk ? days.flatMap((x) => { const m = d.models.find((y) => y.date === x.date), a = m && agree(m); return a && a !== "unknown" ? [a] : []; }) : [], differ = told.filter((x) => x !== "yes").length;
  const pos = (v: number) => ((v - lo) / (hi - lo || 1)) * 100;
  return (
    <Panel id="wx-days" title={o.title} note={note} className={desk.w8} flush>
      <ul className={s.days} data-differ={differ > 0 || undefined}>{days.map((x, i) => {
        const wet = wetness(x.rainMm ?? 0), m = d.modelsOk ? d.models.find((y) => y.date === x.date) : undefined, same2 = m ? agree(m) : null, Sky = !wet ? Sun : wet === "drops" ? CloudDrizzle : CloudRain, on = open === x.date;
        return (
          <li key={x.date} data-dry={(i >= spell.from && i < spell.from + spell.days && spell.days >= 3) || undefined}>
            <button type="button" aria-expanded={on} onClick={() => set(on ? null : x.date)}>
              <span className={s.when}><strong>{i ? week(x.date) : o.today}</strong><small>{shortDay(x.date)}</small></span>
              <Sky size={22} strokeWidth={1.8} data-wet={wet ? "" : undefined} role="img" aria-label={wet ? t.jobs.wet[wet as Wet] : o.dryDay} />
              <span className={s.range}>{x.tMin !== null && x.tMax !== null && <><em>{Math.round(x.tMin)}°</em><span><i style={{ left: `${pos(x.tMin)}%`, right: `${100 - pos(x.tMax)}%` }} /></span><b>{Math.round(x.tMax)}°</b></>}</span>
              <span className={s.fall}><span aria-hidden="true">{wet && <Lined n={top / 2} size="s" fills={[{ from: 0, to: (x.rainMm ?? 0) / 2, tone: "#2f6fde" }]} />}</span><b data-wet={wet ? "" : undefined}>{wet ? fill(o.mm, { n: x.rainMm! }) : o.dryDay}</b></span>
              {differ > 0 && <span className={s.agree}>{same2 === "rain" || same2 === "heat" ? <Badge tone="warn">{o.agree[same2]}</Badge> : null}</span>}
              <ChevronDown className={s.turn} size={17} aria-hidden="true" />
            </button>
            {on && <div className={s.more}><dl><div><dt>{o.high}</dt><dd>{x.tMax === null ? t.none : `${Math.round(x.tMax)}°`}</dd></div><div><dt>{o.low}</dt><dd>{x.tMin === null ? t.none : `${Math.round(x.tMin)}°`}</dd></div><div><dt>{o.chance}</dt><dd>{x.rainProb === null ? t.none : `${x.rainProb}%`}</dd></div><div><dt>{o.wind}</dt><dd>{x.windKmh === null ? t.none : fill(t.weather.kmh, { n: Math.round(x.windKmh) })}</dd></div></dl>
              {m && <table><caption>{o.two}</caption><tbody>{([["european", m.ecmwfMax, m.ecmwfRain], ["american", m.gfsMax, m.gfsRain]] as const).map(([k, max, mm]) => <tr key={k}><th scope="row">{o[k]}</th><td>{max === null ? t.none : fill(o.heat, { n: Math.round(max) })}</td><td>{mm === null ? t.none : mm < 0.5 ? o.dryDay : fill(o.mm, { n: mm })}</td></tr>)}</tbody></table>}</div>}
          </li>);
      })}</ul>
      <p className={s.unit}><span>{!d.modelsOk ? o.models : !told.length ? "" : differ ? fill(o.differs, { a: differ, n: told.length }) : fill(o.agrees, { n: told.length })}</span><span>{o.line}</span></p>
    </Panel>
  );
}

function Warnings({ d, today }: { d: LiveWeather; today: string }) {
  const { t } = useSay();
  const o = t.weather.warn;
  const own = advisories(d.days, today);
  return (
    <Panel id="wx-warn" title={o.title}>
      <div className={s.warns}>
        {!d.alertsOk && <Note tone="warn" icon={TriangleAlert}>{o.failed}</Note>}
        {d.alertsOk && !d.alerts.length && !own.length && <div className={s.calm}><CircleCheck size={22} aria-hidden="true" /><div><strong>{o.none}</strong><p>{o.noneNote}</p></div></div>}
        {d.alerts.map((a) => <Note key={a.id} tone={a.level === "Green" ? "info" : "bad"} icon={Siren}><strong>{a.title}</strong><p>{fill(o.level, { level: a.level })}, {fill(o.span, { a: shortDay(a.from), b: shortDay(a.to) })}</p><a className={s.report} href={a.url} target="_blank" rel="noreferrer">{o.open}<ExternalLink size={14} aria-hidden="true" /></a></Note>)}
        {own.map((a) => <Note key={a.date + a.kind} tone="warn" icon={TriangleAlert}><strong>{shortDay(a.date)}: {fill(o.kinds[a.kind], { n: Math.round(a.value) })}</strong><p>{o.ownNote}</p></Note>)}
      </div>
    </Panel>
  );
}

function Past({ d, today }: { d: LiveWeather; today: string }) {
  const { t } = useSay();
  const o = t.weather.past;
  const days = d.days.filter((x) => x.date < today).slice(-7);
  if (!days.length) return null;
  const sum = Math.round(days.reduce((a, x) => a + (x.rainMm ?? 0), 0) * 10) / 10, top = Math.max(8, ...days.map((x) => x.rainMm ?? 0));
  return (
    <Panel id="wx-past" title={o.title} note={sum >= 0.5 ? fill(o.total, { n: sum }) : o.none}>
      {sum >= 0.5 && <ol className={s.past}>{days.map((x) => <li key={x.date}><span aria-hidden="true"><i style={{ height: `${((x.rainMm ?? 0) / top) * 100}%` }} /></span><b>{(x.rainMm ?? 0) >= 0.5 ? Math.round(x.rainMm!) : "–"}</b><small>{week(x.date)}</small></li>)}</ol>}
    </Panel>
  );
}

/** What the forecast means for this farm: when the ripe field can be cut, and which waiting jobs stand on a wet day. */
function Mine({ days, now }: { days: LiveWeather["days"]; now: number }) {
  const { t, job, low } = useSay();
  const o = t.weather.mine;
  const ripe = usePatches().filter((p) => p.state === "ready"), { open } = useWork();
  const spell = drySpell(days.map((x) => ({ mm: x.rainMm ?? 0 })));
  const jobs = open.filter((j) => days.some((x) => x.date === dayIst(j.when))).slice(0, 4);
  if (!ripe.length && !jobs.length) return null;
  return (
    <Panel id="wx-mine" title={o.title} flush>
      <ul className={s.mine}>
        {ripe.map((p) => <li key={p.id}><Tile icon={Wheat} tint="amber" /><span><strong>{fill(t.season.calendar.cutField, { name: low(p.name) })}</strong><small>{spell.days >= 3 ? fill(o.cut, { a: shortDay(days[spell.from]!.date), b: shortDay(days[spell.from + spell.days - 1]!.date) }) : o.wait}</small></span></li>)}
        {jobs.map((j) => { const x = days.find((y) => y.date === dayIst(j.when))!, wet = wetness(x.rainMm ?? 0), bad = wet && wet !== "drops" && needsDry(job(j.job).title); return <li key={j.id}><Tile icon={!wet ? Sun : wet === "drops" ? CloudDrizzle : CloudRain} tint={bad ? "red" : wet ? "blue" : "plain"} /><span><strong>{job(j.job).short}</strong><small>{dayWord(j.when, now)}, {(wet ? t.jobs.wet[wet] : t.jobs.dry).toLowerCase()}{bad ? `. ${o.move}` : ""}</small></span></li>; })}
      </ul>
      <Link className={f.more} href="/app/farm/tasks">{t.home.allJobs}<ArrowRight size={16} aria-hidden="true" /></Link>
    </Panel>
  );
}
