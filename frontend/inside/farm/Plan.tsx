"use client";
/** One comparison: which way is safer, said first; then every way as a strip of the same field with its likely profit growing out of it, line by line; then what each one needs. */
import { ArrowRight, Check, Download, SlidersHorizontal, TriangleAlert } from "lucide-react";
import Link from "@/inside/Link";
import { useState, type CSSProperties } from "react";
import { useHydrated } from "@/grain/app/data";
import { usePageControl } from "@/lib/assistant/store";
import type { ScenarioOption } from "@/lib/demo/decide";
import { csvCell } from "@/lib/format";
import { useHours } from "../desk/data";
import type { Plot } from "../desk/farm";
import { TONE } from "../desk/look";
import { Badge, Button, ButtonLink, desk, Empty, Ghost, Lined, Note, PageHead, Panel, say } from "../kit";
import { fill, rupee, shortDay } from "../words";
import { Land, Thumb } from "./Land";
import { setOf, useChosen, usePlans, type Saved } from "./plan-data";
import { breaks, richest, ruler, safest, type Break } from "./plans";
import { useSay } from "./words";
import f from "./farm.module.css";
import s from "./plans.module.css";

/** How each way looks in the field: water standing or not, and how thick the crop is. */
const LOOK: Record<string, Omit<Plot, "id">> = { "o-base": { crop: "growing", grown: 0.85, wet: true }, "o-awd": { crop: "growing", grown: 0.85, wet: false }, "o-dsr": { crop: "growing", grown: 0.62, wet: false }, "o-hybrid": { crop: "growing", grown: 1.15, wet: true }, "o-fallow": { crop: "rest", grown: 0, wet: false }, "o-blackgram": { crop: "growing", grown: 0.18, wet: false }, "o-summer-paddy": { crop: "growing", grown: 0.75, wet: true } };
const HOW: Record<string, string> = { "o-awd": "/app/knowledge/kn-awd-irrigation", "o-dsr": "/app/knowledge/kn-direct-seeding", "o-blackgram": "/app/farm/grow" };
const bed = (id: string, acres: number) => ({ plot: { id: `plan-${id}`, ...(LOOK[id] ?? LOOK["o-base"]!) }, acres });

export function PlanPage({ id }: { id: string }) {
  const { t } = useSay();
  const ready = useHydrated();
  const x = usePlans().find((y) => y.id === id);
  const back = { href: "/app/farm/scenarios", label: t.plans.back };
  if (!x) return ready ? <><PageHead title={t.plans.one.missing} back={back} /><Panel id="gone" title={t.plans.title}><Empty icon={TriangleAlert} title={t.plans.one.missing} note={t.plans.one.missingNote}><ButtonLink look="main" href="/app/farm/scenarios">{t.plans.back}</ButtonLink></Empty></Panel></> : <Ghost h="34rem" />;
  return <Full key={id} x={x} />;
}

