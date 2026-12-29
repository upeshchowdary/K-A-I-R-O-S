"use client";
/** What opens over the Grow page: the facts of a field, why a crop fits, and how a practice is done, each with its sources. */
import { ArrowDownToLine, ArrowRight, Ban, Check, Columns3, ExternalLink, Fish, Network, Repeat2, Square, Target, TriangleAlert, Wrench, type LucideIcon } from "lucide-react";
import Link from "@/inside/Link";
import { growChoices } from "@/lib/data/grow";
import { PRACTICE_BY_ID } from "@/lib/grow/practices";
import type { CropId, GrowFacts, Layout, PlantPlan, Practice, Reason, SourceLink, StageKey, Suggestion, When } from "@/lib/grow/types";
import { varietiesFor } from "@/lib/grow/varieties";
import { Badge, Button, ButtonLink, Drawer, Facts, Field, Input, Item, kit, List, Note, Select, Switch } from "../kit";
import { fill, rupee, shortDay } from "../words";
import { useSay } from "./words";
import { cropName, type FactKey } from "./year";
import s from "./grow.module.css";

export const KIND: Record<Practice["kind"], LucideIcon> = { intercrop: Columns3, relay: ArrowDownToLine, border: Square, trap: Target, integration: Fish, method: Wrench, system: Network, adapted: Repeat2 };
export const whenWords = (w: When, o: { now: string; until: string; from: string; missed: string }) => (w.kind === "now" ? (w.until ? fill(o.until, { day: shortDay(w.until) }) : o.now) : w.kind === "missed" ? o.missed : fill(o.from, { day: shortDay(w.from) }));