function Full({ x }: { x: Saved }) {
  const { t, land } = useSay();
  const p = t.plans, o = p.one;
  const [chosen, setChosen] = useChosen();
  const best = safest(x.options), base = x.options.find((y) => y.kind === "baseline")!, top = richest(x.options);
  const [at, setAt] = useState(chosen[x.id] ?? best?.id ?? base.id);
  usePageControl("scenario_detail", (c) => { if (typeof c.chosenOptionId === "string" && x.options.some((y) => y.id === c.chosenOptionId)) setAt(c.chosenOptionId); if (c.openAssumptions === true) document.getElementById("plan-basis")?.scrollIntoView({ behavior: "smooth" }); });
  const name = (y: ScenarioOption) => p.ways[y.id]?.name ?? y.label.en, short = (y: ScenarioOption) => p.ways[y.id]?.short ?? y.label.en, cash = (v: number) => rupee(v / 100);
  const gap = best ? best.margin.p10 - base.margin.p10 : 0;
  const answer = !best ? o.noneFits : best.id === base.id ? o.stay : fill(o.safe, { plan: short(best) });
  const because = !best ? o.noneNote : best.margin.p90 === 0 ? o.zeroNote : best.id === base.id || !gap ? fill(o.stayNote, { low: cash(best.margin.p10) }) : fill(o.safeNote, { low: cash(best.margin.p10), diff: cash(Math.abs(gap)), than: gap > 0 ? o.more : o.less });
  const stop = top.feasible ? null : breaks(top, x.limits)[0], bold = best ? richest(x.options.filter((y) => y.feasible)) : null;
  const trade = bold && best && bold.margin.p50 > best.margin.p50 ? fill(bold.margin.p10 < 0 ? o.tradeLoss : o.trade, { plan: short(bold), mid: cash(bold.margin.p50), low: cash(Math.abs(bold.margin.p10)) }) : "";
  const cur = x.options.find((y) => y.id === at) ?? base;
  const save = () => {
    const rows = [[`# ${o.fileNote}`], [o.plan, o.low, o.mid, o.high, o.cash, `${o.water} (mm)`, `${o.labour} (${p.form.days})`], ...x.options.map((y) => [name(y), y.margin.p10 / 100, y.margin.p50 / 100, y.margin.p90 / 100, y.cashNeed / 100, y.waterMm, y.labourDays])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = o.file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const kind = setOf(x);
  return (
    <>
      <PageHead title={x.title.en} back={{ href: "/app/farm/scenarios", label: p.back }} note={[fill(o.madeFor, { fields: x.fields.map((y) => y.name.en).join(", ") || t.none }), x.cents ? land(x.cents / 100) : x.fields.length ? land(x.fields.reduce((a, y) => a + y.areaAcres, 0)) : "", fill(p.made, { day: shortDay(x.created) }).toLowerCase().replace(/\b[a-z]{3,4}$/, (m) => m.charAt(0).toUpperCase() + m.slice(1))].filter(Boolean).join(", ")}><Button icon={Download} onClick={save}>{o.save}</Button><ButtonLink icon={SlidersHorizontal} href={`/app/farm/scenarios/new?from=${x.id}`}>{o.again}</ButtonLink></PageHead>
      {x.old && <div className={s.old}><Note tone="warn" icon={TriangleAlert}>{fill(o.old, { day: shortDay(x.created) })} {p.oldNote}</Note></div>}
      <section className={f.stage} aria-labelledby="plan-answer">
        <header className={s.answer}><div><h2 id="plan-answer">{answer}</h2><p>{because}{trade && ` ${trade}`}{stop && ` ${fill(o.but, { plan: short(top), why: o.why[stop] })}`}</p></div><Badge tone="plain">{p.sample}</Badge></header>
        <Bands x={x} at={cur.id} set={setAt} chosen={chosen[x.id]} best={best?.id} short={short} />
      </section>
      <div className={desk.grid}>
        <Needs x={x} cur={cur} base={base} name={name(cur)} chosen={chosen[x.id] === cur.id} choose={(on) => { const was = chosen[x.id]; setChosen((c) => { const n = { ...c }; if (on) n[x.id] = cur.id; else delete n[x.id]; return n; }); say(on ? fill(o.saved, { plan: short(cur) }) : o.back, () => setChosen((c) => { const n = { ...c }; if (was) n[x.id] = was; else delete n[x.id]; return n; })); }} />
        <Panel id="plan-basis" title={o.basis} className={desk.w5}>
          <ul className={s.basis}>{(p.basis[kind === "empty" ? "scn-pulses-rabi" : "scn-dsr-vs-transplant"] ?? []).map((y) => <li key={y}>{y}</li>)}</ul>
          <h3 className={s.gapsHead}>{o.gaps}</h3><ul className={s.basis} data-open="">{(p.gaps[kind === "empty" ? "scn-pulses-rabi" : "scn-dsr-vs-transplant"] ?? []).map((y) => <li key={y}>{y}</li>)}</ul>
          <h3 className={s.gapsHead}>{o.limits}</h3><dl className={s.limits}><div><dt>{o.cash}</dt><dd>{cash(x.limits.cash)}</dd></div><div><dt>{o.water}</dt><dd>{fill(o.mm, { n: x.limits.waterMm.toLocaleString("en-IN") })}</dd></div><div><dt>{o.labour}</dt><dd>{fill(o.days, { n: x.limits.labourDays })}</dd></div></dl>
        </Panel>
      </div>
    </>
  );
}

/** The ways side by side. Each is a piece of the same field; its profit grows out of it, a line for every step of money: full while it is sure, pale where it needs a good year. */
function Bands({ x, at, set, chosen, best, short }: { x: Saved; at: string; set: (id: string) => void; chosen?: string; best?: string; short: (y: ScenarioOption) => string }) {
  const { t } = useSay();
  const p = t.plans, o = p.one;
  const { now: air } = useHours();
  const r = ruler(x.options), line = (paise: number) => paise / 100 / r.unit, pct = (n: number) => `${(n / r.lines) * 100}%`;
  const parts = (y: ScenarioOption) => { const m = y.margin, sure = Math.max(0, m.p10), tone = y.feasible ? [TONE.profit, "#a3d3b8"] : ["#9fb0a7", "#cfd9d4"]; return [{ id: "loss", from: line(Math.min(0, m.p10)) + r.down, to: r.down, tone: y.feasible ? "#d9820f" : "#c9b9a0" }, { id: "sure", from: r.down, to: line(sure) + r.down, tone: tone[0]! }, { id: "maybe", from: line(sure) + r.down, to: line(Math.max(0, m.p90)) + r.down, tone: tone[1]! }].filter((b) => b.to > b.from); };
  const every = [2, 5, 10, 20].find((k) => r.lines / k <= 6) ?? 20, ticks = Array.from({ length: Math.floor(r.up / every) + 1 }, (_, i) => i * every);
  const mark = (y: ScenarioOption) => (chosen === y.id ? <Badge tone="good">{fill(p.chosen, { plan: "" }).trim()}</Badge> : !y.feasible ? <Badge tone="bad">{o.key.no}</Badge> : best === y.id ? <Badge tone="info">{fill(p.safest, { plan: "" }).replace(/:\s*$/, "")}</Badge> : null);
  const money = (v: number) => rupee(v / 100);
  return (
    <div className={s.bands}>
      <div className={s.wide} role="group" aria-label={o.strip} style={{ "--n": r.lines, "--k": x.options.length } as CSSProperties}>
        <div className={s.axis} aria-hidden="true">{ticks.map((k) => <span key={k} style={{ bottom: pct(k + r.down) }} data-zero={k === 0 || undefined}><small>{rupee(k * r.unit)}</small></span>)}</div>
        {x.options.map((y, i) => <button key={y.id} type="button" className={s.col} aria-pressed={at === y.id} data-off={!y.feasible || undefined} style={{ "--i": i } as CSSProperties} aria-label={`${short(y)}. ${o.low}: ${money(y.margin.p10)}. ${o.mid}: ${money(y.margin.p50)}. ${o.high}: ${money(y.margin.p90)}.${y.feasible ? "" : ` ${o.key.no}.`}`} onClick={() => set(y.id)}>
          <span className={s.tower}><span className={s.stack}>{parts(y).map((b) => <i key={b.id} style={{ bottom: pct(b.from), height: pct(b.to - b.from), background: b.tone }} />)}</span><span className={s.mid} style={{ bottom: pct(line(y.margin.p50) + r.down) }}><b>{money(y.margin.p50)}</b></span></span>
          <span className={s.soil}><Land beds={[bed(y.id, 0.085)]} wind={air?.windKmh ?? 6} room={(w, h) => ({ x: 6, y: 34, w: w - 12, h: h - 46 })} /></span>
          <span className={s.label}><strong>{short(y)}</strong><small>{fill(p.span, { a: money(y.margin.p10), b: money(y.margin.p90) })}</small>{mark(y)}</span>
        </button>)}
      </div>
      <ul className={s.tall}>{x.options.map((y) => <li key={y.id}><button type="button" aria-pressed={at === y.id} data-off={!y.feasible || undefined} onClick={() => set(y.id)}>
        <span className={s.tallHead}><Thumb bed={bed(y.id, 0.085)} scale={3.4} w={104} h={54} /><span><strong>{short(y)}</strong>{mark(y)}</span></span>
        <span className={s.tallBar}><Lined size="l" n={r.lines} fills={parts(y).map((b) => ({ from: b.from, to: b.to, tone: b.tone }))} /><i style={{ left: pct(line(y.margin.p50) + r.down) }} /></span>
        <span className={s.three}><span>{o.low}<b>{money(y.margin.p10)}</b></span><span>{o.mid}<b>{money(y.margin.p50)}</b></span><span>{o.high}<b>{money(y.margin.p90)}</b></span></span>
      </button></li>)}</ul>
      <p className={s.key}><span><i data-k="sure" />{o.key.sure}</span><span><i data-k="maybe" />{o.key.maybe}</span><span><i data-k="mid" />{o.key.mid}</span>{r.down > 0 && <span><i data-k="loss" />{o.key.loss}</span>}<span className={s.unit}>{fill(o.unit, { n: rupee(r.unit) })}. {o.press}.</span></p>
    </div>
  );
}

function Needs({ x, cur, base, name, chosen, choose }: { x: Saved; cur: ScenarioOption; base: ScenarioOption; name: string; chosen: boolean; choose: (on: boolean) => void }) {
  const { t } = useSay();
  const p = t.plans, o = p.one;
  const over = breaks(cur, x.limits), diff = cur.margin.p50 - base.margin.p50;
  const rows: { id: Break; need: number; have: number; say: string; of: string; unit: number }[] = [
    { id: "cash", need: cur.cashNeed / 100, have: x.limits.cash / 100, say: rupee(cur.cashNeed / 100), of: rupee(x.limits.cash / 100), unit: 500 },
    { id: "water", need: cur.waterMm, have: x.limits.waterMm, say: fill(o.mm, { n: cur.waterMm.toLocaleString("en-IN") }), of: fill(o.mm, { n: x.limits.waterMm.toLocaleString("en-IN") }), unit: 50 },
    { id: "labour", need: cur.labourDays, have: x.limits.labourDays, say: fill(o.days, { n: cur.labourDays }), of: fill(o.days, { n: x.limits.labourDays }), unit: 1 },
  ];
  return (
    <Panel id="plan-needs" title={name} note={p.ways[cur.id]?.note ?? cur.note.en} className={desk.w7}>
      <p className={s.diff} data-less={diff < 0 || undefined}>{cur.id === base.id ? o.same : diff === 0 ? o.equal : fill(o.than, { n: rupee(Math.abs(diff) / 100), word: diff > 0 ? o.more : o.less })}</p>
      <ul className={s.needs}>{rows.map((r) => { const bad = over.includes(r.id), n = Math.max(6, Math.min(40, Math.max(r.need, r.have) / r.unit)), k = Math.max(r.need, r.have, 1); return <li key={r.id} data-bad={bad || undefined}><p><span>{o[r.id]}</span><strong>{r.say}</strong></p><span className={s.need}><Lined n={n} fills={[{ from: 0, to: (Math.min(r.need, r.have) / k) * n, tone: TONE.profit }, { from: (r.have / k) * n, to: (r.need / k) * n, tone: "#c8422c" }]} /></span><small>{bad ? `${o.over}: ${r.of}` : fill(o.of, { n: r.of })}</small></li>; })}</ul>
      <div className={s.choose}>{chosen ? <><span className={s.done}><Check size={18} strokeWidth={2.6} aria-hidden="true" />{o.isChosen}</span><Button onClick={() => choose(false)}>{o.unchoose}</Button></> : <Button look="main" big disabled={!cur.feasible || x.old} onClick={() => choose(true)}>{o.choose}</Button>}
        {HOW[cur.id] && <Link className={s.how} href={cur.id === "o-blackgram" && x.fieldIds[0] ? `${HOW[cur.id]}?field=${x.fieldIds[0]}` : HOW[cur.id]!}>{o.how}<ArrowRight size={16} aria-hidden="true" /></Link>}</div>
      {!cur.feasible && <p className={s.cannot}>{o.cannot}</p>}
    </Panel>
  );
}