export function Reasons({ items }: { items: Reason[] }) {
  return items.length ? <ul className={s.reasons}>{items.map((r, i) => { const I = r.tone === "plus" ? Check : r.tone === "stop" ? Ban : TriangleAlert; return <li key={i} data-tone={r.tone}><I size={17} strokeWidth={2.2} aria-hidden="true" /><span>{r.text.en}</span></li>; })}</ul> : null;
}
const Sources = ({ list, none }: { list: SourceLink[]; none?: string }) => (list.length ? <ul className={s.links}>{list.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noopener noreferrer">{x.title}{x.year ? ` (${x.year})` : ""}<ExternalLink size={14} aria-hidden="true" /></a></li>)}</ul> : <p>{none}</p>);

/** Why this crop: what speaks for it, what to watch, and the money on one acre with where each figure comes from. */
export function CropSheet({ plan: p, open, close }: { plan: PlantPlan; open: (x: Suggestion) => void; close: () => void }) {
  const { t } = useSay();
  const o = t.grow.crop, k = t.grow.pick, m = p.money, w = p.climate?.water;
  const row = (label: string, v: number | null | undefined, say: (n: number) => string = rupee): [string, string][] => (v == null ? [] : [[label, say(v)]]);
  return (
    <Drawer title={cropName(p.crop)} note={`${fill(k.sow, { a: shortDay(p.sowFrom), b: shortDay(p.sowTo) })}. ${fill(k.cut, { a: shortDay(p.harvestBy[0]), b: shortDay(p.harvestBy[1]) })}.`} close={close}>
      <div className={s.sheet}>
        <h3>{o.fits}</h3><Reasons items={p.fit} />
        {p.cautions.length > 0 && <><h3>{o.care}</h3><Reasons items={p.cautions} /></>}
        {m && <><h3>{o.money}</h3><Facts rows={[...row(o.price, m.price?.rsPerQuintal, (n) => fill(o.priceUnit, { n: rupee(n) })), ...row(o.yield, m.yieldQPerAcre, (n) => fill(o.yieldUnit, { n })), ...row(o.gross, m.grossRs), ...row(o.cost, m.costA2flRs), ...row(o.left, m.marginA2flRs), ...row(o.own, m.marginC2Rs)]} />
          {[m.breakEvenRsPerQ != null ? `${fill(k.above, { n: rupee(m.breakEvenRsPerQ) })}.` : null, m.breakEvenQPerAcre != null ? fill(o.breakQ, { n: m.breakEvenQPerAcre }) : null, m.dryYearCutPct ? fill(o.dry, { n: m.dryYearCutPct }) : null, o.caveat].filter(Boolean).map((x) => <p key={x}>{x}</p>)}</>}
        {w && <><h3>{o.water}</h3><p>{fill(o.waterNeed, { n: w.needMm, d: w.needDryMm })}</p></>}
        {!!p.varieties?.length && <><h3>{o.varieties}</h3><ul className={s.kinds}>{p.varieties.map((v) => <li key={v.name}><strong>{v.name}</strong><small>{fill(o.days, { n: v.days[0] === v.days[1] ? v.days[0] : `${v.days[0]} to ${v.days[1]}` })}</small></li>)}</ul></>}
        {p.with ? <div className={s.partner}><List><Item icon={KIND[p.with.practice.kind]} tint="green" title={fill(o.tested, { name: p.with.practice.title.en.toLowerCase() })} note={p.with.practice.gist.en} onClick={() => open(p.with!)} /></List></div>
          : p.traitPair && <><h3>{fill(o.partner, { crop: cropName(p.traitPair.b).toLowerCase() })}</h3><Reasons items={p.traitPair.reasons.filter((r) => r.tone === "plus").slice(0, 3)} /></>}
        {!!m?.sources.length && <><h3>{o.sources}</h3><Sources list={m.sources} /></>}
        <ButtonLink className={s.wide} href="/app/farm/scenarios/new">{t.grow.how.plans}<ArrowRight size={16} aria-hidden="true" /></ButtonLink>
      </div>
    </Drawer>
  );
}

export function HowSheet({ p, at, clash, close }: { p: Practice; at?: Suggestion; clash: string[]; close: () => void }) {
  const { t } = useSay();
  const o = t.grow.how;
  const added = p.adds.crops?.map(cropName).join(", ") ?? p.adds.other?.en ?? o.added;
  const use = p.adaptedFrom ? PRACTICE_BY_ID[p.adaptedFrom.use] : undefined;
  return (
    <Drawer title={p.title.en} note={at ? `${t.grow.kinds[p.kind]}. ${whenWords(at.when, t.grow.beside)}.` : t.grow.kinds[p.kind]} close={close}>
      <div className={s.sheet}>
        <p className={s.gist}>{p.gist.en}</p>
        <p className={s.tags}><Badge tone={p.evidence === "mixed" || p.evidence === "traditional" ? "warn" : "good"}>{t.grow.proof[p.evidence]}</Badge><span>{o.from}: {p.origin.where.en}</span></p>
        {p.origin.flagNote && <p>{p.origin.flagNote.en}</p>}
        {clash.map((x) => <Note key={x} tone="warn" icon={TriangleAlert}>{x}</Note>)}
        {p.adaptedFrom && <><h3>{t.grow.abroad.why}</h3><p>{p.adaptedFrom.why.en}</p>{use && <><h3>{t.grow.abroad.instead}</h3><p><strong>{use.title.en}.</strong> {use.gist.en}</p></>}</>}
        {at && [...at.fit, ...at.cautions].length > 0 && <><h3>{o.fits}</h3><Reasons items={[...at.fit, ...at.cautions]} /></>}
        {p.layout.kind !== "none" && <><h3>{o.layout}</h3><Plan layout={p.layout} /><ul className={s.legend}><li><i data-k="main" />{o.main}</li><li><i data-k="with" />{added}</li>{p.layout.kind === "trench" && <li><i data-k="water" />{o.water}</li>}</ul><p>{p.layout.note.en}</p></>}
        {!p.adaptedFrom && <><h3>{o.changes}</h3><dl className={s.changes}>{(["yield", "extra", "cost", "labour", "water", "risk"] as const).map((k) => { const v = p.changes[k]; return <div key={k} data-v={Math.sign(v)}><dt>{o.change[k]}</dt><dd>{v > 0 ? o.dir[k].up : v < 0 ? o.dir[k].down : o.dir[k].same}</dd></div>; })}</dl></>}
        {p.steps.length > 0 && <><h3>{o.steps}</h3><ol className={s.steps}>{p.steps.map((x, i) => <li key={i}><strong>{x.when.en}</strong><span>{x.what.en}</span></li>)}</ol></>}
        {p.numbers.length > 0 && <><h3>{o.found}</h3><ul className={s.plain}>{p.numbers.map((x, i) => <li key={i}>{x.en}</li>)}</ul></>}
        {p.risks.length > 0 && <><h3>{o.risks}</h3><ul className={s.plain}>{p.risks.map((x, i) => <li key={i}>{x.en}</li>)}</ul></>}
        {p.legal && <><h3>{o.law}</h3><p>{p.legal.en}</p></>}
        <h3>{o.sources}</h3><Sources list={p.sources} none={o.noSources} />
        {p.link && <Link className={s.link} href={p.link.href}>{p.link.label.en}<ArrowRight size={16} aria-hidden="true" /></Link>}
        <ButtonLink className={s.wide} href="/app/farm/scenarios/new">{o.plans}<ArrowRight size={16} aria-hidden="true" /></ButtonLink>
      </div>
    </Drawer>
  );
}

/** Seed thrown by hand: seventy places that never change between two looks. */
const SEEDS = Array.from({ length: 70 }, (_, i) => [((i * 61) % 97) / 97, ((i * 37 + 11) % 89) / 89] as const);
/** The field from above: where the main crop stands, where the added one, where the water. */
function Plan({ layout: l }: { layout: Layout }) {
  const W = 320, H = 130, dot = (x: number, y: number, k: string, r = 2.6) => <circle key={`${k}${x}-${y}`} cx={x} cy={y} r={r} data-k={k} />, col = (x: number, k: string, y0 = 12, y1 = H - 8) => Array.from({ length: Math.floor((y1 - y0) / 11) + 1 }, (_, i) => dot(x, y0 + i * 11, k, k === "with" ? 3.4 : 2.6)), xs = (a: number, b: number, by: number) => Array.from({ length: Math.floor((b - a) / by) + 1 }, (_, i) => a + i * by);
  const unit = l.unit ?? [], step = Math.max(9, Math.min(16, (W - 20) / Math.max(unit.length * 2, 16)));
  return (
    <svg className={s.plan} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {l.kind === "rows" && unit.length > 0 && xs(14, W - 10, step).map((x, i) => { const k = unit[i % unit.length]!; return k === "gap" ? null : col(x, k); })}
      {l.kind === "trench" && <><rect x="8" y="8" width="26" height={H - 16} rx="4" data-k="water" /><rect x="8" y={H - 26} width={W - 16} height="18" rx="4" data-k="water" />{xs(48, W - 12, 12).map((x) => col(x, "main", 12, H - 36))}</>}
      {l.kind === "border" && <>{xs(34, W - 30, 12).map((x) => col(x, "main", 28, H - 26))}{xs(14, W - 12, 12).flatMap((x) => [dot(x, 13, "with", 3.4), dot(x, H - 13, "with", 3.4)])}{xs(26, H - 24, 12).flatMap((y) => [dot(14, y, "with", 3.4), dot(W - 14, y, "with", 3.4)])}</>}
      {l.kind === "broadcast" && <>{xs(14, W - 10, 12).map((x) => col(x, "main"))}{SEEDS.map(([x, y], i) => <circle key={i} cx={10 + x * (W - 20)} cy={10 + y * (H - 20)} r="2.4" data-k="with" />)}</>}
      {l.kind === "canopy" && <>{xs(50, W - 20, 110).flatMap((x) => [34, 98].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="22" data-k="tree" />))}{xs(105, W - 20, 110).map((x) => dot(x, 66, "with", 7))}</>}
    </svg>
  );
}

/** Every fact the rules use, each one correctable. Changes are kept as they are made. */
export function FactsSheet({ facts: f, guessed, today, change, reset, close }: { facts: GrowFacts; guessed: FactKey[]; today: string; change: (set: Partial<GrowFacts>, key: FactKey) => void; reset?: () => void; close: () => void }) {
  const { t } = useSay();
  const o = t.grow.form, st = f.state;
  const pick = <T extends string>(key: FactKey, label: string, value: T | "", options: [T | "", string][], set: (v: T) => void) => <Field label={label} hint={guessed.includes(key) ? <b className={s.check}>{o.check}</b> : undefined}>{(a) => <Select {...a} value={value} onChange={(e) => set(e.target.value as T)}>{options.map(([v, x]) => <option key={v} value={v}>{x}</option>)}</Select>}</Field>;
  const all = <T extends string>(m: Record<T, string>) => Object.entries(m) as [T, string][];
  const crops: [CropId | "", string][] = [["", o.empty], ...growChoices.crops.map((c): [CropId, string] => [c, cropName(c)])];
  const kinds = st.kind === "crop" ? [...new Set(varietiesFor(st.crop).map((v) => v.name))] : [];
  const num = (raw: string, lo: number, hi: number) => { if (raw === "") return undefined; const n = Number(raw); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  return (
    <Drawer title={o.title} note={o.note} close={close}>
      <div className={`${kit.form} ${s.facts}`}>
        {pick<CropId>("state", o.state, st.kind === "crop" ? st.crop : "", crops, (v) => change({ state: v ? { kind: "crop", crop: v, stage: st.kind === "crop" ? st.stage : "sown", plantedOn: st.kind === "crop" ? st.plantedOn : today } : { kind: "empty", readyFrom: today, previous: st.kind === "crop" ? st.crop : st.previous } }, "state"))}
        {st.kind === "crop" ? <>
          {kinds.length > 0 && pick<string>("areaAcres", t.field.variety, kinds.find((v) => v === st.variety) ?? "", [["", o.none], ...kinds.map((v): [string, string] => [v, v])], (v) => change({ state: { ...st, variety: v || undefined } }, "state"))}
          {pick<StageKey>("areaAcres", o.stage, st.stage, growChoices.stages.map((x): [StageKey, string] => [x, t.stages[x]!]), (v) => change({ state: { ...st, stage: v } }, "state"))}
          <Field label={o.planted}>{(a) => <Input {...a} type="date" max={today} value={st.plantedOn} onChange={(e) => e.target.value && e.target.value <= today && change({ state: { ...st, plantedOn: e.target.value } }, "state")} />}</Field>
        </> : <>
          {pick<CropId>("areaAcres", o.previous, st.previous ?? "", [["", o.none], ...crops.slice(1)], (v) => change({ state: { ...st, previous: v || undefined } }, "state"))}
          <Field label={o.ready}>{(a) => <Input {...a} type="date" min={today} value={st.readyFrom} onChange={(e) => e.target.value >= today && change({ state: { ...st, readyFrom: e.target.value } }, "state")} />}</Field>
        </>}
        {pick("zone", o.district, f.district ?? "", [["", o.none], ...growChoices.districts.map((x): [string, string] => [x, x])], (v) => change({ district: v || undefined, zone: v ? growChoices.districtZone[v]! : f.zone }, "zone"))}
        {pick("soil", o.soil, f.soil, all(o.soils), (v) => change({ soil: v }, "soil"))}
        {pick("water", o.water, f.water, all(o.waters), (v) => change({ water: v, waterSure: v === "rainfed" && f.waterSure === "assured" ? "none" : f.waterSure }, "water"))}
        {pick("waterSure", o.sure, f.waterSure, all(o.sures).filter(([k]) => !(f.water === "rainfed" && k === "assured")), (v) => change({ waterSure: v }, "waterSure"))}
        {pick("drainage", o.drain, f.drainage, all(o.drains), (v) => change({ drainage: v }, "drainage"))}
        {pick("budget", o.budget, f.budget, all(o.budgets), (v) => change({ budget: v }, "budget"))}
        {pick("labour", o.labour, f.labour, all(o.labours), (v) => change({ labour: v }, "labour"))}
        <div className={s.two}>
          <Field label={o.ph} optional>{(a) => <Input {...a} type="number" inputMode="decimal" min={3} max={11} step={0.1} defaultValue={f.soilTest?.ph ?? ""} onChange={(e) => { const n = num(e.target.value, 3, 11); if (n !== null) change({ soilTest: { ...f.soilTest, ph: n } }, "soil"); }} />}</Field>
          <Field label={o.ec} optional>{(a) => <Input {...a} type="number" inputMode="decimal" min={0} max={40} step={0.1} defaultValue={f.soilTest?.ecDsM ?? ""} onChange={(e) => { const n = num(e.target.value, 0, 40); if (n !== null) change({ soilTest: { ...f.soilTest, ecDsM: n } }, "soil"); }} />}</Field>
        </div>
        <div><Switch label={o.animals} note={guessed.includes("animalsOk") ? <b className={s.check}>{o.check}</b> : undefined} on={f.animalsOk} set={(v) => change({ animalsOk: v }, "animalsOk")} /><Switch label={o.tenant} on={!!f.tenant} set={(v) => change({ tenant: v }, "tenant")} /></div>
        <p className={s.sprays}><strong>{o.sprays}</strong><span>{f.recentSprays.length ? f.recentSprays.join(", ") : o.noSprays}</span></p>
        <Note>{o.saved}</Note>
        {reset && <Button onClick={() => { reset(); close(); }}>{o.reset}</Button>}
      </div>
    </Drawer>
  );
}
